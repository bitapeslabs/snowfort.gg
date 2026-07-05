/**
 * RPC Proxy Route — CORS bypass for browser-side RPC calls.
 *
 * Adapted from subfrost-app/app/api/rpc/[[...segments]]/route.ts (endpoint
 * tables kept identical; devnet/qubitcoin branches dropped — the vendor app
 * doesn't support the in-browser devnet).
 *
 * Supports:
 *   POST /api/rpc/<network>                JSON-RPC
 *   POST /api/rpc/<network>/<rest-path>    SDK REST sub-paths (data_api_url)
 */

import { NextRequest, NextResponse } from 'next/server';

const RPC_ENDPOINTS: Record<string, string> = {
  mainnet: 'https://mainnet.subfrost.io/v4/subfrost',
  testnet: 'https://testnet.subfrost.io/v4/5d37098b75581792a44b9d230d48aa75',
  signet: 'https://signet.subfrost.io/v4/5d37098b75581792a44b9d230d48aa75',
  regtest: 'https://regtest.subfrost.io/v4/5d37098b75581792a44b9d230d48aa75',
  'regtest-local': 'http://localhost:18888',
  'subfrost-regtest': 'https://regtest.subfrost.io/v4/5d37098b75581792a44b9d230d48aa75',
  oylnet: 'https://regtest.subfrost.io/v4/5d37098b75581792a44b9d230d48aa75',
};

const BATCH_RPC_ENDPOINTS: Record<string, string> = {
  mainnet: 'https://mainnet.subfrost.io/v4/subfrost',
  testnet: 'https://testnet.subfrost.io/v4/jsonrpc',
  signet: 'https://signet.subfrost.io/v4/jsonrpc',
  regtest: 'https://regtest.subfrost.io/v4/jsonrpc',
  'regtest-local': 'http://localhost:18888',
  'subfrost-regtest': 'https://regtest.subfrost.io/v4/jsonrpc',
  oylnet: 'https://regtest.subfrost.io/v4/jsonrpc',
};

// Bitcoin Core methods must hit the bitcoind/jsonrpc backend — sending
// `sendrawtransaction` through /v4/subfrost can hit an Esplora-style text
// response that surfaces as JSON-RPC -32603 "error decoding response body".
const BITCOIN_RPC_ENDPOINTS: Record<string, string> = {
  mainnet: 'https://mainnet.subfrost.io/v4/jsonrpc',
  testnet: 'https://testnet.subfrost.io/v4/jsonrpc',
  signet: 'https://signet.subfrost.io/v4/jsonrpc',
  regtest: 'https://regtest.subfrost.io/v4/jsonrpc',
  'regtest-local': 'http://localhost:18888',
  'subfrost-regtest': 'https://regtest.subfrost.io/v4/jsonrpc',
  oylnet: 'https://regtest.subfrost.io/v4/jsonrpc',
};

const BITCOIN_RPC_METHODS = new Set([
  'getblockcount',
  'getblockhash',
  'getblock',
  'getrawtransaction',
  'sendrawtransaction',
  'sendrawtransactions',
  'submitpackage',
  'generatetoaddress',
  'getrawmempool',
  'gettxout',
  'getmempoolinfo',
]);

// Mainnet REST sub-paths bypass subfrost.io and go to canon Espo on alkanode
// (same directive as the subfrost-app proxy).
const REST_PRIMARY_BASE_URLS: Record<string, string> = {
  mainnet: process.env.ESPO_MAINNET_PRIMARY_URL || 'https://oyl.alkanode.com',
};

// Espo JSON-RPC (`/api/rpc/<network>/espo`) — canon Espo on alkanode for
// mainnet; other networks append /espo to their gateway. Serves the batched
// `essentials.get_address_spendable_outpoints` balance/UTXO reads and the
// WASM SDK's `utxo_source: 'espo'` coin-selection queries (espo_rpc_url).
const ALKANODE_JSONRPC_MAINNET =
  process.env.ESPO_MAINNET_JSONRPC_URL || 'https://api.alkanode.com/rpc';

