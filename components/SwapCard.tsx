'use client';

/**
 * SwapCard — direct-pool token↔token swap using the subfrost app's
 * endpoints and semantics:
 *   - typing in "You sell" → exact-in (factory opcode 13, slippage on output)
 *   - typing in "You receive" → exact-out (factory opcode 14, slippage on
 *     input; the factory refunds unspent input)
 * Quotes come from get-all-token-pairs + espo/simulate reserves (lib/swap).
 * The unsigned PSBT is signed through the SUBFROST popup, then finalized +
 * broadcast here. Advanced options (slippage / deadline / fee rate) live in
 * a collapsed disclosure, like the subfrost transaction settings.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowDown, ChevronDown, Loader2, XCircle } from 'lucide-react';
import { SubfrostConnectError } from 'subfrost-connect';
import { useVendorWallet } from '@/context/VendorWalletContext';
import { useTokenInfo } from '@/hooks/useTokenInfo';
import TokenSelect from '@/components/TokenSelect';
import TxStatusView, { type TxFlowStatus } from '@/components/TxStatusView';
import { fetchSwapQuote, buildSwapUnsignedPsbt, type SwapQuote, type SwapDirection } from '@/lib/swap';
import { finalizeAndBroadcast } from '@/lib/psbt';
import { ALKANE_DECIMALS, KNOWN_ALKANES } from '@/lib/config';
import { toBaseUnits, formatAlkaneAmount } from '@/lib/format';

type SwapStatus =
  | { phase: 'idle' }
  | { phase: 'building' }
  | { phase: 'signing' }
  | { phase: 'broadcasting' }
  | { phase: 'success'; txid: string }
  | { phase: 'cancelled' }
  | { phase: 'error'; message: string };

export default function SwapCard() {
  const { session, network, connector, balances } = useVendorWallet();
  const searchParams = useSearchParams();
  const held = balances.alkanes;

  const tokenIds = useMemo(() => {
    const ids = new Set<string>(Object.keys(KNOWN_ALKANES));
    for (const a of held) ids.add(a.alkaneId);
    const preselect = searchParams?.get('sell');
    if (preselect && /^\d+:\d+$/.test(preselect)) ids.add(preselect);
    return Array.from(ids).sort();
  }, [held, searchParams]);

  const tokenInfo = useTokenInfo(network, tokenIds);
  const symbolOf = (id: string) => tokenInfo[id]?.symbol ?? id;
  const tokenOptions = useMemo(
    () => tokenIds.map((id) => ({ id, info: tokenInfo[id] ?? { name: id, symbol: id } })),
    [tokenIds, tokenInfo],
  );

  const [sellToken, setSellToken] = useState<string>('');
  const [buyToken, setBuyToken] = useState<string>('');
  // The side the user last typed in drives the quote (exact-in vs exact-out).
  const [direction, setDirection] = useState<SwapDirection>('sell');
  const [sellAmountStr, setSellAmountStr] = useState('');
  const [buyAmountStr, setBuyAmountStr] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [slippagePct, setSlippagePct] = useState('1');
  const [deadlineBlocks, setDeadlineBlocks] = useState('5');
  const [feeRate, setFeeRate] = useState('5');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [status, setStatus] = useState<SwapStatus>({ phase: 'idle' });
  const quoteGen = useRef(0);

  // Defaults once tokens are known: honor ?sell= (Portfolio's Swap action),
  // else sell the first held token; buy the other side of the pair.
  useEffect(() => {
    if (!sellToken && tokenIds.length > 0) {
      const preselect = searchParams?.get('sell');
      const initial =
        preselect && tokenIds.includes(preselect) ? preselect : held[0]?.alkaneId ?? tokenIds[0];
      setSellToken(initial);
      const other = tokenIds.find((id) => id !== initial);
      if (other) setBuyToken(other);
    }
  }, [tokenIds, held, sellToken, searchParams]);

  const sellBalance = useMemo(
    () => held.find((a) => a.alkaneId === sellToken)?.balance ?? 0n,
    [held, sellToken],
  );

  const activeAmountStr = direction === 'sell' ? sellAmountStr : buyAmountStr;
  const activeAmount = useMemo(() => {
    try {
      return BigInt(toBaseUnits(activeAmountStr, ALKANE_DECIMALS));
    } catch {
      return 0n;
    }
  }, [activeAmountStr]);

  const slippage = useMemo(() => {
    const pct = Number(slippagePct);
    return Number.isFinite(pct) && pct >= 0 && pct <= 50 ? pct / 100 : 0.01;
  }, [slippagePct]);

  // Debounced on-chain quote for the active side.
  useEffect(() => {
    setQuote(null);
    setQuoteError(null);
    if (!sellToken || !buyToken || sellToken === buyToken || activeAmount <= 0n) return;
    const gen = ++quoteGen.current;
    setQuoting(true);
    const timer = setTimeout(async () => {
      try {
        const q = await fetchSwapQuote({
          network,
          sellTokenId: sellToken,
          buyTokenId: buyToken,
          direction,
          amount: activeAmount,
          slippage,
        });
        if (quoteGen.current !== gen) return;
        if (!q) setQuoteError('No pool found for this pair (or insufficient liquidity).');
        setQuote(q);
      } catch (e) {
        if (quoteGen.current !== gen) return;
        setQuoteError(e instanceof Error ? e.message : String(e));
      } finally {
        if (quoteGen.current === gen) setQuoting(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [network, sellToken, buyToken, direction, activeAmount, slippage]);

  const busy =
    status.phase === 'building' || status.phase === 'signing' || status.phase === 'broadcasting';
  // Exact-out spends up to maxAmountIn; exact-in spends exactly amountIn.
  const requiredIn = quote ? (quote.direction === 'buy' ? quote.maxAmountIn : quote.amountIn) : 0n;
  const insufficient = quote !== null && requiredIn > sellBalance;
  const canSwap = !busy && !!session && !!connector && !!quote && activeAmount > 0n && !insufficient;

  const handleFlip = () => {
    setSellToken(buyToken);
    setBuyToken(sellToken);
    setSellAmountStr('');
    setBuyAmountStr('');
    setDirection('sell');
    setQuote(null);
  };

  const handleSwap = async () => {
    if (!canSwap || !session || !connector || !quote) return;
    const fee = Math.max(1, Math.round(Number(feeRate)));
    const deadline = Math.max(1, Math.round(Number(deadlineBlocks) || 5));
    const sellSymbol = symbolOf(sellToken);
    const buySymbol = symbolOf(buyToken);
    try {
      setStatus({ phase: 'building' });
      const unsignedPsbt = await buildSwapUnsignedPsbt({
        network,
        fromAddress: session.account.address,
        sellTokenId: sellToken,
        buyTokenId: buyToken,
        quote,
        feeRate: fee,
        deadlineBlocks: deadline,
        espoCache: balances.espoCache,
      });

      setStatus({ phase: 'signing' });
      const { signedPsbtBase64 } = await connector.signPsbt({
        psbtBase64: unsignedPsbt,
        label: `Swap ${formatAlkaneAmount(quote.amountIn)} ${sellSymbol} for ${buySymbol}`,
        overview: {
          kind: 'swap',
          swap: {
            sellSymbol,
            // Exact-out: the wallet may spend up to the slippage-adjusted max.
            sellAmount: formatAlkaneAmount(requiredIn),
            buySymbol,
            minBuyAmount: formatAlkaneAmount(
              quote.direction === 'buy' ? quote.amountOut : quote.minAmountOut,
            ),
          },
          feeRate: fee,
        },
      });

      setStatus({ phase: 'broadcasting' });
      const txid = await finalizeAndBroadcast(network, signedPsbtBase64);
      setStatus({ phase: 'success', txid });
      setSellAmountStr('');
      setBuyAmountStr('');
      balances.refresh();
    } catch (e) {
      if (e instanceof SubfrostConnectError && (e.code === 'POPUP_CLOSED' || e.code === 'USER_REJECTED')) {
        setStatus({ phase: 'cancelled' });
        return;
      }
      setStatus({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  // Inactive side displays the quote-computed value.
  const sellDisplay =
    direction === 'sell'
      ? sellAmountStr
      : quote
        ? formatAlkaneAmount(quote.amountIn)
        : '';
  const buyDisplay =
    direction === 'buy'
      ? buyAmountStr
      : quote
        ? formatAlkaneAmount(quote.amountOut)
        : '';

  return (
    <div className="w-full max-w-md flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight px-1">Swap</h1>

      {/* Sell/receive tiles with the overlapping invert button (subfrost
          style: square rounded-2xl, thick border in the page bg color). */}
      <div className="relative flex flex-col gap-1.5">
        {/* You sell */}
        <div className="oa-tile p-4 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[color:var(--oa-ink-secondary)]">You sell</span>
            <button
              type="button"
              className="oa-hoverable text-xs text-[color:var(--oa-ink-tertiary)] hover:text-[color:var(--oa-ink)]"
              onClick={() => {
                setDirection('sell');
                setSellAmountStr(formatAlkaneAmount(sellBalance));
              }}
              disabled={busy}
            >
              Balance: {formatAlkaneAmount(sellBalance)}
            </button>
          </div>
          <div className="flex gap-2 items-center">
            {quoting && direction === 'buy' ? (
              <div className="flex-1 min-w-0">
                <Loader2 size={20} className="animate-spin text-[color:var(--oa-ink-tertiary)]" />
              </div>
            ) : (
              <input
                className="flex-1 bg-transparent text-2xl font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)] min-w-0"
                value={sellDisplay}
                onChange={(e) => {
                  setDirection('sell');
                  setSellAmountStr(e.target.value);
                }}
                placeholder="0"
                inputMode="decimal"
                disabled={busy}
              />
            )}
            <TokenSelect
              tokens={tokenOptions}
              value={sellToken}
              onChange={setSellToken}
              disabled={busy}
            />
          </div>
        </div>

        {/* Invert button — overlaps both tiles, centered */}
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2">
          <button
            type="button"
            onClick={handleFlip}
            disabled={busy}
            className="oa-hoverable pointer-events-auto group flex h-12 w-12 items-center justify-center rounded-2xl border-4 border-[color:var(--oa-bg)] bg-[color:var(--oa-bg-subtle)] text-[color:var(--oa-ink)] shadow-[0_2px_12px_rgba(0,0,0,0.08)] hover:shadow-[0_4px_20px_rgba(0,0,0,0.12)] hover:scale-105 active:scale-95 outline-none"
            aria-label="Invert swap direction"
          >
            <ArrowDown
              size={22}
              strokeWidth={2.5}
              className="transition-transform duration-[200ms] ease-[cubic-bezier(0,0,0,1)] group-hover:-rotate-180"
            />
          </button>
        </div>

        {/* You receive */}
        <div className="oa-tile p-4 flex flex-col gap-2">
          <span className="text-xs font-medium text-[color:var(--oa-ink-secondary)]">
            You receive {direction === 'sell' ? '(estimated)' : ''}
          </span>
          <div className="flex gap-2 items-center">
            {quoting && direction === 'sell' ? (
              <div className="flex-1 min-w-0">
                <Loader2 size={20} className="animate-spin text-[color:var(--oa-ink-tertiary)]" />
              </div>
            ) : (
              <input
                className="flex-1 bg-transparent text-2xl font-medium focus:outline-none placeholder:text-[color:var(--oa-ink-tertiary)] min-w-0"
                value={buyDisplay}
                onChange={(e) => {
                  setDirection('buy');
                  setBuyAmountStr(e.target.value);
                }}
                placeholder="0"
                inputMode="decimal"
                disabled={busy}
              />
            )}
            <TokenSelect
              tokens={tokenOptions.filter((t) => t.id !== sellToken)}
              value={buyToken}
              onChange={setBuyToken}
              disabled={busy}
            />
          </div>
        </div>
      </div>

      {/* Quote details */}
      {quote && (
        <div className="px-1 text-xs text-[color:var(--oa-ink-secondary)] space-y-1">
          {quote.direction === 'sell' ? (
            <div className="flex justify-between">
              <span>Minimum received</span>
              <span className="text-[color:var(--oa-ink)]">
                {formatAlkaneAmount(quote.minAmountOut)} {symbolOf(buyToken)}
              </span>
            </div>
          ) : (
            <div className="flex justify-between">
              <span>Maximum sent</span>
              <span className="text-[color:var(--oa-ink)]">
                {formatAlkaneAmount(quote.maxAmountIn)} {symbolOf(sellToken)}
              </span>
            </div>
          )}
          <div className="flex justify-between">
            <span>Pool fee</span>
            <span className="text-[color:var(--oa-ink)]">{Number(quote.feePer1000) / 10}%</span>
          </div>
          <div className="flex justify-between">
            <span>Pool</span>
            <span>{quote.poolId}</span>
          </div>
        </div>
      )}
      {quoteError && <div className="px-1 text-xs text-[color:var(--oa-danger)]">{quoteError}</div>}

      {/* Advanced options (collapsed by default) */}
      <div className="oa-tile">
        <button
          type="button"
          className="oa-hoverable w-full flex items-center justify-between px-4 py-3 text-sm font-medium text-[color:var(--oa-ink-secondary)] hover:text-[color:var(--oa-ink)]"
          onClick={() => setShowAdvanced((v) => !v)}
          aria-expanded={showAdvanced}
        >
          <span>
            Advanced
            <span className="ml-2 text-xs text-[color:var(--oa-ink-tertiary)]">
              {slippagePct}% slippage · {deadlineBlocks} blocks · {feeRate} sat/vB
            </span>
          </span>
          <ChevronDown
            size={15}
            className={`transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
          />
        </button>
        {showAdvanced && (
          <div className="flex flex-col gap-3 px-4 pb-4">
            <div>
              <label className="oa-label" htmlFor="swap-slippage">Slippage (%)</label>
              <input
                id="swap-slippage"
                className="oa-input"
                value={slippagePct}
                onChange={(e) => setSlippagePct(e.target.value)}
                inputMode="decimal"
                disabled={busy}
              />
            </div>
            <div>
              <label className="oa-label" htmlFor="swap-deadline">Deadline (blocks)</label>
              <input
                id="swap-deadline"
                className="oa-input"
                value={deadlineBlocks}
                onChange={(e) => setDeadlineBlocks(e.target.value)}
                inputMode="numeric"
                disabled={busy}
              />
            </div>
            <div>
              <label className="oa-label" htmlFor="swap-feerate">Fee rate (sat/vB)</label>
              <input
                id="swap-feerate"
                className="oa-input"
                value={feeRate}
                onChange={(e) => setFeeRate(e.target.value)}
                inputMode="numeric"
                disabled={busy}
              />
            </div>
          </div>
        )}
      </div>

      <button type="button" className="oa-btn-primary w-full !py-3" onClick={handleSwap} disabled={!canSwap}>
        {busy && <Loader2 size={15} className="animate-spin" />}
        {insufficient ? 'Insufficient balance' : 'Swap'}
      </button>

      {status.phase === 'cancelled' && (
        <div className="flex items-center gap-2 text-sm text-[color:var(--oa-ink-secondary)] px-1">
          <XCircle size={15} className="shrink-0" />
          Signing was cancelled.
        </div>
      )}

      {/* Confirmation-flow modal (waiting → success/error) */}
      {status.phase !== 'idle' && status.phase !== 'cancelled' && (
        <div className="oa-overlay">
          <div className="rounded-2xl bg-[color:var(--oa-bg)] border border-[color:var(--oa-border-faint)] w-full max-w-sm p-5 shadow-2xl">
            <TxStatusView
              status={status as TxFlowStatus}
              onDone={() => setStatus({ phase: 'idle' })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
