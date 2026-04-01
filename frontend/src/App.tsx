import { useCallback, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useWebSocket } from './hooks/useWebSocket';
import { useStore } from './store/store';
import { Navbar } from './components/Navbar';
import { MobileNav } from './components/MobileNav';
import { StockList } from './components/StockList';
import { StockDetail } from './components/StockDetail';
import { WelcomeScreen } from './components/WelcomeScreen';
import { SettingsModal } from './components/SettingsModal';
import { LoginModal } from './components/LoginModal';
import { OrderConfirmModal } from './components/OrderConfirmModal';
import { PaperTradingDashboard } from './components/PaperTradingDashboard';

export default function App() {
  const { requestTickerDetail } = useWebSocket();
  const { selectedTicker, setSelectedTicker, showPaperDashboard, setShowPaperDashboard, lastWsMessage } = useStore();
  const [mobileTab, setMobileTab] = useState<'home' | 'stocks' | 'trading' | 'backtest' | 'settings'>('home');

  const handleSelectTicker = useCallback((ticker: string) => {
    setSelectedTicker(ticker);
    requestTickerDetail(ticker);
  }, [setSelectedTicker, requestTickerDetail]);

  const handleMobileBack = useCallback(() => {
    setSelectedTicker(null as any);
  }, [setSelectedTicker]);

  return (
    <div className="h-screen bg-dark-50 flex flex-col overflow-hidden text-white font-sans">
      {/* Desktop nav */}
      <div className="hidden md:block">
        <Navbar />
      </div>

      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between px-4 py-3 border-b border-white/5 bg-dark-100">
        <span className="font-bold text-white text-lg tracking-tight">
          Stock<span className="text-blue-400">Pilot</span>
          <span className="text-purple-400 text-sm font-normal ml-1">AI</span>
        </span>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowPaperDashboard(true)}
            className="text-xs font-medium text-purple-400 bg-purple-500/10 border border-purple-500/20 rounded-lg px-2.5 py-1"
          >
            AI模拟
          </button>
        </div>
      </div>

      {/* Desktop layout */}
      <div className="hidden md:flex flex-1 min-h-0">
        {/* Left panel */}
        <div className="w-72 flex-shrink-0">
          <StockList onSelectTicker={handleSelectTicker} />
        </div>

        {/* Right panel */}
        <div className="flex-1 min-w-0">
          {selectedTicker ? (
            <StockDetail
              key={selectedTicker}
              ticker={selectedTicker}
              onRequestDetail={requestTickerDetail}
            />
          ) : (
            <WelcomeScreen />
          )}
        </div>
      </div>

      {/* Mobile layout */}
      <div className="md:hidden flex-1 min-h-0 overflow-y-auto pb-16">
        {selectedTicker ? (
          <div>
            <button
              onClick={handleMobileBack}
              className="flex items-center gap-1 px-4 py-2 text-sm text-blue-400"
            >
              ← 返回列表
            </button>
            <StockDetail
              key={selectedTicker}
              ticker={selectedTicker}
              onRequestDetail={requestTickerDetail}
            />
          </div>
        ) : (
          <StockList onSelectTicker={handleSelectTicker} />
        )}
      </div>

      {/* Mobile bottom nav */}
      <div className="md:hidden">
        <MobileNav activeTab={mobileTab} onTabChange={setMobileTab} />
      </div>

      {/* Modals */}
      <SettingsModal />
      <LoginModal />
      <OrderConfirmModal />

      {/* Paper Trading Dashboard */}
      <AnimatePresence>
        {showPaperDashboard && (
          <PaperTradingDashboard
            onClose={() => setShowPaperDashboard(false)}
            wsMessage={lastWsMessage}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
