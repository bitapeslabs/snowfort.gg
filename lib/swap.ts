/**
 * AMM swap — mirrors subfrost-app's (branch morkle-oyl-fix) swap flow for
 * the direct-pool, token→token case, using the SAME endpoints:
 *
 * - Pool discovery: REST `get-all-token-pairs` through the RPC proxy
 *   (hooks/usePools.ts:fetchPoolsFromTokenPairsRest — mainnet upstream is
 *   canon Espo on oyl.alkanode.com), matched by token pair.
 * - Reserves: `fetchPoolStateFromDataSource` semantics — mainnet reads espo
 *   `essentials.get_alkane_balance_metashrew {owner: poolId, alkane: token}`
 *   (lib/alkanes/poolState.ts:fetchEspoPoolState); non-mainnet reads pool
 *   opcode 999 `PoolDetails` via simulate (fetchLivePoolState byte layout).
 * - Fee: constant TOTAL_PROTOCOL_FEE = 0.01 → 10 per-1000
 *   (hooks/usePoolFee.ts:queryPoolFeeWithProvider — no RPC).
 * - Quote: Uniswap constant-product exact-in (swapCalculateOut).
 * - Execution: factory opcode 13 `SwapExactTokensForTokens` protostone
 *   (lib/alkanes/builders.ts:buildSwapProtostone — path_len 2), single
 *   toAddress, deadline = metashrew height + 5 (mainnet) / 1000 (regtest),
 *   built through the shared execute path (utxo_source espo on mainnet +
 *   espo prefetch, same as the branch's alkanesExecuteTyped).
 *
 * BTC legs (atomic wrap+swap) are out of scope — token↔token only.
 */

import { ALKANE_FACTORY_IDS, getRpcUrl, type VendorNetwork } from './config';
import { getAlkanesDataSource } from './dataSource';
import { alkanesSimulate, getHeight } from './rpc';
import { executeToUnsignedPsbt } from './psbt';
import type { EspoUtxoCache } from './espo';

const FACTORY_SWAP_OPCODE = '13'; // SwapExactTokensForTokens (exact-in)
const FACTORY_SWAP_EXACT_OUT_OPCODE = '14'; // SwapTokensForExactTokens (exact-out)
const POOL_DETAILS_OPCODE = '999';
// constants/alkanes.ts TOTAL_PROTOCOL_FEE = 0.01 → 10 per-1000.
const TOTAL_PROTOCOL_FEE_PER_1000 = 10n;

// ---------------------------------------------------------------------------
// Pool discovery — REST get-all-token-pairs (60s session cache per network)
// ---------------------------------------------------------------------------

export interface PoolPair {
  poolId: string;
  token0Id: string;
  token1Id: string;
}

const pairsCache = new Map<string, { ts: number; pools: PoolPair[] }>();
const PAIRS_CACHE_TTL_MS = 60_000;