function pickEndpoint(body: unknown, network: string): string {
  if (Array.isArray(body)) {
    return BATCH_RPC_ENDPOINTS[network] || BATCH_RPC_ENDPOINTS.regtest;
  }
  return RPC_ENDPOINTS[network] || RPC_ENDPOINTS.regtest;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ segments?: string[] }> },
) {
  try {
    const { segments } = await params;
    let body: any;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32700, message: 'Invalid or empty JSON body' }, id: null },
        { status: 400 },
      );
    }

    if (!segments || segments.length === 0) {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32602, message: 'Network segment required: /api/rpc/<network>' }, id: body?.id ?? null },
        { status: 400 },
      );
    }

    const [network, ...restPath] = segments;
    let targetUrl: string;

    if (restPath.length > 0 && restPath[0] === 'espo') {
      // Espo JSON-RPC endpoint (single or batch requests pass through).
      targetUrl =
        network === 'mainnet'
          ? ALKANODE_JSONRPC_MAINNET
          : `${(RPC_ENDPOINTS[network] || RPC_ENDPOINTS.regtest).replace(/\/$/, '')}/espo`;
    } else if (restPath.length > 0) {
      // SDK REST sub-path (data_api_url base + appended path).
      const restPrimary =
        REST_PRIMARY_BASE_URLS[network] || RPC_ENDPOINTS[network] || RPC_ENDPOINTS.regtest;
      targetUrl = `${restPrimary.replace(/\/$/, '')}/${restPath.join('/')}`;
    } else {
      targetUrl = pickEndpoint(body, network);
    }

    // SDK broadcast helper may use `esplora_tx::broadcast` which routes to a
    // plain-text backend; rewrite to the JSON-RPC bitcoin method.
    if (!Array.isArray(body) && body?.method === 'esplora_tx::broadcast') {
      body.method = 'sendrawtransaction';
    }
    if (!Array.isArray(body) && BITCOIN_RPC_METHODS.has(body?.method)) {
      targetUrl = BITCOIN_RPC_ENDPOINTS[network] || BITCOIN_RPC_ENDPOINTS.regtest;
    }

    // Log the method(s) so dev-server output shows WHAT each /api/rpc hit is
    // (same visibility as the subfrost-app proxy). Batches list every method.
    const methodLabel = Array.isArray(body)
      ? `batch[${body.map((item: any) => item?.method).filter(Boolean).join(', ')}]`
      : (body?.method ?? restPath.join('/') ?? 'unknown');
    console.log(`[RPC Proxy] ${network}${restPath.length ? `/${restPath.join('/')}` : ''} ${methodLabel} -> ${targetUrl}`);

    // Same-endpoint retry for transient failures (network error / 5xx /
    // non-JSON 502 HTML / the -32603 "error decoding response body" flake).
    const RETRY_DELAYS_MS = [0, 250, 1000];
    let response: Response | null = null;
    let responseText = '';
    let data: any = null;
    let lastTransientReason = '';
    for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt++) {
      if (RETRY_DELAYS_MS[attempt] > 0) {
        await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
      }
      try {
        response = await fetch(targetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch (err) {
        lastTransientReason = `fetch error: ${err instanceof Error ? err.message : String(err)}`;
        response = null;
        continue;
      }
      responseText = await response.text();
      const isTransientHttp =
        response.status >= 500 || response.status === 408 || response.status === 429 || response.status === 524;
      if (!isTransientHttp) {
        try {
          data = JSON.parse(responseText);
          const err = data?.error;
          if (
            err && typeof err === 'object' && err.code === -32603 &&
            typeof err.message === 'string' && /error decoding response body/i.test(err.message)
          ) {
            lastTransientReason = 'JSON-RPC -32603 error decoding response body';
            data = null;
            continue;
          }
          break;
        } catch {
          break;
        }
      }
      lastTransientReason = `HTTP ${response.status}`;
    }

    if (!response) {
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32603, message: `Upstream unreachable: ${lastTransientReason}` }, id: body?.id ?? null },
        { status: 502 },
      );
    }
    if (data === null) {
      const snippet = responseText.slice(0, 200).replace(/<[^>]*>/g, '').trim();
      return NextResponse.json(
        { jsonrpc: '2.0', error: { code: -32603, message: `Upstream error (${response.status}): ${snippet}` }, id: body?.id ?? null },
        { status: 502 },
      );
    }
    if (!response.ok) {
      return NextResponse.json(data, { status: response.status });
    }
    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'RPC proxy error' },
      { status: 500 },
    );
  }
}
