import { lazy, Suspense, useCallback, useEffect, useSyncExternalStore } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { Search } from 'lucide-react';
import { useWebSocket } from './hooks/useWebSocket';
import { useBootstrap } from './hooks/useBootstrap';
import { useHotkeys } from './hooks/useHotkeys';
import { useVisibleStocks } from './hooks/useVisibleStocks';
import { useL } from './hooks/useL';
import { useStore } from './store/store';
import { Logo, MarketStatusPill, Navbar } from './components/Navbar';
import { MobileNav } from './components/MobileNav';
import { StockList } from './components/StockList';
import { StockDetail } from './components/StockDetail';
import { MarketOverview } from './components/MarketOverview';
import { LoginModal } from './components/LoginModal';
import { OrderConfirmModal } from './components/OrderConfirmModal';
import { CommandPalette } from './components/CommandPalette';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Toaster } from './components/Toaster';
import { TICKER_RE } from './utils/watchlist';

// Heavy, rarely-opened panels (they pull in the whole charting library) load on demand,
// which cuts the initial JavaScript roughly in half.
const PaperTradingDashboard = lazy(() => import('./components/PaperTradingDashboard').then((m) => ({ default: m.PaperTradingDashboard })));
const BacktestPanel = lazy(() => import('./components/BacktestPanel').then((m) => ({ default: m.BacktestPanel })));
const SettingsModal = lazy(() => import('./components/SettingsModal').then((m) => ({ default: m.SettingsModal })));

function PanelLoading() {
  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center" role="status" aria-label="Loading">
      <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
    </div>
  );
}

