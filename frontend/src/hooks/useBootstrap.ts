import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore, toast } from '../store/store';
import { api } from '../utils/api';

/** Loads the pinned state of the watchlist (also callable after an edit). */
export async function loadPinned() {
  try {
    const data = await api<{ tickers: Array<{ ticker: string; is_manual: boolean }> }>('/api/stocks/watchlist');
    const map: Record<string, boolean> = {};
    (data.tickers || []).forEach((t) => {
      if (t.is_manual) map[t.ticker] = true;
    });
    useStore.getState().setPinned(map);
  } catch {
    /* non-critical */
  }
}

/**
 * One-time app start-up + background upkeep:
 *  - market session (with next open/close), brokerage account, trading params, pinned tickers
 *  - keeps <html lang> and the tab title in sync
 *  - evaluates the user's price alerts on every price update
 */
export function useBootstrap() {
  const { i18n } = useTranslation();

  // <html lang> follows the UI language (screen readers, hyphenation, CJK font fallback).
  useEffect(() => {
    document.documentElement.lang = i18n.language?.startsWith('zh') ? 'zh-CN' : 'en';
  }, [i18n.language]);

  useEffect(() => {
    const s = useStore.getState;

    const loadMarket = () =>
      api('/api/market-status')
        .then((m) => s().setMarket(m))
        .catch(() => s().setMarket({ status: 'unknown' }));

    loadMarket();
    loadPinned();
    api('/api/settings/trading-params').then((p) => s().setTradingParams(p)).catch(() => {});
    // Previously the account was only fetched right after logging in, so a page
    // reload always looked "disconnected" even with a live Robinhood session.
    api('/api/trading/account').then((a) => a && s().setAccount(a)).catch(() => {});

    const marketTimer = setInterval(loadMarket, 60_000);
    const pinTimer = setInterval(loadPinned, 60_000);
    return () => {
      clearInterval(marketTimer);
      clearInterval(pinTimer);
    };
  }, []);

  // Tab title: selected ticker + live price, so the tab is useful while in the background.
  useEffect(() => {
    const update = () => {
      const { selectedTicker, summaries, tickerDetails } = useStore.getState();
      if (!selectedTicker) {
        document.title = 'StockPilot AI';
        return;
      }
      const row = summaries.find((x) => x.ticker === selectedTicker);
      const price = row?.price ?? tickerDetails[selectedTicker]?.stock?.price;
      const pct = row?.change_pct ?? tickerDetails[selectedTicker]?.stock?.change_pct;
      document.title =
        price != null
          ? `${selectedTicker} $${price.toFixed(2)}${pct != null ? ` ${pct >= 0 ? '▲' : '▼'}${Math.abs(pct).toFixed(2)}%` : ''} · StockPilot`
          : `${selectedTicker} · StockPilot`;
    };
    update();
    return useStore.subscribe(update);
  }, []);

  // Price alerts.
  useEffect(() => {
    return useStore.subscribe((state, prev) => {
      // Re-check on every price update, and right away when an alert is added.
      if ((state.summaries === prev.summaries && state.alerts === prev.alerts) || !state.alerts.length) return;
      const zh = i18n.language?.startsWith('zh');
      for (const alert of state.alerts) {
        if (alert.triggeredAt) continue;
        const price = state.summaries.find((x) => x.ticker === alert.ticker)?.price;
        if (price == null) continue;
        const hit = alert.direction === 'above' ? price >= alert.price : price <= alert.price;
        if (!hit) continue;
        state.markAlertTriggered(alert.id);
        const title = zh ? `${alert.ticker} 价格提醒` : `${alert.ticker} price alert`;
        const body = zh
          ? `现价 $${price.toFixed(2)}，已${alert.direction === 'above' ? '升破' : '跌破'} $${alert.price.toFixed(2)}`
          : `Now $${price.toFixed(2)} — ${alert.direction === 'above' ? 'rose above' : 'fell below'} $${alert.price.toFixed(2)}`;
        toast('alert', title, body);
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
          try {
            new Notification(title, { body, icon: '/favicon.svg', tag: alert.id });
          } catch {
            /* notifications unavailable in this context */
          }
        }
      }
    });
  }, [i18n]);
}
