'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchWalletBalances, type BtcBalance, type AlkaneBalance } from '@/lib/balances';
import type { EspoUtxoCache } from '@/lib/espo';
import type { VendorNetwork } from '@/lib/config';

export interface BalancesState {
  btc: BtcBalance | null;
  alkanes: AlkaneBalance[];
  /** Espo spendable-outpoint cache (mainnet/espo data source only). */
  espoCache: EspoUtxoCache | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function useBalances(network: VendorNetwork, address: string | null): BalancesState {
  const [btc, setBtc] = useState<BtcBalance | null>(null);
  const [alkanes, setAlkanes] = useState<AlkaneBalance[]>([]);
  const [espoCache, setEspoCache] = useState<EspoUtxoCache | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const generation = useRef(0);

  useEffect(() => {
    if (!address) {
      setBtc(null);
      setAlkanes([]);
      setEspoCache(null);
      setError(null);
      return;
    }
    const gen = ++generation.current;
    setLoading(true);
    setError(null);
    (async () => {
      try {
        const result = await fetchWalletBalances(network, address);
        if (generation.current !== gen) return; // stale — address/network changed
        setBtc(result.btc);
        setAlkanes(result.alkanes);
        setEspoCache(result.espoCache);
      } catch (e) {
        if (generation.current !== gen) return;
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (generation.current === gen) setLoading(false);
      }
    })();
  }, [network, address, refreshTick]);

  const refresh = useCallback(() => setRefreshTick((t) => t + 1), []);

  return { btc, alkanes, espoCache, loading, error, refresh };
}