async function fetchAllTokenPairs(network: VendorNetwork): Promise<PoolPair[]> {
  const cached = pairsCache.get(network);
  if (cached && Date.now() - cached.ts < PAIRS_CACHE_TTL_MS) return cached.pools;

  const [factoryBlock, factoryTx] = ALKANE_FACTORY_IDS[network].split(':');
  const resp = await fetch(`${getRpcUrl(network)}/get-all-token-pairs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ factoryId: { block: factoryBlock, tx: factoryTx } }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!resp.ok) throw new Error(`get-all-token-pairs HTTP ${resp.status}`);
  const json = await resp.json();
  const raw: any[] =
    json?.data?.pools || (Array.isArray(json?.data) ? json.data : null) || json?.pools || [];

  const pools: PoolPair[] = [];
  for (const p of raw) {
    // Same polymorphic id handling as usePools (token0.alkaneId.block | token0.block).
    const poolId = p.poolId ? `${p.poolId.block}:${p.poolId.tx}` : '';
    const token0Id = p.token0
      ? `${p.token0.alkaneId?.block ?? p.token0.block}:${p.token0.alkaneId?.tx ?? p.token0.tx}`
      : '';
    const token1Id = p.token1
      ? `${p.token1.alkaneId?.block ?? p.token1.block}:${p.token1.alkaneId?.tx ?? p.token1.tx}`
      : '';
    if (!poolId || !token0Id || !token1Id) continue;
    pools.push({ poolId, token0Id, token1Id });
  }

  pairsCache.set(network, { ts: Date.now(), pools });
  return pools;
}

/** Direct pool for a token pair (order-insensitive), or null. */
export async function findPoolForPair(
  network: VendorNetwork,
  tokenA: string,
  tokenB: string,
): Promise<PoolPair | null> {
  const pools = await fetchAllTokenPairs(network);
  return (
    pools.find(
      (p) =>
        (p.token0Id === tokenA && p.token1Id === tokenB) ||
        (p.token0Id === tokenB && p.token1Id === tokenA),
    ) ?? null
  );
}

// ---------------------------------------------------------------------------
// Reserves — espo balances (mainnet) / PoolDetails simulate (non-mainnet)
// ---------------------------------------------------------------------------

/** Parse a little-endian u128 from a hex string at a hex-char offset. */
function parseU128LE(hexData: string, offset: number): bigint {
  const bytes = hexData.slice(offset, offset + 32);
  if (bytes.length !== 32) return 0n;
  let value = 0n;
  for (let i = 0; i < 16; i++) {
    const byte = parseInt(bytes.slice(i * 2, i * 2 + 2), 16);
    if (!isNaN(byte)) value |= BigInt(byte) << (BigInt(i) * 8n);
  }
  return value;
}

interface PoolReserves {
  reserve0: bigint;
  reserve1: bigint;
}

/**
 * Espo path (mainnet): reserve = pool alkane's balance of each token —
 * one batched `essentials.get_alkane_balance_metashrew` call
 * (poolState.ts:fetchEspoPoolState).
 */
async function fetchReservesViaEspo(
  network: VendorNetwork,
  pool: PoolPair,
): Promise<PoolReserves | null> {
  const requests = [pool.token0Id, pool.token1Id].map((alkane, index) => ({
    jsonrpc: '2.0',
    id: index + 1,
    method: 'essentials.get_alkane_balance_metashrew',
    params: { owner: pool.poolId, alkane },
  }));
  const res = await fetch(`/api/rpc/${encodeURIComponent(network)}/espo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(requests),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`espo reserve batch HTTP ${res.status}`);
  const json = await res.json();
  const envelopes: any[] = Array.isArray(json) ? json : [json];
  const byId = new Map(envelopes.map((item) => [Number(item?.id), item]));

  const balances: bigint[] = [];
  for (const request of requests) {
    const result = byId.get(request.id)?.result;
    if (!result || result.ok === false) return null;
    const raw = result.balance;
    if (typeof raw !== 'string' && typeof raw !== 'number') return null;
    balances.push(BigInt(String(raw)));
  }
  return { reserve0: balances[0], reserve1: balances[1] };
}

/** Simulate path (non-mainnet): pool opcode 999 PoolDetails byte layout. */
async function fetchReservesViaSimulate(
  network: VendorNetwork,
  pool: PoolPair,
): Promise<PoolReserves | null> {
  const result = await alkanesSimulate(network, pool.poolId, [POOL_DETAILS_OPCODE], AbortSignal.timeout(15_000));
  if (result?.execution?.error) return null;
  const hex = result?.execution?.data?.replace('0x', '');
  // PoolInfo: token0(32B) token1(32B) reserve0(16B) reserve1(16B) …
  if (!hex || hex.length < 224) return null;
  const token0Id = `${parseU128LE(hex, 0)}:${parseU128LE(hex, 32)}`;
  const reserve0 = parseU128LE(hex, 128);
  const reserve1 = parseU128LE(hex, 160);
  // PoolDetails reports its own token order — align to the pair's order.
  return token0Id === pool.token0Id
    ? { reserve0, reserve1 }
    : { reserve0: reserve1, reserve1: reserve0 };
}

// ---------------------------------------------------------------------------
// Quote
// ---------------------------------------------------------------------------

export type SwapDirection = 'sell' | 'buy';

export interface SwapQuote {
  poolId: string;
  direction: SwapDirection;
  /** Exact-in: the user's input. Exact-out: computed expected input. */
  amountIn: bigint;
  /** Exact-in: computed output. Exact-out: the user's requested output. */
  amountOut: bigint;
  /** Slippage floor on output (contract arg for exact-in / display for exact-out). */
  minAmountOut: bigint;
  /** Slippage ceiling on input (contract arg for exact-out; = amountIn for exact-in). */
  maxAmountIn: bigint;
  feePer1000: bigint;
  reserveIn: bigint;
  reserveOut: bigint;
}

/**
 * Constant-product quote, both directions (swapCalculateOut / swapCalculateIn):
 *   exact-in:  out = reserveOut * inWithFee / (reserveIn + inWithFee)
 *              where inWithFee = in * (1000 - fee) / 1000
 *   exact-out: in  = ceil( out * reserveIn * 1000
 *                          / ((reserveOut - out) * (1000 - fee)) )
 */
