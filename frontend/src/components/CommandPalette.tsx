import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import {
  Bot, CornerDownLeft, FlaskConical, Keyboard, Languages, LayoutDashboard, Palette, Plus, RefreshCw,
  Rows3, ScanLine, Search, Settings, Star, TrendingUp,
} from 'lucide-react';
import { useStore, toast } from '../store/store';
import { useL } from '../hooks/useL';
import { useFinanceColors } from '../utils/priceColor';
import { formatPct, formatPrice } from '../utils/formatters';
import { api } from '../utils/api';
import { addToWatchlist, TICKER_RE } from '../utils/watchlist';
import { SIGNAL_CONFIG } from '../types';

interface Item {
  id: string;
  group: string;
  icon: React.ReactNode;
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  keywords?: string;
  run: () => void;
}

interface ScannerRow {
  rank: number;
  ticker: string;
  score: number;
  price: number | null;
  change_pct: number | null;
  company_name: string;
}

interface Props {
  onSelectTicker: (ticker: string) => void;
  onHome: () => void;
}

/** ⌘K — one box to jump to any stock (watchlist, scanner candidates, or any symbol) and run any action. */
export function CommandPalette({ onSelectTicker, onHome }: Props) {
  const { L } = useL();
  const { i18n } = useTranslation();
  const { getColor } = useFinanceColors();
  const summaries = useStore((s) => s.summaries);
  const recent = useStore((s) => s.recent);
  const selectedTicker = useStore((s) => s.selectedTicker);
  const close = () => {
    // Release focus right away: the dialog lingers ~150ms for its exit animation and
    // would otherwise swallow the next shortcut the user presses.
    (document.activeElement as HTMLElement | null)?.blur?.();
    useStore.getState().setShowPalette(false);
  };

  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [scannerRows, setScannerRows] = useState<ScannerRow[]>([]);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ top50_preview: ScannerRow[] }>('/api/scanner/status')
      .then((d) => setScannerRows(d.top50_preview || []))
      .catch(() => {});
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const st = useStore.getState();
    const go = (ticker: string) => () => {
      onSelectTicker(ticker);
      close();
    };
    const act = (fn: () => void) => () => {
      close();
      fn();
    };
    const matches = (...fields: Array<string | undefined>) => !q || fields.some((f) => f?.toLowerCase().includes(q));
    const quote = (price: number | null | undefined, pct: number | null | undefined) => (
      <span className="flex items-center gap-2 font-mono text-[11px]">
        <span className="text-gray-300">{formatPrice(price)}</span>
        <span className={`w-14 text-right ${getColor(pct)}`}>{formatPct(pct)}</span>
      </span>
    );

    const out: Item[] = [];
    const watch = new Set(summaries.map((s) => s.ticker));

    // Recently viewed (only on an empty query)
    if (!q) {
      recent
        .filter((t) => t !== selectedTicker)
        .slice(0, 4)
        .forEach((t) => {
          const row = summaries.find((s) => s.ticker === t);
          out.push({
            id: `recent-${t}`,
            group: L('最近查看', 'Recently viewed'),
            icon: <TrendingUp className="w-4 h-4 text-gray-500" />,
            title: t,
            subtitle: row?.company_name,
            right: row ? quote(row.price, row.change_pct) : undefined,
            run: go(t),
          });
        });
    }

    // Watchlist
    summaries
      .filter((s) => matches(s.ticker, s.company_name, s.sector))
      .sort((a, b) => Number(b.ticker.toLowerCase() === q) - Number(a.ticker.toLowerCase() === q) || Number(b.ticker.toLowerCase().startsWith(q)) - Number(a.ticker.toLowerCase().startsWith(q)))
      .slice(0, q ? 8 : 5)
      .forEach((s) => {
        const cfg = SIGNAL_CONFIG[s.signal] || SIGNAL_CONFIG.unknown;
        out.push({
          id: `watch-${s.ticker}`,
          group: L('监控列表', 'Watchlist'),
          icon: <span className={`w-2 h-2 rounded-full ${cfg.bar}`} />,
          title: s.ticker,
          subtitle: `${s.company_name} · ${L(cfg.label, cfg.labelEn)} ${s.confidence}%`,
          right: quote(s.price, s.change_pct),
          run: go(s.ticker),
        });
      });

    // Scanner candidates not already on the watchlist (search only)
    if (q) {
      scannerRows
        .filter((r) => !watch.has(r.ticker) && matches(r.ticker, r.company_name))
        .slice(0, 5)
        .forEach((r) =>
          out.push({
            id: `scan-${r.ticker}`,
            group: L('扫描器候选', 'Scanner candidates'),
            icon: <ScanLine className="w-4 h-4 text-blue-400" />,
            title: r.ticker,
            subtitle: `${r.company_name} · ${L('排名', 'Rank')} #${r.rank} · ${L('评分', 'Score')} ${Math.round(r.score)}`,
            right: quote(r.price, r.change_pct),
            run: go(r.ticker),
          }),
        );

      // Any symbol at all
      const symbol = query.trim().toUpperCase();
      if (TICKER_RE.test(symbol) && !watch.has(symbol)) {
        out.push({
          id: `open-${symbol}`,
          group: L('任意代码', 'Any symbol'),
          icon: <Search className="w-4 h-4 text-gray-400" />,
          title: L(`查看 ${symbol} 的 AI 分析`, `Open AI analysis for ${symbol}`),
          subtitle: L('即时拉取行情并分析，不加入监控列表', 'Fetched on demand — not added to the watchlist'),
          run: go(symbol),
        });
        out.push({
          id: `add-${symbol}`,
          group: L('任意代码', 'Any symbol'),
          icon: <Plus className="w-4 h-4 text-emerald-400" />,
          title: L(`将 ${symbol} 加入监控列表`, `Add ${symbol} to the watchlist`),
          subtitle: L('固定监控，每分钟刷新', 'Pinned and refreshed every minute'),
          run: act(async () => {
            if (await addToWatchlist(symbol)) onSelectTicker(symbol);
          }),
        });
      }
    }

    // Actions
    const actions: Array<Omit<Item, 'group'>> = [
      { id: 'a-home', icon: <LayoutDashboard className="w-4 h-4" />, title: L('市场总览', 'Market overview'), keywords: 'home dashboard overview 首页 总览', right: <kbd>Esc</kbd>, run: act(onHome) },
      { id: 'a-paper', icon: <Bot className="w-4 h-4 text-purple-400" />, title: L('AI 模拟交易', 'AI paper trading'), keywords: 'paper trading 模拟 交易 持仓', right: <kbd>P</kbd>, run: act(() => st.setShowPaperDashboard(true)) },
      { id: 'a-backtest', icon: <FlaskConical className="w-4 h-4" />, title: L('策略回测', 'Strategy backtest'), keywords: 'backtest 回测', right: <kbd>B</kbd>, run: act(() => st.setShowBacktest(true)) },
      {
        id: 'a-scan', icon: <ScanLine className="w-4 h-4" />, title: L('立即扫描全市场', 'Scan the market now'), keywords: 'scan scanner 扫描',
        run: act(() =>
          api('/api/scanner/trigger', { method: 'POST' })
            .then(() => toast('info', L('已开始全市场扫描', 'Market scan started')))
            .catch((e) => toast('error', L('无法启动扫描', 'Could not start the scan'), e.message)),
        ),
      },
      ...(selectedTicker
        ? [{
            id: 'a-refresh', icon: <RefreshCw className="w-4 h-4" />, title: L(`刷新 ${selectedTicker} 的数据与分析`, `Refresh ${selectedTicker} data & analysis`), keywords: 'refresh reload 刷新', right: <kbd>R</kbd>,
            run: act(() => window.dispatchEvent(new CustomEvent('stockpilot:refresh'))),
          }, {
            id: 'a-pin', icon: <Star className="w-4 h-4 text-yellow-400" />, title: L(`固定 / 取消固定 ${selectedTicker}`, `Pin / unpin ${selectedTicker}`), keywords: 'pin star favorite 固定 收藏', right: <kbd>S</kbd>,
            run: act(() => window.dispatchEvent(new CustomEvent('stockpilot:pin'))),
          }]
        : []),
      { id: 'a-lang', icon: <Languages className="w-4 h-4" />, title: L('Switch to English', '切换到中文'), keywords: 'language english chinese 语言 中文', run: act(() => i18n.changeLanguage(i18n.language?.startsWith('zh') ? 'en' : 'zh')) },
      {
        id: 'a-colors', icon: <Palette className="w-4 h-4" />,
        title: st.colorScheme === 'green-up' ? L('涨跌颜色：改为红涨绿跌', 'Price colours: switch to red-up / green-down') : L('涨跌颜色：改为绿涨红跌', 'Price colours: switch to green-up / red-down'),
        keywords: 'color colour red green 颜色 红涨 绿涨',
        run: act(() => st.setColorScheme(st.colorScheme === 'green-up' ? 'red-up' : 'green-up')),
      },
      { id: 'a-density', icon: <Rows3 className="w-4 h-4" />, title: st.density === 'compact' ? L('列表：切换为详细卡片', 'List: switch to detailed cards') : L('列表：切换为紧凑模式', 'List: switch to compact rows'), keywords: 'density compact 紧凑 列表', run: act(() => st.setDensity(st.density === 'compact' ? 'comfortable' : 'compact')) },
      { id: 'a-settings', icon: <Settings className="w-4 h-4" />, title: L('设置', 'Settings'), keywords: 'settings api key 设置 密钥', right: <kbd>,</kbd>, run: act(() => st.setShowSettings(true)) },
      { id: 'a-keys', icon: <Keyboard className="w-4 h-4" />, title: L('键盘快捷键', 'Keyboard shortcuts'), keywords: 'keyboard shortcuts help 快捷键 帮助', right: <kbd>?</kbd>, run: act(() => st.setShowShortcuts(true)) },
    ];
    actions.filter((a) => matches(a.title, a.keywords)).forEach((a) => out.push({ ...a, group: L('操作', 'Actions') }));

    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, summaries, scannerRows, recent, selectedTicker, L, getColor]);

  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor((c) => (items.length ? (c + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => (items.length ? (c - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[cursor]?.run();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation(); // don't let the app-level Escape ("back to overview") fire as well
      close();
    }
  };

  let lastGroup = '';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.12 }}
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-start justify-center p-3 pt-[8vh] md:pt-[14vh]"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={L('搜索与命令', 'Search and commands')}
        initial={{ opacity: 0, y: -12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.14 }}
        className="w-full max-w-xl bg-[#17181c] border border-white/10 rounded-2xl shadow-2xl shadow-black/60 overflow-hidden flex flex-col max-h-[70vh]"
      >
        <div className="flex items-center gap-3 px-4 border-b border-white/8">
          <Search className="w-4 h-4 text-gray-500 flex-shrink-0" />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={L('输入代码、公司名或命令…', 'Type a ticker, company or command…')}
            aria-label={L('搜索', 'Search')}
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[cursor] ? `palette-${items[cursor].id}` : undefined}
            autoComplete="off"
            spellCheck={false}
            className="flex-1 bg-transparent py-3.5 text-sm text-white placeholder-gray-500"
          />
          <kbd>Esc</kbd>
        </div>

        <div ref={listRef} id="palette-list" role="listbox" className="overflow-y-auto custom-scrollbar p-1.5">
          {items.length === 0 && (
            <div className="text-center text-xs text-gray-500 py-10">{L(`没有找到 “${query}” 相关的股票或命令`, `No stocks or commands match "${query}"`)}</div>
          )}
          {items.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : null;
            lastGroup = item.group;
            const active = i === cursor;
            return (
              <div key={item.id}>
                {header && <div className="px-2.5 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-600">{header}</div>}
                <div
                  id={`palette-${item.id}`}
                  role="option"
                  aria-selected={active}
                  data-active={active}
                  onMouseMove={() => cursor !== i && setCursor(i)}
                  onClick={item.run}
                  className={`flex items-center gap-3 px-2.5 py-2 rounded-lg cursor-pointer ${active ? 'bg-blue-500/15' : ''}`}
                >
                  <span className="w-5 flex items-center justify-center text-gray-400 flex-shrink-0">{item.icon}</span>
                  <div className="flex-1 min-w-0">
                    <div className={`text-[13px] font-medium truncate ${active ? 'text-white' : 'text-gray-200'}`}>{item.title}</div>
                    {item.subtitle && <div className="text-[11px] text-gray-500 truncate">{item.subtitle}</div>}
                  </div>
                  {item.right && <span className="flex-shrink-0">{item.right}</span>}
                </div>
              </div>
            );
          })}
        </div>

        <div className="hidden md:flex items-center gap-4 px-4 py-2 border-t border-white/8 text-[10px] text-gray-500">
          <span className="flex items-center gap-1"><kbd>↑</kbd><kbd>↓</kbd> {L('选择', 'navigate')}</span>
          <span className="flex items-center gap-1"><kbd><CornerDownLeft className="w-2.5 h-2.5 inline" /></kbd> {L('确认', 'select')}</span>
          <span className="ml-auto">{L('可输入任意美股代码', 'Any US ticker works')}</span>
        </div>
      </motion.div>
    </motion.div>
  );
}
