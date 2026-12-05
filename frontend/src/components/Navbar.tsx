import { useEffect, useState } from 'react';
import { Activity, Bot, FlaskConical, Keyboard, LogIn, Search, Settings, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/store';
import { formatPrice, formatPct } from '../utils/formatters';
import { useFinanceColors } from '../utils/priceColor';
import { useL } from '../hooks/useL';
import { LanguageSwitcher } from './LanguageSwitcher';

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD_KEY = IS_MAC ? '⌘' : 'Ctrl';

const MARKET_STYLE: Record<string, { pill: string; dot: string }> = {
  open: { pill: 'text-emerald-300 bg-emerald-500/10 border-emerald-500/20', dot: 'bg-emerald-400' },
  'pre-market': { pill: 'text-yellow-300 bg-yellow-500/10 border-yellow-500/20', dot: 'bg-yellow-400' },
  'after-hours': { pill: 'text-orange-300 bg-orange-500/10 border-orange-500/20', dot: 'bg-orange-400' },
  closed: { pill: 'text-gray-400 bg-white/5 border-white/10', dot: 'bg-gray-500' },
  unknown: { pill: 'text-gray-500 bg-white/5 border-white/10', dot: 'bg-gray-600' },
};

function countdown(seconds: number) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, '0')}m`;
  return `${Math.max(1, m)}m`;
}

/** Market session pill with a live countdown to the next open/close (shared by desktop + mobile headers). */
export function MarketStatusPill({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation('common');
  const { L } = useL();
  const market = useStore((s) => s.market);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const style = MARKET_STYLE[market.status] || MARKET_STYLE.unknown;
  const label =
    market.status === 'open'
      ? t('status.open')
      : market.status === 'pre-market'
        ? t('status.preMarket')
        : market.status === 'after-hours'
          ? t('status.afterHours')
          : market.status === 'closed'
            ? t('status.closed')
            : '—';

  const remaining = market.next_event_at ? Math.max(0, Math.floor(market.next_event_at - now / 1000)) : null;
  const next =
    remaining != null
      ? market.next_event === 'close'
        ? L(`${countdown(remaining)} 后收盘`, `closes in ${countdown(remaining)}`)
        : L(`${countdown(remaining)} 后开盘`, `opens in ${countdown(remaining)}`)
      : null;

  const etTime = new Date(now).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false });
  const title = [
    L(`美东时间 ${etTime}`, `${etTime} ET`),
    market.holiday ? L(`今日休市：${market.holiday}`, `Market holiday: ${market.holiday}`) : null,
    market.early_close ? L('今日 13:00 提前收盘', 'Early close today at 13:00 ET') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap ${style.pill}`} title={title}>
      <span className={`w-1.5 h-1.5 rounded-full ${style.dot} ${market.status === 'open' ? 'animate-pulse' : ''}`} />
      {label}
      {next && !compact && <span className="opacity-60 font-normal">· {next}</span>}
    </div>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2 select-none">
      <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center flex-shrink-0">
        <Activity className="w-4 h-4 text-white" />
      </div>
      <span className="font-bold text-white text-lg tracking-tight">
        Stock<span className="text-blue-400">Pilot</span>
        <span className="text-purple-400 text-sm font-normal ml-1">AI</span>
      </span>
    </div>
  );
}

export function Navbar({ onHome }: { onHome: () => void }) {
  const wsConnected = useStore((s) => s.wsConnected);
  const account = useStore((s) => s.account);
  const { setShowSettings, setShowLogin, setShowPaperDashboard, setShowPalette, setShowBacktest, setShowShortcuts } = useStore.getState();
  const { t } = useTranslation(['common', 'trading']);
  const { L } = useL();
  const { getColor } = useFinanceColors();

  const iconBtn = 'p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors';

  return (
    <nav className="h-14 bg-dark-100 border-b border-white/5 px-4 flex items-center gap-4 flex-shrink-0">
      <div className="flex items-center gap-3 flex-shrink-0">
        <button onClick={onHome} aria-label={L('返回市场总览', 'Back to market overview')} title={L('市场总览', 'Market overview')}>
          <Logo />
        </button>
        <MarketStatusPill />
        {!wsConnected && (
          <div className="flex items-center gap-1 text-xs text-red-400" role="status" title={L('实时连接已断开，正在自动重连（期间改用轮询）', 'Live connection lost — reconnecting (polling meanwhile)')}>
            <WifiOff className="w-3.5 h-3.5 animate-pulse" />
            <span className="hidden lg:inline">{L('重连中…', 'Reconnecting…')}</span>
          </div>
        )}
      </div>

      {/* Global search / command palette trigger */}
      <button
        onClick={() => setShowPalette(true)}
        className="flex-1 max-w-md mx-auto flex items-center gap-2 bg-white/5 hover:bg-white/8 border border-white/10 hover:border-white/15 rounded-lg px-3 py-1.5 text-xs text-gray-500 transition-colors"
        aria-label={L('搜索股票或执行命令', 'Search stocks or run a command')}
      >
        <Search className="w-3.5 h-3.5 flex-shrink-0" />
        <span className="flex-1 text-left truncate">{L('搜索股票、公司或命令…', 'Search stocks, companies or commands…')}</span>
        <kbd>{MOD_KEY} K</kbd>
      </button>

      <div className="flex items-center gap-2 flex-shrink-0">
        {account.connected ? (
          <div className="flex items-center gap-4 bg-white/5 rounded-lg px-3 py-1">
            <div className="text-right leading-tight">
              <div className="text-[10px] text-gray-500">{t('trading:account.totalValue')}</div>
              <div className="text-sm font-mono font-semibold text-white">{formatPrice(account.equity)}</div>
            </div>
            <div className="text-right leading-tight">
              <div className="text-[10px] text-gray-500">{t('time.today')}</div>
              <div className={`text-sm font-mono font-semibold ${getColor(account.today_pnl)}`}>{formatPct(account.today_pnl_pct, true)}</div>
            </div>
          </div>
        ) : (
          <button
            onClick={() => setShowLogin(true)}
            className="hidden lg:flex items-center gap-1.5 text-xs text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg px-3 py-2 transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            {L('连接 Robinhood', 'Connect Robinhood')}
          </button>
        )}

        <button
          onClick={() => setShowPaperDashboard(true)}
          className="flex items-center gap-1.5 text-xs font-medium text-purple-300 hover:text-purple-200 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/20 rounded-lg px-3 py-2 transition-colors"
        >
          <Bot className="w-3.5 h-3.5" />
          {t('trading:paperTrading')}
        </button>

        <div className="flex items-center">
          <button onClick={() => setShowBacktest(true)} className={iconBtn} aria-label={L('策略回测', 'Backtest')} title={L('策略回测 (B)', 'Backtest (B)')}>
            <FlaskConical className="w-4 h-4" />
          </button>
          <button onClick={() => setShowShortcuts(true)} className={iconBtn} aria-label={L('键盘快捷键', 'Keyboard shortcuts')} title={L('键盘快捷键 (?)', 'Keyboard shortcuts (?)')}>
            <Keyboard className="w-4 h-4" />
          </button>
          <button onClick={() => setShowSettings(true)} className={iconBtn} aria-label={L('设置', 'Settings')} title={L('设置 (,)', 'Settings (,)')}>
            <Settings className="w-4 h-4" />
          </button>
        </div>
        <LanguageSwitcher />
      </div>
    </nav>
  );
}
