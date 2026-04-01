import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, Settings, Wifi, WifiOff, LogIn, Bot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/store';
import { formatPrice, formatPct } from '../utils/formatters';
import { useFinanceColors } from '../utils/priceColor';
import { LanguageSwitcher } from './LanguageSwitcher';

export function Navbar() {
  const [time, setTime] = useState(new Date());
  const { wsConnected, account, marketStatus, setMarketStatus, setShowSettings, setShowLogin, setShowPaperDashboard } = useStore();
  const { t } = useTranslation(['common', 'trading']);
  const { getColor } = useFinanceColors();

  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/market-status');
        const data = await res.json();
        setMarketStatus(data.status);
      } catch {
        setMarketStatus('unknown');
      }
    };
    fetchStatus();
    const t = setInterval(fetchStatus, 60000);
    return () => clearInterval(t);
  }, [setMarketStatus]);

  const marketColors: Record<string, string> = {
    open: 'text-emerald-400 bg-emerald-500/10',
    'pre-market': 'text-yellow-400 bg-yellow-500/10',
    'after-hours': 'text-orange-400 bg-orange-500/10',
    closed: 'text-gray-500 bg-gray-500/10',
    unknown: 'text-gray-500 bg-gray-500/10',
  };

  const marketDots: Record<string, string> = {
    open: 'bg-emerald-400',
    'pre-market': 'bg-yellow-400',
    'after-hours': 'bg-orange-400',
    closed: 'bg-gray-500',
    unknown: 'bg-gray-500',
  };

  return (
    <nav className="h-14 bg-dark-100 border-b border-white/5 px-4 flex items-center justify-between flex-shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
            <Activity className="w-4 h-4 text-white" />
          </div>
          <span className="font-bold text-white text-lg tracking-tight">
            Stock<span className="text-blue-400">Pilot</span>
            <span className="text-purple-400 text-sm font-normal ml-1">AI</span>
          </span>
        </div>

        {/* Market status */}
        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${marketColors[marketStatus] || marketColors.unknown}`}>
          <div className={`w-1.5 h-1.5 rounded-full ${marketDots[marketStatus] || 'bg-gray-500'} ${marketStatus === 'open' ? 'animate-pulse' : ''}`} />
          {marketStatus === 'open' ? t('status.open') : marketStatus === 'pre-market' ? t('status.preMarket') : marketStatus === 'after-hours' ? t('status.afterHours') : t('status.closed')}
        </div>

        {/* WS status */}
        <div className="flex items-center gap-1 text-xs">
          {wsConnected ? (
            <Wifi className="w-3 h-3 text-emerald-400" />
          ) : (
            <WifiOff className="w-3 h-3 text-red-400 animate-pulse" />
          )}
          <span className={wsConnected ? 'text-emerald-400' : 'text-red-400'}>
            {wsConnected ? t('status.connected') : t('status.disconnected')}
          </span>
        </div>
      </div>

      {/* Center - clock */}
      <div className="font-mono text-gray-400 text-sm">
        {time.toLocaleTimeString('en-US', { hour12: false })}
      </div>

      {/* Right - account + controls */}
      <div className="flex items-center gap-3">
        {account.connected ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex items-center gap-4 bg-white/5 rounded-lg px-3 py-1.5"
          >
            <div className="text-right">
              <div className="text-xs text-gray-400">{t('trading:account.totalValue')}</div>
              <div className="text-sm font-mono font-semibold text-white">
                {formatPrice(account.equity)}
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-gray-400">{t('time.today')}</div>
              <div className={`text-sm font-mono font-semibold ${getColor(account.today_pnl || 0)}`}>
                {formatPct(account.today_pnl_pct, true)}
              </div>
            </div>
          </motion.div>
        ) : (
          <button
            onClick={() => setShowLogin(true)}
            className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg px-3 py-1.5 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            {t('status.connected') === 'Connected' ? 'Connect Robinhood' : '连接 Robinhood'}
          </button>
        )}

        <button
          onClick={() => setShowPaperDashboard(true)}
          className="flex items-center gap-1.5 text-xs font-medium text-purple-400 hover:text-purple-300 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/20 rounded-lg px-3 py-1.5 transition-colors"
        >
          <Bot className="w-3.5 h-3.5" />
          {t('trading:paperTrading')}
        </button>

        <LanguageSwitcher />
        <button
          onClick={() => setShowSettings(true)}
          className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </nav>
  );
}
