'use client';

/**
 * Swap page — the swap card alone, centered (per spec), mirroring the
 * subfrost app's swap functionality for direct token↔token pools.
 * SwapCard reads `?sell=` (Portfolio's Swap action) via useSearchParams,
 * which requires a Suspense boundary.
 */

import { Suspense } from 'react';
import SwapCard from '@/components/SwapCard';
import { useVendorWallet } from '@/context/VendorWalletContext';

export default function SwapPage() {
  const { hydrated, session, connect, connecting } = useVendorWallet();

  return (
    <main className="max-w-5xl mx-auto px-5 min-h-[calc(100dvh-3.5rem)] flex items-center justify-center py-12">
      {!hydrated ? null : session ? (
        <Suspense fallback={null}>
          <SwapCard />
        </Suspense>
      ) : (
        <div className="text-center max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight mb-2">Swap</h1>
          <p className="text-sm text-[color:var(--oa-ink-secondary)] mb-6">
            Connect your SUBFROST wallet to swap alkane tokens.
          </p>
          <button type="button" className="oa-btn-primary" onClick={connect} disabled={connecting}>
            {connecting ? 'Waiting for SUBFROST…' : 'Connect wallet'}
          </button>
        </div>
      )}
    </main>
  );
}
