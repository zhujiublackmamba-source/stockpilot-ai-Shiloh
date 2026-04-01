import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { Search, Plus, X, ScanLine } from 'lucide-react';
import { useStore } from '../store/store';
import { StockCard } from './StockCard';
import type { Signal } from '../types';
import { SIGNAL_CONFIG } from '../types';

interface Props {
  onSelectTicker: (ticker: string) => void;
}

interface ScannerStatus {
  status: string;
  last_updated_ago: number | null;
  total_candidates: number;
  top50_count: number;
  progress: number;
}

export function StockList({ onSelectTicker }: Props) {
  const { t, i18n } = useTranslation(['common', 'trading', 'analysis']);
  const isZh = i18n.language?.startsWith('zh');
  const { summaries, selectedTicker, activeTab, setActiveTab } = useStore();
  const [search, setSearch] = useState('');
  const [addTicker, setAddTicker] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<ScannerStatus | null>(null);
  const [manualCount, setManualCount] = useState(0);

  const TABS: Array<{ key: Signal | 'all'; label: string; icon: string }> = [
    { key: 'all', label: isZh ? '全部' : 'All', icon: '📊' },
    { key: 'bottom_fishing', label: t('trading:signals.bottomFishing'), icon: '🟢' },
    { key: 'steady_uptrend', label: t('trading:signals.steadyUptrend'), icon: '📈' },
    { key: 'near_entry', label: t('trading:signals.nearEntry'), icon: '⚡' },
    { key: 'danger_zone', label: t('trading:signals.dangerZone'), icon: '🔴' },
  ];

  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const [scanRes, wlRes] = await Promise.all([
          fetch('/api/scanner/status'),
          fetch('/api/stocks/watchlist'),
        ]);
        const scanData = await scanRes.json();
        const wlData = await wlRes.json();
        setScannerStatus(scanData);
        setManualCount((wlData.tickers || []).filter((t: any) => t.is_manual).length);
      } catch { /* ignore */ }
    };
    fetchStatus();
    const t = setInterval(fetchStatus, 30000);
    return () => clearInterval(t);
  }, []);

  const filtered = summaries.filter((s) => {
    if (activeTab !== 'all' && s.signal !== activeTab) return false;
    if (search && !s.ticker.toLowerCase().includes(search.toLowerCase()) && !s.company_name.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const counts: Record<string, number> = { all: summaries.length };
  summaries.forEach((s) => {
    counts[s.signal] = (counts[s.signal] || 0) + 1;
  });

  const handleAddTicker = async () => {
    const t = addTicker.trim().toUpperCase();
    if (!t) return;
    try {
      await fetch('/api/stocks/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker: t }),
      });
      setAddTicker('');
      setShowAdd(false);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div className="flex flex-col h-full bg-dark-100 border-r border-white/5">
      {/* Scanner status bar */}
      {scannerStatus && (
        <div className={`px-3 py-1.5 border-b border-white/5 flex items-center gap-1.5 text-[10px] ${
          scannerStatus.status === 'scanning' ? 'bg-blue-500/5' : 'bg-white/2'
        }`}>
          <ScanLine className={`w-3 h-3 flex-shrink-0 ${scannerStatus.status === 'scanning' ? 'text-blue-400 animate-pulse' : 'text-emerald-500'}`} />
          <span className={scannerStatus.status === 'scanning' ? 'text-blue-400' : 'text-emerald-500'}>
            {scannerStatus.status === 'scanning'
              ? isZh ? `扫描中 ${scannerStatus.progress}%` : `Scanning ${scannerStatus.progress}%`
              : isZh ? '🔄 自动监控最优20只' : '🔄 Auto-monitoring top 20'}
          </span>
          <span className="text-gray-700">|</span>
          <span className="text-gray-600">
            {scannerStatus.last_updated_ago == null
              ? (isZh ? '等待首次扫描' : 'Awaiting first scan')
              : scannerStatus.last_updated_ago < 60
              ? (isZh ? '上次换仓: 刚刚' : 'Last rotation: just now')
              : (isZh ? `上次换仓: ${Math.floor(scannerStatus.last_updated_ago / 60)}分钟前` : `Last rotation: ${Math.floor(scannerStatus.last_updated_ago / 60)}m ago`)}
          </span>
          <span className="text-gray-700">|</span>
          <span className="text-gray-600">{isZh ? `手动固定: ${manualCount}只` : `Pinned: ${manualCount}`}</span>
        </div>
      )}

      {/* Header */}
      <div className="p-3 border-b border-white/5 space-y-2">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-white">{t('common:nav.stocks')}</h2>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="p-1 rounded text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {/* Add ticker */}
        <AnimatePresence>
          {showAdd && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="flex gap-2 overflow-hidden"
            >
              <input
                value={addTicker}
                onChange={(e) => setAddTicker(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === 'Enter' && handleAddTicker()}
                placeholder={isZh ? '输入股票代码...' : 'Enter ticker...'}
                className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500/50"
              />
              <button onClick={handleAddTicker} className="px-3 py-1.5 bg-blue-500/20 hover:bg-blue-500/30 text-blue-400 rounded-lg text-xs transition-colors">
                {isZh ? '添加' : 'Add'}
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-500" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common:actions.search') + '...'}
            className="w-full bg-white/5 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500/50"
          />
        </div>

        {/* Tabs */}
        <div className="flex gap-1 flex-wrap">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-medium transition-all ${
                activeTab === tab.key
                  ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {counts[tab.key] !== undefined && (
                <span className={`px-1 rounded-full text-[9px] ${activeTab === tab.key ? 'bg-blue-500/30' : 'bg-white/10'}`}>
                  {counts[tab.key]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
        <AnimatePresence mode="popLayout">
          {filtered.length === 0 ? (
            <div className="text-center text-gray-600 text-xs py-8">
              {summaries.length === 0 ? (isZh ? '数据加载中...' : 'Loading data...') : (isZh ? '无匹配股票' : 'No matching stocks')}
            </div>
          ) : (
            filtered.map((stock) => (
              <StockCard
                key={stock.ticker}
                stock={stock}
                isSelected={selectedTicker === stock.ticker}
                onClick={() => onSelectTicker(stock.ticker)}
              />
            ))
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
