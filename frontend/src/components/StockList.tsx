import { useEffect, useRef, useState } from 'react';
import { ArrowDownWideNarrow, Plus, Rows3, Rows4, ScanLine, Search, X } from 'lucide-react';
import { useStore } from '../store/store';
import type { SortKey } from '../store/store';
import { StockCard } from './StockCard';
import type { Signal } from '../types';
import { SIGNAL_CONFIG, SIGNAL_ORDER } from '../types';
import { useL } from '../hooks/useL';
import { useVisibleStocks } from '../hooks/useVisibleStocks';
import { api } from '../utils/api';
import { addToWatchlist, togglePin } from '../utils/watchlist';
import { toast } from '../store/store';

interface Props {
  onSelectTicker: (ticker: string) => void;
}

interface ScannerStatus {
  status: string;
  last_updated_ago: number | null;
  total_candidates: number;
  scanned?: number;
  top50_count: number;
  progress: number;
}

function agoLabel(seconds: number | null, L: (zh: string, en: string) => string) {
  if (seconds == null) return L('等待首次扫描', 'Awaiting first scan');
  if (seconds < 60) return L('刚刚更新', 'Updated just now');
  if (seconds < 3600) return L(`${Math.floor(seconds / 60)} 分钟前更新`, `Updated ${Math.floor(seconds / 60)}m ago`);
  return L(`${Math.floor(seconds / 3600)} 小时前更新`, `Updated ${Math.floor(seconds / 3600)}h ago`);
}

