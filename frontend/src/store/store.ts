import { create } from 'zustand';
import type { StockSummary, TickerDetail, AccountInfo, TradingParams, Signal } from '../types';

interface AppState {
  // Connection
  wsConnected: boolean;
  setWsConnected: (v: boolean) => void;

  // Stock data
  summaries: StockSummary[];
  setSummaries: (s: StockSummary[]) => void;
  updateSummary: (s: StockSummary) => void;

  // Selected ticker
  selectedTicker: string | null;
  setSelectedTicker: (t: string | null) => void;
  tickerDetails: Record<string, TickerDetail>;
  setTickerDetail: (ticker: string, detail: TickerDetail) => void;

  // Account
  account: AccountInfo;
  setAccount: (a: AccountInfo) => void;

  // UI
  activeTab: Signal | 'all';
  setActiveTab: (t: Signal | 'all') => void;
  showSettings: boolean;
  setShowSettings: (v: boolean) => void;
  showLogin: boolean;
  setShowLogin: (v: boolean) => void;
  showOrderConfirm: boolean;
  setShowOrderConfirm: (v: boolean) => void;
  pendingOrder: PendingOrder | null;
  setPendingOrder: (o: PendingOrder | null) => void;

  // Trading params
  tradingParams: TradingParams;
  setTradingParams: (p: Partial<TradingParams>) => void;

  // Market status
  marketStatus: string;
  setMarketStatus: (s: string) => void;

  // Paper trading dashboard
  showPaperDashboard: boolean;
  setShowPaperDashboard: (v: boolean) => void;

  // Latest WS message for paper trading
  lastWsMessage: { type: string; data: any } | null;
  setLastWsMessage: (m: { type: string; data: any } | null) => void;
}

export interface PendingOrder {
  ticker: string;
  action: 'BUY' | 'SELL';
  quantity: number;
  order_type: 'market' | 'limit';
  limit_price?: number;
}

export const useStore = create<AppState>((set) => ({
  wsConnected: false,
  setWsConnected: (v) => set({ wsConnected: v }),

  summaries: [],
  setSummaries: (summaries) => set({ summaries }),
  updateSummary: (s) =>
    set((state) => ({
      summaries: state.summaries.map((x) => (x.ticker === s.ticker ? s : x)),
    })),

  selectedTicker: null,
  setSelectedTicker: (t) => set({ selectedTicker: t }),
  tickerDetails: {},
  setTickerDetail: (ticker, detail) =>
    set((state) => ({ tickerDetails: { ...state.tickerDetails, [ticker]: detail } })),

  account: { connected: false },
  setAccount: (a) => set({ account: a }),

  activeTab: 'all',
  setActiveTab: (t) => set({ activeTab: t }),
  showSettings: false,
  setShowSettings: (v) => set({ showSettings: v }),
  showLogin: false,
  setShowLogin: (v) => set({ showLogin: v }),
  showOrderConfirm: false,
  setShowOrderConfirm: (v) => set({ showOrderConfirm: v }),
  pendingOrder: null,
  setPendingOrder: (o) => set({ pendingOrder: o }),

  tradingParams: {
    confidence_threshold: '75',
    max_position_size: '1000',
    stop_loss_pct: '5',
    risk_level: 'balanced',
    auto_trade_enabled: 'false',
  },
  setTradingParams: (p) =>
    set((state) => ({ tradingParams: { ...state.tradingParams, ...p } })),

  marketStatus: 'unknown',
  setMarketStatus: (s) => set({ marketStatus: s }),

  showPaperDashboard: false,
  setShowPaperDashboard: (v) => set({ showPaperDashboard: v }),

  lastWsMessage: null,
  setLastWsMessage: (m) => set({ lastWsMessage: m }),
}));
