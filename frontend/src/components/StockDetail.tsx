import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { RefreshCw, TrendingUp, TrendingDown, BarChart2, Brain, Newspaper, Youtube, Activity } from 'lucide-react';
import { useStore } from '../store/store';
import { PriceChart } from './PriceChart';
import { TechnicalPanel } from './TechnicalPanel';
import { AIAnalysisCard } from './AIAnalysisCard';
import { NewsPanel } from './NewsPanel';
import { YouTubePanel } from './YouTubePanel';
import { TradingPanel } from './TradingPanel';
import { formatPrice, formatPct, formatVolume, formatMarketCap } from '../utils/formatters';
import type { TickerDetail } from '../types';

interface Props {
  ticker: string;
  onRequestDetail: (ticker: string) => void;
}

export function StockDetail({ ticker, onRequestDetail }: Props) {
  const { t, i18n } = useTranslation(['common', 'trading', 'analysis']);
  const isZh = i18n.language?.startsWith('zh');

  const DETAIL_TABS = [
    { key: 'chart', label: isZh ? 'K线图' : 'Chart', icon: BarChart2 },
    { key: 'technical', label: isZh ? '技术指标' : 'Indicators', icon: Activity },
    { key: 'ai', label: isZh ? 'AI 分析' : 'AI Analysis', icon: Brain },
    { key: 'news', label: isZh ? '新闻' : 'News', icon: Newspaper },
    { key: 'youtube', label: isZh ? '视频' : 'Videos', icon: Youtube },
  ];

  const { tickerDetails } = useStore();
  const detail: TickerDetail | undefined = tickerDetails[ticker];
  const [activeTab, setActiveTab] = useState('chart');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!detail) {
      onRequestDetail(ticker);
    }
  }, [ticker, detail, onRequestDetail]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetch(`/api/stocks/${ticker}/refresh`, { method: 'POST' });
      onRequestDetail(ticker);
    } finally {
      setRefreshing(false);
    }
  };

  if (!detail) {
    return (
      <div className="flex-1 flex items-center justify-center flex-col gap-3">
        <div className="w-10 h-10 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        <div className="text-sm text-gray-500">加载 {ticker} 数据...</div>
      </div>
    );
  }

  const { stock, analysis, news, reddit, youtube } = detail;
  const isUp = (stock.change_pct ?? 0) >= 0;

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex-shrink-0 p-4 border-b border-white/5">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-white">{stock.ticker}</h1>
              <div className="text-sm text-gray-400">{stock.company_name}</div>
              {stock.sector && (
                <span className="text-[10px] text-gray-500 bg-white/5 px-2 py-0.5 rounded-full border border-white/10">
                  {stock.sector}
                </span>
              )}
            </div>
            <div className="flex items-center gap-4 mt-1">
              <span className="text-3xl font-mono font-bold text-white">{formatPrice(stock.price)}</span>
              <div className={`flex items-center gap-1 ${isUp ? 'text-emerald-400' : 'text-red-400'}`}>
                {isUp ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                <span className="text-lg font-mono font-semibold">{formatPct(stock.change_pct)}</span>
                <span className="text-sm font-mono">({formatPrice(stock.change, 2)})</span>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-4">
            {/* Key stats */}
            <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs">
              {[
                { label: isZh ? '成交量' : 'Volume', value: formatVolume(stock.volume) },
                { label: isZh ? '均量' : 'Avg Vol', value: formatVolume(stock.avg_volume) },
                { label: isZh ? '市值' : 'Mkt Cap', value: formatMarketCap(stock.market_cap) },
                { label: 'P/E', value: stock.pe_ratio ? stock.pe_ratio.toFixed(1) : '—' },
                { label: isZh ? '52W高' : '52W Hi', value: formatPrice(stock.week52_high) },
                { label: isZh ? '52W低' : '52W Lo', value: formatPrice(stock.week52_low) },
              ].map(({ label, value }) => (
                <div key={label} className="flex gap-1.5">
                  <span className="text-gray-600">{label}</span>
                  <span className="text-gray-300 font-mono">{value}</span>
                </div>
              ))}
            </div>

            {/* Reddit sentiment */}
            {reddit && (
              <div className={`flex flex-col items-center justify-center w-20 h-16 rounded-xl border text-xs ${
                reddit.overall_sentiment === 'bullish' ? 'bg-emerald-500/10 border-emerald-500/20' :
                reddit.overall_sentiment === 'bearish' ? 'bg-red-500/10 border-red-500/20' :
                'bg-gray-500/10 border-gray-500/20'
              }`}>
                <div className="text-lg">
                  {reddit.overall_sentiment === 'bullish' ? '🚀' : reddit.overall_sentiment === 'bearish' ? '📉' : '💬'}
                </div>
                <div className={`font-semibold ${
                  reddit.overall_sentiment === 'bullish' ? 'text-emerald-400' :
                  reddit.overall_sentiment === 'bearish' ? 'text-red-400' : 'text-gray-400'
                }`}>Reddit</div>
                <div className="text-gray-600">{reddit.total_mentions} 提及</div>
              </div>
            )}

            <button
              onClick={handleRefresh}
              disabled={refreshing}
              className="p-2 rounded-xl text-gray-500 hover:text-white hover:bg-white/10 transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Tab nav */}
        <div className="flex gap-1 mt-3">
          {DETAIL_TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              onClick={() => setActiveTab(key)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                activeTab === key
                  ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 custom-scrollbar">
        {activeTab === 'chart' && (
          <div className="h-full min-h-[400px]">
            <PriceChart
              ticker={stock.ticker}
              ohlcv={stock.ohlcv}
              technicals={stock.technicals}
              currentPrice={stock.price}
              changePct={stock.change_pct}
            />
          </div>
        )}

        {activeTab === 'technical' && (
          <TechnicalPanel technicals={stock.technicals} price={stock.price} />
        )}

        {activeTab === 'ai' && analysis && (
          <AIAnalysisCard analysis={analysis} currentPrice={stock.price} />
        )}

        {activeTab === 'news' && (
          <NewsPanel news={news || []} />
        )}

        {activeTab === 'youtube' && (
          <YouTubePanel videos={youtube || []} />
        )}
      </div>

      {/* Trading panel at bottom */}
      {analysis && (
        <TradingPanel ticker={ticker} price={stock.price} analysis={analysis} />
      )}
    </div>
  );
}