export function StockList({ onSelectTicker }: Props) {
  const { L } = useL();
  const summaries = useStore((s) => s.summaries);
  const loaded = useStore((s) => s.summariesLoaded);
  const selectedTicker = useStore((s) => s.selectedTicker);
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const sortKey = useStore((s) => s.sortKey);
  const setSortKey = useStore((s) => s.setSortKey);
  const density = useStore((s) => s.density);
  const setDensity = useStore((s) => s.setDensity);
  const pinned = useStore((s) => s.pinned);
  const lastWsMessage = useStore((s) => s.lastWsMessage);

  const [search, setSearch] = useState('');
  const [addTicker, setAddTicker] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [adding, setAdding] = useState(false);
  const [scanner, setScanner] = useState<ScannerStatus | null>(null);
  const selectedRef = useRef<HTMLDivElement>(null);
  const addInputRef = useRef<HTMLInputElement>(null);

  const filtered = useVisibleStocks(search);
  const scanning = scanner?.status === 'scanning';

  // Scanner status: poll faster while a scan is running, and refresh on scanner WS events.
  useEffect(() => {
    let alive = true;
    const load = () =>
      api<ScannerStatus>('/api/scanner/status')
        .then((d) => alive && setScanner(d))
        .catch(() => {});
    load();
    const timer = setInterval(load, scanning ? 5_000 : 30_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [scanning, lastWsMessage]);

  // Keep the selected card in view (keyboard navigation, deep links).
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedTicker]);

  useEffect(() => {
    if (showAdd) addInputRef.current?.focus();
  }, [showAdd]);

  const counts: Record<string, number> = { all: summaries.length };
  summaries.forEach((s) => {
    counts[s.signal] = (counts[s.signal] || 0) + 1;
  });

  const tabs: Array<{ key: Signal | 'all'; label: string; dot?: string }> = [
    { key: 'all', label: L('全部', 'All') },
    ...SIGNAL_ORDER.filter((k) => k !== 'unknown' || counts.unknown).map((k) => ({
      key: k,
      label: L(SIGNAL_CONFIG[k].label, SIGNAL_CONFIG[k].labelEn),
      dot: SIGNAL_CONFIG[k].bar,
    })),
  ];

  const handleAdd = async () => {
    if (!addTicker.trim() || adding) return;
    setAdding(true);
    const ok = await addToWatchlist(addTicker);
    setAdding(false);
    if (ok) {
      const t = addTicker.trim().toUpperCase();
      setAddTicker('');
      setShowAdd(false);
      onSelectTicker(t);
    }
  };

  const triggerScan = async () => {
    try {
      await api('/api/scanner/trigger', { method: 'POST' });
      setScanner((s) => (s ? { ...s, status: 'scanning', progress: 0 } : s));
      toast('info', L('已开始全市场扫描', 'Market scan started'), L('完成后会自动更新监控列表', 'The watchlist updates automatically when it finishes'));
    } catch (e) {
      toast('error', L('无法启动扫描', 'Could not start the scan'), (e as Error).message);
    }
  };

  const sortOptions: Array<{ key: SortKey; label: string }> = [
    { key: 'confidence', label: L('AI 置信度', 'AI confidence') },
    { key: 'change', label: L('涨跌幅', 'Change %') },
    { key: 'volume', label: L('相对成交量', 'Relative volume') },
    { key: 'ticker', label: L('代码 A→Z', 'Ticker A→Z') },
  ];

  return (
    <div className="flex flex-col h-full bg-dark-100 md:border-r border-white/5">
      {/* Header */}
      <div className="p-3 border-b border-white/5 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white flex items-center gap-2">
            {L('监控列表', 'Watchlist')}
            <span className="text-[10px] font-mono text-gray-500 bg-white/5 px-1.5 py-0.5 rounded-full">{summaries.length}</span>
          </h2>
          <div className="flex items-center gap-0.5">
            <button
              onClick={() => setDensity(density === 'compact' ? 'comfortable' : 'compact')}
              className="p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
              aria-label={L('切换列表密度', 'Toggle list density')}
              title={density === 'compact' ? L('切换为详细卡片', 'Switch to detailed cards') : L('切换为紧凑列表', 'Switch to compact rows')}
            >
              {density === 'compact' ? <Rows3 className="w-4 h-4" /> : <Rows4 className="w-4 h-4" />}
            </button>
            <button
              onClick={() => setShowAdd(!showAdd)}
              aria-expanded={showAdd}
              className={`p-1.5 rounded-lg transition-colors ${showAdd ? 'text-blue-400 bg-blue-500/15' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
              aria-label={L('添加股票', 'Add a stock')}
              title={L('添加股票到监控列表', 'Add a stock to the watchlist')}
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </div>

        {showAdd && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              handleAdd();
            }}
          >
            <input
              ref={addInputRef}
              value={addTicker}
              onChange={(e) => setAddTicker(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Escape' && setShowAdd(false)}
              placeholder={L('股票代码，如 NVDA', 'Ticker, e.g. NVDA')}
              aria-label={L('股票代码', 'Ticker symbol')}
              maxLength={9}
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="flex-1 min-w-0 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs font-mono text-white placeholder-gray-500 focus:border-blue-500/50"
            />
            <button
              type="submit"
              disabled={!addTicker.trim() || adding}
              className="px-3 py-1.5 bg-blue-500/20 hover:bg-blue-500/30 disabled:opacity-40 disabled:cursor-not-allowed text-blue-300 rounded-lg text-xs font-medium transition-colors"
            >
              {adding ? L('验证中…', 'Checking…') : L('添加', 'Add')}
            </button>
          </form>
        )}

        {/* Filter + sort */}
        <div className="flex gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setSearch('')}
              placeholder={L('筛选列表…', 'Filter list…')}
              aria-label={L('筛选监控列表', 'Filter watchlist')}
              className="w-full bg-white/5 border border-white/10 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-gray-500 focus:border-blue-500/50"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                aria-label={L('清除筛选', 'Clear filter')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-500 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <label className="relative flex-shrink-0" title={L('排序方式', 'Sort by')}>
            <ArrowDownWideNarrow className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500 pointer-events-none" />
            <select
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
              aria-label={L('排序方式', 'Sort by')}
              className="appearance-none bg-white/5 border border-white/10 rounded-lg pl-7 pr-2 py-1.5 text-xs text-gray-300 hover:text-white focus:border-blue-500/50 cursor-pointer max-w-[108px]"
            >
              {sortOptions.map((o) => (
                <option key={o.key} value={o.key} className="bg-[#1a1b1e]">
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Signal filter chips */}
        <div className="flex gap-1 overflow-x-auto scrollbar-hide -mx-3 px-3 md:flex-wrap md:overflow-visible" role="tablist" aria-label={L('按信号筛选', 'Filter by signal')}>
          {tabs.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap border transition-colors ${
                  active ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' : 'text-gray-400 border-transparent hover:text-gray-200 hover:bg-white/5'
                }`}
              >
                {tab.dot && <span className={`w-1.5 h-1.5 rounded-full ${tab.dot}`} />}
                {tab.label}
                <span className={`font-mono text-[10px] ${active ? 'text-blue-300/80' : 'text-gray-600'}`}>{counts[tab.key] ?? 0}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* List */}
      <div className={`flex-1 overflow-y-auto p-2 custom-scrollbar ${density === 'compact' ? 'space-y-1' : 'space-y-1.5'}`}>
        {!loaded || (summaries.length === 0 && scanning) ? (
          <>
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className={`skeleton ${density === 'compact' ? 'h-10' : 'h-[92px]'}`} />
            ))}
            <p className="text-center text-gray-500 text-[11px] pt-2">
              {scanning ? L('正在扫描全市场并分析，首次约需 1–2 分钟…', 'Scanning the market — the first run takes 1–2 minutes…') : L('正在连接数据服务…', 'Connecting to the data service…')}
            </p>
          </>
        ) : filtered.length === 0 ? (
          <div className="text-center py-10 px-4 space-y-2">
            <p className="text-gray-400 text-xs">
              {summaries.length === 0
                ? L('监控列表还是空的', 'The watchlist is empty')
                : search
                  ? L(`没有匹配 “${search}” 的股票`, `Nothing matches "${search}"`)
                  : L('该信号下暂无股票', 'No stocks with this signal right now')}
            </p>
            {summaries.length === 0 ? (
              <button onClick={() => setShowAdd(true)} className="text-xs text-blue-400 hover:text-blue-300">
                {L('+ 添加第一只股票', '+ Add your first stock')}
              </button>
            ) : (
              <button
                onClick={() => {
                  setSearch('');
                  setActiveTab('all');
                }}
                className="text-xs text-blue-400 hover:text-blue-300"
              >
                {L('清除筛选条件', 'Clear filters')}
              </button>
            )}
          </div>
        ) : (
          filtered.map((stock) => (
            <StockCard
              key={stock.ticker}
              ref={selectedTicker === stock.ticker ? selectedRef : undefined}
              stock={stock}
              density={density}
              isSelected={selectedTicker === stock.ticker}
              isPinned={!!pinned[stock.ticker]}
              onClick={() => onSelectTicker(stock.ticker)}
              onTogglePin={() => togglePin(stock.ticker)}
            />
          ))
        )}
      </div>

      {/* Scanner status */}
      {scanner && (
        <div className="relative px-3 py-2 border-t border-white/5 flex items-center gap-2 text-[10.5px] flex-shrink-0">
          {scanning && (
            <div className="absolute left-0 top-0 h-[2px] bg-blue-400 transition-[width] duration-700" style={{ width: `${Math.max(3, scanner.progress)}%` }} />
          )}
          <ScanLine className={`w-3.5 h-3.5 flex-shrink-0 ${scanning ? 'text-blue-400 animate-pulse' : 'text-emerald-400'}`} />
          <div className="flex-1 min-w-0 truncate">
            {scanning ? (
              <span className="text-blue-300">{L(`全市场扫描中 ${scanner.progress}%`, `Scanning market ${scanner.progress}%`)}</span>
            ) : (
              <span className="text-gray-400">
                {L(`扫描器 · ${scanner.total_candidates} 只候选`, `Scanner · ${scanner.total_candidates} candidates`)}
                <span className="text-gray-600"> · {agoLabel(scanner.last_updated_ago, L)}</span>
              </span>
            )}
          </div>
          {!scanning && (
            <button onClick={triggerScan} className="text-blue-400 hover:text-blue-300 font-medium whitespace-nowrap">
              {L('立即扫描', 'Scan now')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
