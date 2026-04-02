import { useEffect, useRef, useCallback } from 'react';
import { useStore } from '../store/store';

const WS_PROTOCOL = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
const WS_URL = `${WS_PROTOCOL}//${window.location.host}/ws`;

export function useWebSocket() {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { setWsConnected, setSummaries, setTickerDetail, setAccount, setLastWsMessage } = useStore();

  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) return;

    const ws = new WebSocket(WS_URL);
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      // Start heartbeat
      const ping = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        } else {
          clearInterval(ping);
        }
      }, 30000);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        switch (msg.type) {
          case 'initial_state':
          case 'summary_update':
            setSummaries(msg.data || []);
            break;
          case 'ticker_detail':
            setTickerDetail(msg.ticker, msg.data);
            break;
          case 'account_update':
            setAccount(msg.data);
            break;
          case 'paper_trade':
          case 'paper_account_update':
          case 'scanner_update':
            setLastWsMessage({ type: msg.type, data: msg.data });
            break;
          case 'watchlist_updated':
            // Scanner replaced auto-tickers — clear stale summaries so UI refetches
            setSummaries([]);
            setLastWsMessage({ type: msg.type, data: msg.data });
            break;
          case 'pong':
            break;
          default:
            console.log('WS msg:', msg.type);
        }
      } catch (e) {
        console.error('WS parse error:', e);
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      // Reconnect after 3s
      reconnectTimeout.current = setTimeout(connect, 3000);
    };

    ws.onerror = (e) => {
      console.error('WS error:', e);
      ws.close();
    };
  }, [setWsConnected, setSummaries, setTickerDetail, setAccount]);

  const sendMessage = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const requestTickerDetail = useCallback((ticker: string) => {
    sendMessage({ type: 'get_detail', ticker });
  }, [sendMessage]);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimeout.current) clearTimeout(reconnectTimeout.current);
      wsRef.current?.close();
    };
  }, [connect]);

  return { sendMessage, requestTickerDetail };
}
