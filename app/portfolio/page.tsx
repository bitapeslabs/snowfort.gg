'use client';

/**
 * Portfolio page — all assets for the connected SUBFROST account. Token
 * names/symbols load the same way subfrost-app does it (KNOWN tokens +
 * batched /api/token-details → canon Espo get-alkane-details); rows show
 * TokenIcon + name with `symbol · id` beneath (AlkanesBalancesCard display
 * contract). Clicking a row expands Send / Swap actions inline beneath it —
 * Send opens the tx-construction modal, Swap routes to /swap preselected.
 */

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, ChevronDown, Loader2, RefreshCw, Send } from 'lucide-react';
import { useVendorWallet } from '@/context/VendorWalletContext';
import { useTokenInfo, type TokenInfo } from '@/hooks/useTokenInfo';
import SendModal, { type ModalAsset } from '@/components/SendModal';
import TokenIcon from '@/components/TokenIcon';
import { formatSats, formatAlkaneAmount } from '@/lib/format';

export default function PortfolioPage() {
  const router = useRouter();
  const { hydrated, session, network, balances, connect, connecting } = useVendorWallet();
  const { btc, alkanes, loading, error, refresh } = balances;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sendAsset, setSendAsset] = useState<ModalAsset | null>(null);

  const alkaneIds = useMemo(() => alkanes.map((a) => a.alkaneId), [alkanes]);
  const tokenInfo = useTokenInfo(network, alkaneIds);

  if (!hydrated) return null;

  if (!session) {
    return (
      <main className="max-w-5xl mx-auto px-5 min-h-[calc(100dvh-3.5rem)] flex items-center justify-center">
        <div className="text-center max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight mb-2">Portfolio</h1>
          <p className="text-sm text-[color:var(--oa-ink-secondary)] mb-6">
            Connect your SUBFROST wallet to see your assets.
          </p>
          <button type="button" className="oa-btn-primary" onClick={connect} disabled={connecting}>
            {connecting ? 'Waiting for SUBFROST…' : 'Connect wallet'}
          </button>
        </div>
      </main>
    );
  }

  const toggle = (id: string) => setExpandedId((cur) => (cur === id ? null : id));

  // Compact actions — same size as the subfrost app's expanded asset row
  // buttons (px-3 py-1.5 text-xs, left-aligned).
  const actionButtons = (asset: ModalAsset, swappable: boolean) => (
    <div className="flex gap-2 px-5 pb-4">
      <button
        type="button"
        className="oa-btn-small"
        onClick={(e) => {
          e.stopPropagation();
          setSendAsset(asset);
        }}
      >
        <Send size={14} />
        Send
      </button>
      <button
        type="button"
        className="oa-btn-small-secondary"
        onClick={(e) => {
          e.stopPropagation();
          if (asset.kind === 'alkane') router.push(`/swap?sell=${encodeURIComponent(asset.alkaneId)}`);
        }}
        disabled={!swappable}
        title={swappable ? undefined : 'BTC swaps are not supported here'}
      >
        <ArrowLeftRight size={14} />
        Swap
      </button>
    </div>
  );

  const assetRow = (args: {
    id: string;
    iconId: string;
    title: string;
    subtitle: string;
    balance: string;
    pending?: string;
  }) => (
    <button
      type="button"
      className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left cursor-pointer"
      onClick={() => toggle(args.id)}
      aria-expanded={expandedId === args.id}
    >
      <div className="flex items-center gap-3 min-w-0">
        <TokenIcon id={args.iconId} symbol={args.subtitle.split(' ')[0]} size="lg" />
        <div className="min-w-0">
          <div className="text-sm font-medium truncate">{args.title}</div>
          <div className="text-xs text-[color:var(--oa-ink-tertiary)] truncate">
            {args.subtitle}
          </div>
        </div>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div className="text-right">
          <div className="text-sm font-medium tabular-nums">{args.balance}</div>
          {args.pending && (
            <div className="text-xs text-[color:var(--oa-ink-tertiary)] tabular-nums">
              {args.pending} pending
            </div>
          )}
        </div>
        <ChevronDown
          size={15}
          className={`text-[color:var(--oa-ink-tertiary)] transition-transform ${expandedId === args.id ? 'rotate-180' : ''}`}
        />
      </div>
    </button>
  );

  return (
    <main className="max-w-3xl mx-auto px-5 py-10 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">Portfolio</h1>
        <button
          type="button"
          className="oa-btn-ghost"
          onClick={refresh}
          disabled={loading}
          aria-label="Refresh balances"
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
          Refresh
        </button>
      </div>

      {/* Assets — raised card background, no border; the wrapper div is the
          hover surface so the expanded Send/Swap area shares the row's
          hover background. */}
      <section className="rounded-2xl overflow-hidden bg-[color:var(--oa-bg-raised)]">
        <div className="px-5 py-3 border-b border-[color:var(--oa-border)] text-xs font-medium text-[color:var(--oa-ink-secondary)] flex justify-between">
          <span>Asset</span>
          <span>Balance</span>
        </div>

        <div className="divide-y divide-[color:var(--oa-border)]">
          <div className="oa-row">
            {assetRow({
              id: 'btc',
              iconId: 'btc',
              title: 'Bitcoin',
              subtitle: 'BTC',
              balance: btc ? formatSats(btc.totalSats) : '—',
              pending: btc && btc.mempoolSats !== 0 ? formatSats(btc.mempoolSats) : undefined,
            })}
            {expandedId === 'btc' &&
              actionButtons({ kind: 'btc', balanceSats: btc?.totalSats ?? 0 }, false)}
          </div>

          {alkanes.map((a) => {
            const info: TokenInfo = tokenInfo[a.alkaneId] ?? { name: a.alkaneId, symbol: a.alkaneId };
            return (
              <div key={a.alkaneId} className="oa-row">
                {assetRow({
                  id: a.alkaneId,
                  iconId: a.alkaneId,
                  title: info.name,
                  subtitle: `${info.symbol} · ${a.alkaneId}`,
                  balance: formatAlkaneAmount(a.balance),
                })}
                {expandedId === a.alkaneId &&
                  actionButtons(
                    { kind: 'alkane', alkaneId: a.alkaneId, balance: a.balance, info },
                    true,
                  )}
              </div>
            );
          })}

          {alkanes.length === 0 && (
            <div className="px-5 py-4 text-sm text-[color:var(--oa-ink-tertiary)]">
              {loading ? 'Loading…' : 'No alkane tokens found'}
            </div>
          )}
        </div>
      </section>

      {error && <div className="text-sm text-[color:var(--oa-danger)] break-words">{error}</div>}

      {sendAsset && <SendModal asset={sendAsset} onClose={() => setSendAsset(null)} />}
    </main>
  );
}
