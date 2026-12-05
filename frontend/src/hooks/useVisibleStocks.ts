import { useMemo } from 'react';
import { useStore } from '../store/store';
import type { StockSummary } from '../types';

/** The watchlist exactly as the list shows it (signal filter + sort) — shared with keyboard navigation. */
export function useVisibleStocks(search = ''): StockSummary[] {
  const summaries = useStore((s) => s.summaries);
  const activeTab = useStore((s) => s.activeTab);
  const sortKey = useStore((s) => s.sortKey);

  return useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = summaries.filter((s) => {
      if (activeTab !== 'all' && s.signal !== activeTab) return false;
      if (q && !s.ticker.toLowerCase().includes(q) && !(s.company_name || '').toLowerCase().includes(q)) return false;
      return true;
    });
    const by: Record<string, (a: StockSummary, b: StockSummary) => number> = {
      confidence: (a, b) => (b.confidence ?? 0) - (a.confidence ?? 0),
      change: (a, b) => (b.change_pct ?? -Infinity) - (a.change_pct ?? -Infinity),
      ticker: (a, b) => a.ticker.localeCompare(b.ticker),
      volume: (a, b) => (b.volume_ratio ?? 0) - (a.volume_ratio ?? 0),
    };
    return [...rows].sort((a, b) => by[sortKey](a, b) || a.ticker.localeCompare(b.ticker));
  }, [summaries, activeTab, sortKey, search]);
}