/** `#/s/NVDA` ⇄ selected ticker: shareable links, and the browser Back button works (esp. on mobile). */
function tickerFromHash(): string | null {
  const m = window.location.hash.match(/^#\/s\/([^/?#]+)/);
  const t = m ? decodeURIComponent(m[1]).toUpperCase() : '';
  return TICKER_RE.test(t) ? t : null;
}

const DESKTOP_QUERY = '(min-width: 768px)';
function subscribeDesktop(cb: () => void) {
  const mq = window.matchMedia(DESKTOP_QUERY);
  mq.addEventListener('change', cb);
  return () => mq.removeEventListener('change', cb);
}
/** Render ONE layout (not both hidden via CSS) so charts and polling are never duplicated. */
function useIsDesktop() {
  return useSyncExternalStore(subscribeDesktop, () => window.matchMedia(DESKTOP_QUERY).matches);
}

export default function App() {
  const { requestTickerDetail } = useWebSocket();
  useBootstrap();
  const { L } = useL();
  const isDesktop = useIsDesktop();

  const selectedTicker = useStore((s) => s.selectedTicker);
  const mobileView = useStore((s) => s.mobileView);
  const showPaperDashboard = useStore((s) => s.showPaperDashboard);
  const showBacktest = useStore((s) => s.showBacktest);
  const showPalette = useStore((s) => s.showPalette);
  const showShortcuts = useStore((s) => s.showShortcuts);
  const showSettings = useStore((s) => s.showSettings);
  const lastWsMessage = useStore((s) => s.lastWsMessage);
  const visible = useVisibleStocks();

  // ── Routing (hash) ──
  const selectTicker = useCallback((ticker: string | null) => {
    const target = ticker ? `#/s/${encodeURIComponent(ticker)}` : '#/';
    if (window.location.hash !== target) window.location.hash = target; // → hashchange → store
    else useStore.getState().setSelectedTicker(ticker);
  }, []);

  useEffect(() => {
    const sync = () => useStore.getState().setSelectedTicker(tickerFromHash());
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  const goHome = useCallback(() => {
    useStore.getState().setMobileView('home');
    selectTicker(null);
  }, [selectTicker]);

  const navigateMobile = useCallback(
    (view: 'home' | 'stocks') => {
      const s = useStore.getState();
      s.setShowPaperDashboard(false);
      s.setShowBacktest(false);
      s.setShowSettings(false);
      s.setMobileView(view);
      selectTicker(null);
    },
    [selectTicker],
  );

  const step = useCallback(
    (delta: number) => {
      if (!visible.length) return;
      const i = visible.findIndex((s) => s.ticker === useStore.getState().selectedTicker);
      const next = i === -1 ? (delta > 0 ? 0 : visible.length - 1) : (i + delta + visible.length) % visible.length;
      selectTicker(visible[next].ticker);
    },
    [visible, selectTicker],
  );

  // ── Keyboard shortcuts ──
  // One always-on listener; every handler reads the store at key-press time, so there is
  // no window where a just-closed dialog leaves shortcuts disabled (or double-handled).
  const s = useStore.getState;
  const modalOpen = () => {
    const st = s();
    return st.showPaperDashboard || st.showBacktest || st.showPalette || st.showShortcuts || st.showSettings || st.showLogin || st.showOrderConfirm;
  };
  /** Wrap a page-level shortcut so it is inert while any dialog is open. */
  const page = (fn: (e: KeyboardEvent) => void) => (e: KeyboardEvent) => {
    if (!modalOpen()) fn(e);
  };
  const togglePalette = (e: KeyboardEvent) => {
    e.preventDefault();
    s().setShowPalette(!s().showPalette);
  };

  useHotkeys({
    'mod+k': togglePalette,
    '/': page(togglePalette),
    j: page(() => step(1)),
    ArrowDown: page((e) => (e.preventDefault(), step(1))),
    k: page(() => step(-1)),
    ArrowUp: page((e) => (e.preventDefault(), step(-1))),
    r: page(() => window.dispatchEvent(new CustomEvent('stockpilot:refresh'))),
    s: page(() => window.dispatchEvent(new CustomEvent('stockpilot:pin'))),
    p: page(() => s().setShowPaperDashboard(true)),
    b: page(() => s().setShowBacktest(true)),
    ',': page(() => s().setShowSettings(true)),
    '?': page(() => s().setShowShortcuts(true)),
    ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [String(n), page(() => window.dispatchEvent(new CustomEvent('stockpilot:tab', { detail: n - 1 })))])),
    Escape: (e) => {
      const st = s();
      // Close the top-most dialog first…
      if (st.showPalette) return st.setShowPalette(false);
      if (st.showShortcuts) return st.setShowShortcuts(false);
      if (st.showOrderConfirm) return st.setShowOrderConfirm(false);
      if (st.showLogin) return st.setShowLogin(false);
      if (st.showSettings) return st.setShowSettings(false);
      if (st.showBacktest) return st.setShowBacktest(false);
      if (st.showPaperDashboard) return st.setShowPaperDashboard(false);
      // …in a text field Escape just leaves the field; otherwise it goes back to the overview.
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return el.blur();
      if (st.selectedTicker) goHome();
    },
  });

  const detail = selectedTicker && (
    <StockDetail key={selectedTicker} ticker={selectedTicker} onRequestDetail={requestTickerDetail} onBack={goHome} />
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="app-shell bg-dark-50 flex flex-col overflow-hidden text-white font-sans">
        {isDesktop ? (
          <>
            <Navbar onHome={goHome} />
            <div className="flex flex-1 min-h-0">
              <aside className="w-[300px] xl:w-[320px] flex-shrink-0" aria-label={L('监控列表', 'Watchlist')}>
                <StockList onSelectTicker={selectTicker} />
              </aside>
              <main className="flex-1 min-w-0">{detail || <MarketOverview onSelectTicker={selectTicker} />}</main>
            </div>
          </>
        ) : (
          <>
            <header className="flex items-center justify-between gap-2 px-3 py-2 border-b border-white/5 bg-dark-100 flex-shrink-0 pt-safe">
              <button onClick={goHome} aria-label={L('返回市场总览', 'Back to market overview')}>
                <Logo />
              </button>
              <div className="flex items-center gap-1.5">
                <MarketStatusPill compact />
                <button onClick={() => s().setShowPalette(true)} className="p-2 rounded-lg text-gray-300 bg-white/5 active:bg-white/10" aria-label={L('搜索', 'Search')}>
                  <Search className="w-4 h-4" />
                </button>
              </div>
            </header>
            <main className="flex-1 min-h-0">
              {detail || (mobileView === 'stocks' ? <StockList onSelectTicker={selectTicker} /> : <MarketOverview onSelectTicker={selectTicker} />)}
            </main>
            <MobileNav onNavigate={navigateMobile} />
          </>
        )}

        {/* Modals */}
        <Suspense fallback={null}>{showSettings && <SettingsModal />}</Suspense>
        <LoginModal />
        <OrderConfirmModal />

        <Suspense fallback={<PanelLoading />}>
          <AnimatePresence>
            {showPaperDashboard && <PaperTradingDashboard key="paper" onClose={() => s().setShowPaperDashboard(false)} wsMessage={lastWsMessage} />}
            {showBacktest && <BacktestPanel key="backtest" onClose={() => s().setShowBacktest(false)} />}
          </AnimatePresence>
        </Suspense>
        <AnimatePresence>
          {showPalette && <CommandPalette key="palette" onSelectTicker={selectTicker} onHome={goHome} />}
          {showShortcuts && <ShortcutsModal key="shortcuts" />}
        </AnimatePresence>

        <Toaster />
      </div>
    </MotionConfig>
  );
}
