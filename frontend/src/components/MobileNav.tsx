import { useTranslation } from 'react-i18next';
import { useStore } from '../store/store';

interface Props {
  activeTab: string;
  onTabChange: (tab: any) => void;
}

export function MobileNav({ activeTab, onTabChange }: Props) {
  const { t } = useTranslation('common');
  const { setShowSettings, setShowPaperDashboard } = useStore();

  const tabs = [
    { id: 'home', icon: '🏠', label: t('nav.home') },
    { id: 'stocks', icon: '📊', label: t('nav.stocks') },
    { id: 'trading', icon: '📈', label: t('nav.trading'), action: () => setShowPaperDashboard(true) },
    { id: 'backtest', icon: '📋', label: t('nav.backtest') },
    { id: 'settings', icon: '⚙️', label: t('nav.settings'), action: () => setShowSettings(true) },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-[#0f1011] border-t border-white/10 flex items-center justify-around h-[60px] pb-safe z-40">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          onClick={() => {
            onTabChange(tab.id);
            tab.action?.();
          }}
          className={`flex flex-col items-center justify-center flex-1 py-1 min-h-[48px] transition-colors ${
            activeTab === tab.id ? 'text-blue-400' : 'text-gray-500'
          }`}
        >
          <span className="text-lg leading-none">{tab.icon}</span>
          <span className="text-[10px] mt-0.5">{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}
