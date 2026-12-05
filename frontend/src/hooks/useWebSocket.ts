import { useEffect, useRef, useCallback } from 'react';
import { useStore, toast } from '../store/store';
import { api } from '../utils/api';
import i18n from '../i18n';

const WS_PROTOCOL = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = `${WS_PROTOCOL}//${window.location.host}/ws`;
const HEARTBEAT_MS = 30_000;
const FALLBACK_POLL_MS = 20_000;
const MAX_BACKOFF_MS = 30_000;

/** Messages queued while the socket is (re)connecting — flushed on open. */
const pending: object[] = [];

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    let disposed = false;
    let attempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    const store = useStore.getState;

    const connect = () => {
      if (disposed) return;
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        store().setWsConnected(true);
        while (pending.length) ws.send(JSON.stringify(pending.shift()));
        // Re-request the open ticker so a reconnect never leaves stale detail on screen.
        const selected = store().selectedTicker;
        if (selected) ws.send(JSON.stringify({ type: 'get_detail', ticker: selected }));
        heartbeat = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
        }, HEARTBEAT_MS);
      };

      ws.onmessage = (event) => {
        let msg: any;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        const s = store();
        switch (msg.type) {
          case 'initial_state':
          case 'summary_update':
            s.setSummaries(msg.data || []);
            break;
          case 'ticker_detail':
            if (msg.data) s.setTickerDetail(msg.ticker, msg.data);
            break;
          case 'account_update':
            s.setAccount(msg.data);
            break;
          case 'paper_trade': {
            s.setLastWsMessage({ type: msg.type, data: msg.data });
            const d = msg.data || {};
            if (d.ticker && d.action) {
              const zh = i18n.language?.startsWith('zh');
              const verb = d.action === 'buy' ? (zh ? '买入' : 'Bought') : zh ? '卖出' : 'Sold';
              toast('info', `${zh ? 'AI 模拟盘' : 'Paper AI'} · ${verb} ${d.ticker}`, d.price ? `@ $${Number(d.price).toFixed(2)}` : undefined);
            }
            break;
          }
          case 'paper_account_update':
          case 'scanner_update':
          case 'watchlist_updated':
            // The server follows a watchlist change with a fresh `summary_update`,
            // so the list is never blanked while it re-loads.
            s.setLastWsMessage({ type: msg.type, data: msg.data });
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        if (disposed) return;
        store().setWsConnected(false);
        // Exponential backoff: 1s, 2s, 4s … capped at 30s.
        const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** attempt++);
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => ws.close();
    };

    connect();

    // While the socket is down, keep prices moving over plain HTTP.
    const poll = setInterval(async () => {
      if (store().wsConnected) return;
      try {
        const data = await api<{ stocks: any[] }>('/api/stocks/summary');
        store().setSummaries(data.stocks || []);
      } catch {
        /* still offline */
      }
    }, FALLBACK_POLL_MS);

    return () => {
      disposed = true;
      clearInterval(poll);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (heartbeat) clearInterval(heartbeat);
      wsRef.current?.close();
    };
  }, []);

  const sendMessage = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    } else if (pending.length < 20) {
      pending.push(msg);
    }
  }, []);

  const requestTickerDetail = useCallback(
    (ticker: string) => {
      sendMessage({ type: 'get_detail', ticker });
      // HTTP fallback: if the socket is down the detail view still loads.
      if (wsRef.current?.readyState !== WebSocket.OPEN) {
        api(`/api/stocks/${encodeURIComponent(ticker)}`)
          .then((d) => d && useStore.getState().setTickerDetail(ticker, d))
          .catch(() => {});
      }
    },
    [sendMessage],
  );

  return { sendMessage, requestTickerDetail };
}