export async function fetchSwapQuote(args: {
  network: VendorNetwork;
  sellTokenId: string;
  buyTokenId: string;
  direction: SwapDirection;
  /** Exact-in: the sell amount. Exact-out: the desired buy amount. */
  amount: bigint;
  /** Fraction, e.g. 0.01 for 1%. */
  slippage: number;
}): Promise<SwapQuote | null> {
  const { network, sellTokenId, buyTokenId, direction, amount, slippage } = args;
  if (amount <= 0n || sellTokenId === buyTokenId) return null;

  const pool = await findPoolForPair(network, sellTokenId, buyTokenId);
  if (!pool) return null;

  const reserves =
    getAlkanesDataSource(network) === 'espo'
      ? await fetchReservesViaEspo(network, pool)
      : await fetchReservesViaSimulate(network, pool);
  if (!reserves) return null;

  const isSellToken0 = pool.token0Id === sellTokenId;
  const reserveIn = isSellToken0 ? reserves.reserve0 : reserves.reserve1;
  const reserveOut = isSellToken0 ? reserves.reserve1 : reserves.reserve0;
  if (reserveIn <= 0n || reserveOut <= 0n) return null;

  const fee = TOTAL_PROTOCOL_FEE_PER_1000;
  const slippageBps = BigInt(Math.round(slippage * 10_000));

  let amountIn: bigint;
  let amountOut: bigint;
  if (direction === 'sell') {
    amountIn = amount;
    const amountInWithFee = (amountIn * (1000n - fee)) / 1000n;
    amountOut = (reserveOut * amountInWithFee) / (reserveIn + amountInWithFee);
    if (amountOut <= 0n) return null;
  } else {
    amountOut = amount;
    if (amountOut >= reserveOut) return null; // INSUFFICIENT_LIQUIDITY
    const numerator = amountOut * reserveIn * 1000n;
    const denominator = (reserveOut - amountOut) * (1000n - fee);
    amountIn = numerator / denominator + (numerator % denominator === 0n ? 0n : 1n); // ceil
    if (amountIn <= 0n) return null;
  }

  const minAmountOutRaw = (amountOut * (10_000n - slippageBps)) / 10_000n;
  const maxAmountIn =
    direction === 'buy' ? (amountIn * (10_000n + slippageBps)) / 10_000n : amountIn;

  return {
    poolId: pool.poolId,
    direction,
    amountIn,
    amountOut,
    minAmountOut: minAmountOutRaw > 0n ? minAmountOutRaw : 1n,
    maxAmountIn,
    feePer1000: fee,
    reserveIn,
    reserveOut,
  };
}

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

/**
 * Build the unsigned swap PSBT — factory opcode 13 (exact-in) or 14
 * (exact-out), path_len 2 (buildSwapProtostone /
 * buildSwapExactOutputProtostone), input requirement = the sell alkane
 * (the slippage-adjusted max for exact-out — same as useSwapMutation's
 * direction 'buy' path), all outputs back to the sender.
 */
export async function buildSwapUnsignedPsbt(args: {
  network: VendorNetwork;
  fromAddress: string;
  sellTokenId: string;
  buyTokenId: string;
  quote: SwapQuote;
  feeRate: number;
  /** Blocks until the factory rejects the swap (default 5; regtest forces 1000). */
  deadlineBlocks?: number;
  espoCache?: EspoUtxoCache | null;
}): Promise<string> {
  const { network, fromAddress, sellTokenId, buyTokenId, quote, feeRate, deadlineBlocks, espoCache } =
    args;
  const factoryId = ALKANE_FACTORY_IDS[network];
  const [factoryBlock, factoryTx] = factoryId.split(':');
  const [sellBlock, sellTx] = sellTokenId.split(':');
  const [buyBlock, buyTx] = buyTokenId.split(':');

  // Regtest blocks are mined manually — short deadlines expire before the tx
  // is mined (useSwapMutation overrides to 1000 there).
  const isRegtest = ['regtest', 'subfrost-regtest', 'regtest-local'].includes(network);
  const blocks = isRegtest ? 1000n : BigInt(Math.max(1, Math.round(deadlineBlocks ?? 5)));
  const deadline = BigInt(await getHeight(network)) + blocks;

  // Opcode 13: [.., amount_in, amount_out_min, deadline]
  // Opcode 14: [.., amount_out, amount_in_max, deadline]
  const isExactOut = quote.direction === 'buy';
  const [opcode, amountA, amountB] = isExactOut
    ? [FACTORY_SWAP_EXACT_OUT_OPCODE, quote.amountOut, quote.maxAmountIn]
    : [FACTORY_SWAP_OPCODE, quote.amountIn, quote.minAmountOut];

  const cellpack = [
    factoryBlock,
    factoryTx,
    opcode,
    '2', // path_len (direct swap: sell → buy)
    sellBlock,
    sellTx,
    buyBlock,
    buyTx,
    amountA.toString(),
    amountB.toString(),
    deadline.toString(),
  ].join(',');

  // Exact-out supplies the max input; the factory refunds the unspent
  // remainder to alkanes_change_address.
  const inputAmount = isExactOut ? quote.maxAmountIn : quote.amountIn;

  return executeToUnsignedPsbt({
    network,
    fromAddress,
    toAddresses: [fromAddress],
    inputRequirements: `${sellBlock}:${sellTx}:${inputAmount.toString()}`,
    protostones: `[${cellpack}]:v0:v0`,
    feeRate,
    espoCache,
  });
}
