import { Bot, FlaskConical, LayoutDashboard, List, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/store';

/**
 * Bottom tab bar. "Home" and "Stocks" are real views; the other three open their
 * full-screen panels. (Previously Home / Stocks / Backtest did nothing at all.)
 */
export function MobileNav({ onNavigate }: { onNavigate: (view: 'home' | 'stocks') => void }) {
  const { t } = useTranslation('common');
  const mobileView = useStore((s) => s.mobileView);
  const selectedTicker = useStore((s) => s.selectedTicker);
  const showPaper = useStore((s) => s.showPaperDashboard);
  const showBacktest = useStore((s) => s.showBacktest);
  const showSettings = useStore((s) => s.showSettings);
  const { setShowSettings, setShowPaperDashboard, setShowBacktest } = useStore.getState();

  const overlayOpen = showPaper || showBacktest || showSettings;
  const tabs = [
    { id: 'home', icon: LayoutDashboard, label: t('nav.home'), active: !overlayOpen && !selectedTicker && mobileView === 'home', onClick: () => onNavigate('home') },
    { id: 'stocks', icon: List, label: t('nav.stocks'), active: !overlayOpen && (!!selectedTicker || mobileView === 'stocks'), onClick: () => onNavigate('stocks') },
    { id: 'trading', icon: Bot, label: t('nav.trading'), active: showPaper, onClick: () => setShowPaperDashboard(true) },
    { id: 'backtest', icon: FlaskConical, label: t('nav.backtest'), active: showBacktest, onClick: () => setShowBacktest(true) },
    { id: 'settings', icon: Settings, label: t('nav.settings'), active: showSettings, onClick: () => setShowSettings(true) },
  ];

  return (
    <nav className="flex-shrink-0 bg-[#0f1011] border-t border-white/10 flex items-stretch justify-around pb-safe z-40" aria-label="Primary">
      {tabs.map(({ id, icon: Icon, label, active, onClick }) => (
        <button
          key={id}
          onClick={onClick}
          aria-current={active ? 'page' : undefined}
          className={`relative flex flex-col items-center justify-center flex-1 min-h-[56px] gap-0.5 transition-colors ${active ? 'text-blue-400' : 'text-gray-500 active:text-gray-300'}`}
        >
          {active && <span className="absolute top-0 w-8 h-0.5 rounded-b bg-blue-400" />}
          <Icon className="w-5 h-5" />
          <span className="text-[10px] font-medium">{label}</span>
        </button>
      ))}
    </nav>
  );
}
