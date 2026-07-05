/**
 * Token Details API — adapted copy of subfrost-app's /api/token-details
 * (branch morkle-oyl-fix): proxies per-id `get-alkane-details` to canon Espo
 * (oyl.alkanode.com on mainnet, the subfrost gateway elsewhere) and returns
 * `{ names: { "block:tx": { name, symbol } } }`.
 */

import { NextResponse } from 'next/server';

const ALKANODE_OYL_MAINNET = 'https://oyl.alkanode.com';

const RPC_ENDPOINTS: Record<string, string> = {
  mainnet: process.env.ESPO_MAINNET_PRIMARY_URL || ALKANODE_OYL_MAINNET,
  testnet: 'https://testnet.subfrost.io/v4/subfrost',
  signet: 'https://signet.subfrost.io/v4/subfrost',
  regtest: 'https://regtest.subfrost.io/v4/subfrost',
  'regtest-local': 'http://localhost:18888',
  'subfrost-regtest': 'https://regtest.subfrost.io/v4/subfrost',
  oylnet: 'https://regtest.subfrost.io/v4/subfrost',
};

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const alkaneIds: string[] = Array.isArray(body?.alkaneIds) ? body.alkaneIds : [];
    const network: string = body?.network || 'mainnet';

    if (alkaneIds.length === 0) {
      return NextResponse.json({ names: {} });
    }

    // Cap at 50 to avoid abuse (same as subfrost-app).
    const ids = alkaneIds.slice(0, 50);
    const baseUrl = RPC_ENDPOINTS[network] || RPC_ENDPOINTS.mainnet;

    const results: Record<string, { name: string; symbol: string }> = {};

    await Promise.all(
      ids.map(async (alkaneId) => {
        try {
          const [block, tx] = alkaneId.split(':');
          if (!block || !tx) return;
          const resp = await fetch(`${baseUrl}/get-alkane-details`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ alkaneId: { block, tx } }),
          });
          if (!resp.ok) return;
          const data = await resp.json();
          const d = data?.data;
          if (d?.name || d?.symbol) {
            results[alkaneId] = { name: d.name || '', symbol: d.symbol || '' };
          }
        } catch {
          /* ignore individual failures */
        }
      }),
    );

    return NextResponse.json({ names: results, count: Object.keys(results).length });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to fetch token details' },
      { status: 500 },
    );
  }
}
