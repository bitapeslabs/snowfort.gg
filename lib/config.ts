/**
 * Network configuration — mirrors subfrost-app/utils/getConfig.ts +
 * context/AlkanesSDKContext.tsx. All browser RPC goes through the local
 * /api/rpc/<network> proxy (CORS + single URL table server-side).
 *
 * `devnet` is intentionally absent: the SUBFROST devnet runs in-browser
 * behind a fetch interceptor inside the subfrost app tab and is not
 * reachable from another origin.
 */

import * as bitcoin from 'bitcoinjs-lib';

export const SUPPORTED_NETWORKS = [
  'mainnet',
  'testnet',
  'signet',
  'regtest',
  'subfrost-regtest',
  'regtest-local',
  'oylnet',
] as const;

export type VendorNetwork = (typeof SUPPORTED_NETWORKS)[number];

export const DEFAULT_NETWORK: VendorNetwork = 'subfrost-regtest';

/** Map an arbitrary network name reported by SUBFROST to one we support. */
export function normalizeNetwork(network: string | undefined | null): VendorNetwork {
  if (network && (SUPPORTED_NETWORKS as readonly string[]).includes(network)) {
    return network as VendorNetwork;
  }
  return DEFAULT_NETWORK;
}

/** Browser-side RPC URL — always the local proxy. */
export function getRpcUrl(network: string): string {
  return `/api/rpc/${encodeURIComponent(network)}`;
}

/** Same mapping as subfrost-app/lib/alkanes/helpers.ts:getBitcoinNetwork. */
export function getBitcoinNetwork(network: string): bitcoin.Network {
  switch (network) {
    case 'mainnet':
      return bitcoin.networks.bitcoin;
    case 'testnet':
    case 'signet':
      return bitcoin.networks.testnet;
    case 'regtest':
    case 'regtest-local':
    case 'subfrost-regtest':
    case 'oylnet':
      return bitcoin.networks.regtest;
    default:
      return bitcoin.networks.bitcoin;
  }
}

/** WebProvider preset names — same table as AlkanesSDKContext.tsx. */
export const NETWORK_TO_PROVIDER: Record<VendorNetwork, string> = {
  mainnet: 'mainnet',
  testnet: 'testnet',
  signet: 'signet',
  regtest: 'regtest',
  'regtest-local': 'regtest',
  oylnet: 'regtest',
  'subfrost-regtest': 'subfrost-regtest',
};

/**
 * AMM factory proxy per network — same values as subfrost-app
 * utils/getConfig.ts ALKANE_FACTORY_ID.
 */
export const ALKANE_FACTORY_IDS: Record<VendorNetwork, string> = {
  mainnet: '4:65522',
  testnet: '4:65522',
  signet: '4:65522',
  regtest: '4:65498',
  'subfrost-regtest': '4:65498',
  'regtest-local': '4:65522',
  oylnet: '4:65522',
};

/** Well-known alkane tokens (display only; unknown ids render as block:tx). */
export const KNOWN_ALKANES: Record<string, { symbol: string; name: string }> = {
  '2:0': { symbol: 'DIESEL', name: 'Diesel' },
  '32:0': { symbol: 'frBTC', name: 'Subfrost BTC' },
};

/** Alkane amounts use 8 decimals (same as subfrost-app toAlks default). */
export const ALKANE_DECIMALS = 8;

/** Tx link on the espo.sh explorer — same target subfrost-app's success notifications use. */
export function explorerTxUrl(txid: string): string {
  return `https://espo.sh/tx/${txid}`;
}
