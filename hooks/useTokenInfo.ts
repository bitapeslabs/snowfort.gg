'use client';

/**
 * Token name/symbol enrichment — same mechanism as subfrost-app (branch
 * morkle-oyl-fix) queries/account.ts: KNOWN tokens resolve locally; unknown
 * ids go through ONE batched POST to /api/token-details (canon Espo
 * get-alkane-details upstream). Names are immutable, so results are cached
 * for the session in a module-level map. The same graceful fallbacks apply:
 * missing name ← symbol, missing symbol ← name, final fallback = raw id.
 */

import { useEffect, useMemo, useState } from 'react';
import { KNOWN_ALKANES } from '@/lib/config';

export interface TokenInfo {
  name: string;
  symbol: string;
}

const cache = new Map<string, TokenInfo>();
const inflight = new Set<string>();

export function useTokenInfo(network: string, alkaneIds: string[]): Record<string, TokenInfo> {
  const [version, setVersion] = useState(0);

  const idsKey = useMemo(() => [...alkaneIds].sort().join(','), [alkaneIds]);

  useEffect(() => {
    const unknown = idsKey
      .split(',')
      .filter((id) => id && !KNOWN_ALKANES[id] && !cache.has(id) && !inflight.has(id));
    if (unknown.length === 0) return;
    for (const id of unknown) inflight.add(id);

    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/token-details', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ alkaneIds: unknown, network }),
          signal: AbortSignal.timeout(15_000),
        });
        const data = res.ok ? await res.json() : { names: {} };
        for (const id of unknown) {
          const info = data?.names?.[id] as Partial<TokenInfo> | undefined;
          // Fallbacks mirror the subfrost-app final pass: name ← symbol,
          // symbol ← name, else raw id — never a generic placeholder.
          const name = info?.name || info?.symbol || id;
          const symbol = info?.symbol || info?.name || id;
          cache.set(id, { name, symbol });
        }
      } catch {
        for (const id of unknown) cache.set(id, { name: id, symbol: id });
      } finally {
        for (const id of unknown) inflight.delete(id);
        if (!cancelled) setVersion((v) => v + 1);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [idsKey, network]);

  return useMemo(() => {
    const out: Record<string, TokenInfo> = {};
    for (const id of idsKey.split(',')) {
      if (!id) continue;
      const known = KNOWN_ALKANES[id];
      out[id] = known ? { name: known.name, symbol: known.symbol } : cache.get(id) ?? { name: id, symbol: id };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, version]);
}
