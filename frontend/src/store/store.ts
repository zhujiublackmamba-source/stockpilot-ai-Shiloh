import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StockSummary, TickerDetail, AccountInfo, TradingParams, Signal } from '../types';

export type SortKey = 'confidence' | 'change' | 'ticker' | 'volume';
export type ColorScheme = 'green-up' | 'red-up';
export type Density = 'comfortable' | 'compact';
export type MobileView = 'home' | 'stocks';
export type ToastKind = 'success' | 'error' | 'info' | 'alert';

export interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  body?: string;
}

export interface PriceAlert {
  id: string;
  ticker: string;
  direction: 'above' | 'below';
  price: number;
  createdAt: number;
  triggeredAt?: number;
}

export interface MarketStatus {
  status: string;
  next_event?: 'open' | 'close';
  next_event_at?: number;
  holiday?: string | null;
  early_close?: boolean;
}

interface AppState {
  // Connection
  wsConnected: boolean;
  setWsConnected: (v: boolean) => void;

  // Stock data
  summaries: StockSummary[];
  summariesLoaded: boolean;
  setSummaries: (s: StockSummary[]) => void;

  // Watchlist meta (which tickers the user pinned)
  pinned: Record<string, boolean>;
  setPinned: (p: Record<string, boolean>) => void;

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
  mobileView: MobileView;
  setMobileView: (v: MobileView) => void;
  showSettings: boolean;
  setShowSettings: (v: boolean) => void;
  showLogin: boolean;
  setShowLogin: (v: boolean) => void;
  showOrderConfirm: boolean;
  setShowOrderConfirm: (v: boolean) => void;
  showPalette: boolean;
  setShowPalette: (v: boolean) => void;
  showShortcuts: boolean;
  setShowShortcuts: (v: boolean) => void;
  showBacktest: boolean;
  setShowBacktest: (v: boolean) => void;
  pendingOrder: PendingOrder | null;
  setPendingOrder: (o: PendingOrder | null) => void;

  // Trading params
  tradingParams: TradingParams;
  setTradingParams: (p: Partial<TradingParams>) => void;

  // Market status
  market: MarketStatus;
  setMarket: (m: MarketStatus) => void;

  // Paper trading dashboard
  showPaperDashboard: boolean;
  setShowPaperDashboard: (v: boolean) => void;

  // Latest WS message for paper trading
  lastWsMessage: { type: string; data: any } | null;
  setLastWsMessage: (m: { type: string; data: any } | null) => void;

  // Toasts
  toasts: Toast[];
  pushToast: (t: Omit<Toast, 'id'>) => void;
  dismissToast: (id: number) => void;

  // ── Persisted preferences ──
  sortKey: SortKey;
  setSortKey: (k: SortKey) => void;
  colorScheme: ColorScheme;
  setColorScheme: (c: ColorScheme) => void;
  density: Density;
  setDensity: (d: Density) => void;
  recent: string[];
  alerts: PriceAlert[];
  addAlert: (a: Omit<PriceAlert, 'id' | 'createdAt'>) => void;
  removeAlert: (id: string) => void;
  markAlertTriggered: (id: string) => void;
}

export interface PendingOrder {
  ticker: string;
  action: 'BUY' | 'SELL';
  quantity: number;
  order_type: 'market' | 'limit';
  limit_price?: number;
}

let toastSeq = 1;

export const useStore = create<AppState>()(
  persist(
    (set) => ({
      wsConnected: false,
      setWsConnected: (v) => set({ wsConnected: v }),

      summaries: [],
      summariesLoaded: false,
      setSummaries: (summaries) => set({ summaries, summariesLoaded: true }),

      pinned: {},
      setPinned: (pinned) => set({ pinned }),

      selectedTicker: null,
      setSelectedTicker: (t) =>
        set((state) => ({
          selectedTicker: t,
          recent: t ? [t, ...state.recent.filter((x) => x !== t)].slice(0, 8) : state.recent,
        })),
      tickerDetails: {},
      setTickerDetail: (ticker, detail) =>
        set((state) => ({ tickerDetails: { ...state.tickerDetails, [ticker]: detail } })),

      account: { connected: false },
      setAccount: (a) => set({ account: a }),

      activeTab: 'all',
      setActiveTab: (t) => set({ activeTab: t }),
      mobileView: 'home',
      setMobileView: (v) => set({ mobileView: v }),
      showSettings: false,
      setShowSettings: (v) => set({ showSettings: v }),
      showLogin: false,
      setShowLogin: (v) => set({ showLogin: v }),
      showOrderConfirm: false,
      setShowOrderConfirm: (v) => set({ showOrderConfirm: v }),
      showPalette: false,
      setShowPalette: (v) => set({ showPalette: v }),
      showShortcuts: false,
      setShowShortcuts: (v) => set({ showShortcuts: v }),
      showBacktest: false,
      setShowBacktest: (v) => set({ showBacktest: v }),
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

      market: { status: 'unknown' },
      setMarket: (market) => set({ market }),

      showPaperDashboard: false,
      setShowPaperDashboard: (v) => set({ showPaperDashboard: v }),

      lastWsMessage: null,
      setLastWsMessage: (m) => set({ lastWsMessage: m }),

      toasts: [],
      pushToast: (t) =>
        set((state) => ({ toasts: [...state.toasts.slice(-3), { ...t, id: toastSeq++ }] })),
      dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),

      sortKey: 'confidence',
      setSortKey: (sortKey) => set({ sortKey }),
      colorScheme: 'green-up',
      setColorScheme: (colorScheme) => set({ colorScheme }),
      density: 'comfortable',
      setDensity: (density) => set({ density }),
      recent: [],
      alerts: [],
      addAlert: (a) =>
        set((state) => ({
          alerts: [
            ...state.alerts,
            { ...a, id: `${a.ticker}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, createdAt: Date.now() },
          ],
        })),
      removeAlert: (id) => set((state) => ({ alerts: state.alerts.filter((a) => a.id !== id) })),
      markAlertTriggered: (id) =>
        set((state) => ({
          alerts: state.alerts.map((a) => (a.id === id ? { ...a, triggeredAt: Date.now() } : a)),
        })),
    }),
    {
      name: 'stockpilot-prefs',
      version: 1,
      // Only user preferences survive a reload — never live market data.
      partialize: (s) => ({
        sortKey: s.sortKey,
        colorScheme: s.colorScheme,
        density: s.density,
        recent: s.recent,
        alerts: s.alerts,
        activeTab: s.activeTab,
      }),
    },
  ),
);

/** Fire a toast from anywhere (also outside React). */
export const toast = (kind: ToastKind, title: string, body?: string) =>
  useStore.getState().pushToast({ kind, title, body });
