import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity, AlertTriangle, ArrowLeft, ArrowRight, BarChart2, Brain, LayoutGrid, Newspaper, Plus, RefreshCw,
  ShieldAlert, Star, Target, Trash2, TrendingDown, TrendingUp, Youtube,
} from 'lucide-react';
import { useStore, toast } from '../store/store';
import { PriceChart } from './PriceChart';
import { TechnicalPanel } from './TechnicalPanel';
import { AIAnalysisCard } from './AIAnalysisCard';
import { NewsPanel } from './NewsPanel';
import { YouTubePanel } from './YouTubePanel';
import { TradingPanel } from './TradingPanel';
import { PriceAlertButton } from './PriceAlertButton';
import { AdvancedIndicators } from './AdvancedIndicators';
import { FundamentalsCard } from './FundamentalsCard';
import { formatPrice, formatPct, formatVolume, formatMarketCap, getRsiColor } from '../utils/formatters';
import { useFinanceColors } from '../utils/priceColor';
import { useL } from '../hooks/useL';
import { api } from '../utils/api';
import { addToWatchlist, removeFromWatchlist, togglePin } from '../utils/watchlist';
import { SIGNAL_CONFIG } from '../types';
import type { AIAnalysis, StockData, TickerDetail } from '../types';

interface Props {
  ticker: string;
  onRequestDetail: (ticker: string) => void;
  onBack: () => void;
}

const TAB_KEYS = ['overview', 'chart', 'technical', 'ai', 'news', 'youtube'] as const;
type TabKey = (typeof TAB_KEYS)[number];

function timeAgo(ts: number, now: number, L: (zh: string, en: string) => string) {
  const s = Math.max(0, Math.floor(now / 1000 - ts));
  if (s < 10) return L('刚刚', 'just now');
  if (s < 60) return L(`${s} 秒前`, `${s}s ago`);
  if (s < 3600) return L(`${Math.floor(s / 60)} 分钟前`, `${Math.floor(s / 60)}m ago`);
  return L(`${Math.floor(s / 3600)} 小时前`, `${Math.floor(s / 3600)}h ago`);
}

/** 52-week range with a marker for the current price. */
function RangeBar({ low, high, price }: { low: number | null; high: number | null; price: number }) {
  const { L } = useL();
  if (low == null || high == null || high <= low) return null;
  const pos = Math.max(0, Math.min(100, ((price - low) / (high - low)) * 100));
  return (
    <div className="min-w-[180px]">
      <div className="flex justify-between text-[10px] text-gray-500 mb-1">
        <span>{L('52周范围', '52-week range')}</span>
        <span className="font-mono text-gray-400">{pos.toFixed(0)}%</span>
      </div>
      <div className="relative h-1.5 rounded-full bg-gradient-to-r from-red-500/40 via-yellow-500/40 to-emerald-500/40">
        <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-white border-2 border-[#141517] shadow" style={{ left: `${pos}%` }} />
      </div>
      <div className="flex justify-between text-[10px] font-mono text-gray-500 mt-1">
        <span>{formatPrice(low)}</span>
        <span>{formatPrice(high)}</span>
      </div>
    </div>
  );
}

/** Compact AI verdict + trade plan for the Overview tab. */
function VerdictCard({ analysis, price, onMore }: { analysis: AIAnalysis; price: number; onMore: () => void }) {
  const { L } = useL();
  const cfg = SIGNAL_CONFIG[analysis.signal] || SIGNAL_CONFIG.unknown;
  const tr = analysis.trading || ({} as AIAnalysis['trading']);
  const dist = (v: number | null | undefined) => (v != null && price ? ((v - price) / price) * 100 : null);
  const risk = tr.stop_loss != null ? price - tr.stop_loss : null;
  const reward = tr.target_price_1 != null ? tr.target_price_1 - price : null;
  const rr = risk && reward && risk > 0 && reward > 0 ? reward / risk : null;
  const inZone = tr.buy_zone_low != null && tr.buy_zone_high != null && price >= tr.buy_zone_low && price <= tr.buy_zone_high;

  const levels: Array<{ label: string; value: number | null | undefined; color: string }> = [
    { label: L('目标 2', 'Target 2'), value: tr.target_price_2, color: 'text-purple-400' },
    { label: L('目标 1', 'Target 1'), value: tr.target_price_1, color: 'text-blue-400' },
    { label: L('买入区上沿', 'Buy zone high'), value: tr.buy_zone_high, color: 'text-emerald-400' },
    { label: L('买入区下沿', 'Buy zone low'), value: tr.buy_zone_low, color: 'text-emerald-400' },
    { label: L('止损', 'Stop loss'), value: tr.stop_loss, color: 'text-red-400' },
  ];

  return (
    <section className={`rounded-2xl border p-4 ${cfg.bg} ${cfg.border}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] uppercase tracking-wider text-gray-500 flex items-center gap-1">
            <Brain className="w-3 h-3" /> {L('AI 结论', 'AI verdict')}
            <span className="normal-case tracking-normal text-gray-600">
              · {analysis.ai_powered ? (analysis.ai_provider ? analysis.ai_provider.charAt(0).toUpperCase() + analysis.ai_provider.slice(1) : 'AI') : L('技术面规则', 'rule-based')}
            </span>
          </div>
          <div className={`text-lg font-bold mt-0.5 ${cfg.color}`}>{L(cfg.label, cfg.labelEn)}</div>
        </div>
        <div className="text-right flex-shrink-0">
          <div className={`text-2xl font-mono font-bold leading-none ${cfg.color}`}>{analysis.confidence}%</div>
          <div className="text-[10px] text-gray-500 mt-1">{L('置信度', 'confidence')}</div>
        </div>
      </div>
      {analysis.one_line_summary && <p className="text-xs text-gray-300 mt-2 leading-relaxed">{analysis.one_line_summary}</p>}

      <div className="mt-3 pt-3 border-t border-white/8 space-y-1">
        <div className="flex items-center justify-between text-[10px] text-gray-500 mb-1.5">
          <span className="flex items-center gap-1"><Target className="w-3 h-3" /> {L('交易计划', 'Trade plan')}</span>
          {inZone && <span className="px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">{L('现价处于买入区', 'Price is in the buy zone')}</span>}
        </div>
        {levels.map(({ label, value, color }) => {
          const d = dist(value);
          return (
            <div key={label} className="flex items-center justify-between text-xs">
              <span className="text-gray-400">{label}</span>
              <span className="flex items-center gap-2 font-mono">
                <span className={`font-semibold ${color}`}>{formatPrice(value)}</span>
                <span className="w-14 text-right text-[11px] text-gray-500">{d != null ? `${d >= 0 ? '+' : ''}${d.toFixed(1)}%` : ''}</span>
              </span>
            </div>
          );
        })}
        <div className="flex items-center justify-between text-xs pt-1.5 mt-1.5 border-t border-white/8">
          <span className="text-gray-400" title={L('（目标1 − 现价）÷（现价 − 止损）', '(Target 1 − price) ÷ (price − stop)')}>{L('盈亏比', 'Reward : risk')}</span>
          <span className={`font-mono font-semibold ${rr == null ? 'text-gray-500' : rr >= 2 ? 'text-emerald-400' : rr >= 1 ? 'text-yellow-400' : 'text-red-400'}`}>{rr != null ? `${rr.toFixed(1)} : 1` : '—'}</span>
        </div>
        {tr.time_horizon && (
          <div className="flex items-center justify-between text-xs">
            <span className="text-gray-400">{L('持有周期', 'Time horizon')}</span>
            <span className="text-gray-300">{tr.time_horizon}</span>
          </div>
        )}
      </div>

      <button onClick={onMore} className="mt-3 w-full flex items-center justify-center gap-1 text-[11px] text-gray-300 hover:text-white bg-white/5 hover:bg-white/10 rounded-lg py-1.5 transition-colors">
        {L('查看完整 AI 分析', 'Read the full AI analysis')} <ArrowRight className="w-3 h-3" />
      </button>
    </section>
  );
}

function Snapshot({ stock, reddit }: { stock: StockData; reddit: TickerDetail['reddit'] }) {
  const { L } = useL();
  const t = stock.technicals || ({} as StockData['technicals']);
  const trend = (sma: number | null) => (sma == null ? null : stock.price > sma);
  const rows: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: 'RSI (14)',
      value: t.rsi != null ? <span className={getRsiColor(t.rsi)}>{t.rsi.toFixed(1)} · {t.rsi < 30 ? L('超卖', 'oversold') : t.rsi > 70 ? L('超买', 'overbought') : L('中性', 'neutral')}</span> : '—',
    },
    {
      label: 'MACD',
      value: t.macd_histogram != null ? <span className={t.macd_histogram >= 0 ? 'text-emerald-400' : 'text-red-400'}>{t.macd_histogram >= 0 ? L('多头动能', 'bullish') : L('空头动能', 'bearish')}</span> : '—',
    },
    ...([['SMA 20', t.sma20], ['SMA 50', t.sma50], ['SMA 200', t.sma200]] as const).map(([label, v]) => ({
      label,
      value: trend(v) == null ? '—' : <span className={trend(v) ? 'text-emerald-400' : 'text-red-400'}>{trend(v) ? L('价格在上方', 'price above') : L('价格在下方', 'price below')} · {formatPrice(v)}</span>,
    })),
    ...(reddit?.overall_sentiment
      ? [{
          label: 'Reddit',
          value: (
            <span className={reddit.overall_sentiment === 'bullish' ? 'text-emerald-400' : reddit.overall_sentiment === 'bearish' ? 'text-red-400' : 'text-gray-400'}>
              {reddit.overall_sentiment === 'bullish' ? L('看多', 'bullish') : reddit.overall_sentiment === 'bearish' ? L('看空', 'bearish') : L('中性', 'neutral')}
              {reddit.total_mentions ? ` · ${reddit.total_mentions} ${L('次提及', 'mentions')}` : ''}
            </span>
          ),
        }]
      : []),
  ];
  return (
    <section className="bg-white/3 border border-white/6 rounded-2xl p-4">
      <h3 className="text-xs font-semibold text-gray-300 flex items-center gap-1.5 mb-2"><Activity className="w-3.5 h-3.5 text-blue-400" /> {L('技术快照', 'Technical snapshot')}</h3>
      <dl className="space-y-1.5">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between text-xs gap-3">
            <dt className="text-gray-500 flex-shrink-0">{r.label}</dt>
            <dd className="font-mono text-right truncate">{r.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function StockDetail({ ticker, onRequestDetail, onBack }: Props) {
  const { L } = useL();
  const { getColor } = useFinanceColors();
  const detail: TickerDetail | undefined = useStore((s) => s.tickerDetails[ticker]);
  const summary = useStore((s) => s.summaries.find((x) => x.ticker === ticker));
  const isPinned = useStore((s) => !!s.pinned[ticker]);
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [refreshing, setRefreshing] = useState(false);
  const [slow, setSlow] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const lastRequest = useRef(0);
  const onWatchlist = !!summary;

  const request = useCallback(() => {
    lastRequest.current = Date.now();
    onRequestDetail(ticker);
  }, [ticker, onRequestDetail]);

  // Initial load (+ a "this is taking a while" state instead of an endless spinner).
  useEffect(() => {
    if (detail) return;
    request();
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(timer);
  }, [ticker, detail, request]);

  // Keep the open detail as fresh as the list: when the 60s refresh lands, pull the new detail.
  useEffect(() => {
    if (!detail?.updated_at || !summary?.updated_at) return;
    if (summary.updated_at > detail.updated_at + 1 && Date.now() - lastRequest.current > 10_000) request();
  }, [summary?.updated_at, detail?.updated_at, request]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const handleRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const fresh = await api<TickerDetail>(`/api/stocks/${encodeURIComponent(ticker)}/refresh`, { method: 'POST' });
      if (fresh?.stock) {
        useStore.getState().setTickerDetail(ticker, fresh);
        toast('success', L(`${ticker} 已刷新`, `${ticker} refreshed`));
      } else {
        toast('error', L(`${ticker} 刷新失败`, `Could not refresh ${ticker}`), fresh?.error);
      }
    } catch (e) {
      toast('error', L(`${ticker} 刷新失败`, `Could not refresh ${ticker}`), (e as Error).message);
    } finally {
      setRefreshing(false);
    }
  }, [ticker, refreshing, L]);

  // Global shortcuts dispatched by the app shell (R / S / 1–6).
  useEffect(() => {
    const onRefresh = () => handleRefresh();
    const onPin = () => togglePin(ticker);
    const onTab = (e: Event) => {
      const key = TAB_KEYS[(e as CustomEvent<number>).detail];
      if (key) setActiveTab(key);
    };
    window.addEventListener('stockpilot:refresh', onRefresh);
    window.addEventListener('stockpilot:pin', onPin);
    window.addEventListener('stockpilot:tab', onTab);
    return () => {
      window.removeEventListener('stockpilot:refresh', onRefresh);
      window.removeEventListener('stockpilot:pin', onPin);
      window.removeEventListener('stockpilot:tab', onTab);
    };
  }, [handleRefresh, ticker]);

  // ── Loading / error states ──
  if (!detail || !detail.stock) {
    const failed = !!detail && !detail.stock;
    return (
      <div className="h-full flex items-center justify-center flex-col gap-3 p-6 text-center">
        {failed ? (
          <>
            <ShieldAlert className="w-10 h-10 text-red-400/80" />
            <div className="text-sm text-white font-medium">{L(`无法加载 ${ticker}`, `Could not load ${ticker}`)}</div>
            <p className="text-xs text-gray-500 max-w-sm">
              {L('可能是代码不存在、已退市，或行情数据源暂时不可用。', 'The symbol may not exist or be delisted, or the market data source is temporarily unavailable.')}
              {detail?.error && <span className="block mt-1 font-mono text-[10px] text-gray-600 break-words">{detail.error}</span>}
            </p>
          </>
        ) : (
          <>
            <div className="w-10 h-10 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" role="status" />
            <div className="text-sm text-gray-400">{L(`正在加载 ${ticker} 的行情与 AI 分析…`, `Loading ${ticker} data and AI analysis…`)}</div>
            {slow && <p className="text-xs text-gray-500">{L('比平时慢 — 首次分析一只新股票可能需要十几秒。', 'Slower than usual — a first-time analysis can take a little while.')}</p>}
          </>
        )}
        {(failed || slow) && (
          <div className="flex gap-2 mt-1">
            <button onClick={request} className="px-3 py-1.5 rounded-lg text-xs bg-blue-500/20 text-blue-300 hover:bg-blue-500/30">{L('重试', 'Retry')}</button>
            <button onClick={onBack} className="px-3 py-1.5 rounded-lg text-xs bg-white/5 text-gray-300 hover:bg-white/10">{L('返回总览', 'Back to overview')}</button>
          </div>
        )}
      </div>
    );
  }

  const { stock, analysis, news, reddit, youtube } = detail;
  // The list is refreshed every minute — prefer its quote when it is newer than the cached detail.
  const live = summary && (summary.updated_at ?? 0) >= (detail.updated_at ?? 0) && summary.price != null ? summary : null;
  const price = live?.price ?? stock.price;
  const change = live?.change ?? stock.change;
  const changePct = live?.change_pct ?? stock.change_pct;
  const isUp = (changePct ?? 0) >= 0;
  const volRatio = stock.avg_volume ? stock.volume / stock.avg_volume : null;
  const earningsDays = detail.earnings?.days_until ?? summary?.earnings_days ?? null;

  const tabs: Array<{ key: TabKey; label: string; icon: typeof BarChart2; count?: number }> = [
    { key: 'overview', label: L('总览', 'Overview'), icon: LayoutGrid },
    { key: 'chart', label: L('K线图', 'Chart'), icon: BarChart2 },
    { key: 'technical', label: L('技术指标', 'Indicators'), icon: Activity },
    { key: 'ai', label: L('AI 分析', 'AI analysis'), icon: Brain },
    { key: 'news', label: L('新闻', 'News'), icon: Newspaper, count: news?.length || 0 },
    { key: 'youtube', label: L('视频', 'Videos'), icon: Youtube, count: youtube?.length || 0 },
  ];

  const stats: Array<{ label: string; value: React.ReactNode }> = [
    {
      label: L('成交量', 'Volume'),
      value: (
        <>
          {formatVolume(stock.volume)}
          {volRatio != null && <span className={`ml-1 text-[10px] ${volRatio >= 1.5 ? 'text-blue-400' : 'text-gray-500'}`}>{volRatio.toFixed(1)}×</span>}
        </>
      ),
    },
    { label: L('市值', 'Mkt cap'), value: formatMarketCap(stock.market_cap) },
    { label: L('市盈率', 'P/E'), value: stock.pe_ratio ? stock.pe_ratio.toFixed(1) : '—' },
    { label: L('预期市盈率', 'Fwd P/E'), value: stock.forward_pe ? stock.forward_pe.toFixed(1) : '—' },
    { label: 'Beta', value: stock.beta != null ? stock.beta.toFixed(2) : '—' },
  ];

  const iconBtn = 'p-2 rounded-lg text-gray-400 hover:text-white hover:bg-white/10 transition-colors disabled:opacity-50';

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex-shrink-0 px-4 pt-3 border-b border-white/5 bg-dark-100/60">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={onBack} className="md:hidden p-1.5 -ml-1.5 rounded-lg text-gray-400 hover:text-white" aria-label={L('返回', 'Back')}>
                <ArrowLeft className="w-4 h-4" />
              </button>
              <h1 className="text-xl md:text-2xl font-bold text-white leading-none">{stock.ticker}</h1>
              <span className="text-sm text-gray-400 truncate max-w-[40vw] md:max-w-xs">{stock.company_name}</span>
              {stock.sector && <span className="hidden sm:inline text-[10px] text-gray-400 bg-white/5 px-2 py-0.5 rounded-full border border-white/10">{stock.sector}</span>}
              {earningsDays != null && earningsDays >= 0 && earningsDays <= 14 && (
                <span className={`text-[10px] px-2 py-0.5 rounded-full border flex items-center gap-1 ${earningsDays <= 3 ? 'bg-red-500/10 text-red-300 border-red-500/20' : 'bg-yellow-500/10 text-yellow-300 border-yellow-500/20'}`}>
                  <AlertTriangle className="w-3 h-3" />
                  {earningsDays === 0 ? L('今日财报', 'Earnings today') : L(`${earningsDays} 天后财报`, `Earnings in ${earningsDays}d`)}
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-3 mt-1.5 flex-wrap">
              <span className="text-2xl md:text-3xl font-mono font-bold text-white">{formatPrice(price)}</span>
              <span className={`flex items-center gap-1 font-mono ${getColor(changePct)}`}>
                {isUp ? <TrendingUp className="w-4 h-4 self-center" /> : <TrendingDown className="w-4 h-4 self-center" />}
                <span className="text-base md:text-lg font-semibold">{formatPct(changePct)}</span>
                <span className="text-sm">({change != null && change >= 0 ? '+' : ''}{change != null ? change.toFixed(2) : '—'})</span>
              </span>
              <span className="text-[11px] text-gray-500" title={new Date((detail.updated_at ?? 0) * 1000).toLocaleString()}>
                {L('更新于 ', 'Updated ')}{timeAgo(Math.max(detail.updated_at ?? 0, live?.updated_at ?? 0), now, L)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-0.5 flex-shrink-0">
            {onWatchlist ? (
              <>
                <button onClick={() => togglePin(ticker)} aria-pressed={isPinned} className={`${iconBtn} ${isPinned ? '!text-yellow-400' : ''}`} aria-label={isPinned ? L('取消固定', 'Unpin') : L('固定', 'Pin')} title={isPinned ? L('已固定 — 点击取消 (S)', 'Pinned — click to unpin (S)') : L('固定，避免被扫描器替换 (S)', 'Pin so the scanner keeps it (S)')}>
                  <Star className="w-4 h-4" fill={isPinned ? 'currentColor' : 'none'} />
                </button>
                <PriceAlertButton ticker={ticker} price={price} />
                <button
                  onClick={async () => (await removeFromWatchlist(ticker)) && onBack()}
                  className={`${iconBtn} hover:!text-red-400 hidden sm:block`}
                  aria-label={L('从监控列表移除', 'Remove from watchlist')}
                  title={L('从监控列表移除', 'Remove from watchlist')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : (
              <button onClick={() => addToWatchlist(ticker)} className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 transition-colors">
                <Plus className="w-3.5 h-3.5" /> {L('加入监控', 'Add to watchlist')}
              </button>
            )}
            <button onClick={handleRefresh} disabled={refreshing} className={iconBtn} aria-label={L('刷新', 'Refresh')} title={L('重新拉取数据并分析 (R)', 'Re-fetch data and re-run analysis (R)')}>
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-400' : ''}`} />
            </button>
          </div>
        </div>

        {/* Key stats */}
        <div className="flex items-center gap-x-6 gap-y-2 mt-3 overflow-x-auto scrollbar-hide">
          {stats.map(({ label, value }) => (
            <div key={label} className="flex-shrink-0">
              <div className="text-[10px] text-gray-500">{label}</div>
              <div className="text-xs font-mono text-gray-200">{value}</div>
            </div>
          ))}
          <div className="flex-shrink-0 ml-auto">
            <RangeBar low={stock.week52_low} high={stock.week52_high} price={price} />
          </div>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mt-3 -mb-px overflow-x-auto scrollbar-hide" role="tablist">
          {tabs.map(({ key, label, icon: Icon, count }, i) => (
            <button
              key={key}
              role="tab"
              aria-selected={activeTab === key}
              onClick={() => setActiveTab(key)}
              title={`${label} (${i + 1})`}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap border-b-2 transition-colors ${
                activeTab === key ? 'text-blue-300 border-blue-400' : 'text-gray-500 border-transparent hover:text-gray-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
              {count ? <span className="text-[10px] font-mono text-gray-600">{count}</span> : null}
            </button>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 custom-scrollbar" role="tabpanel">
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
            <div className="xl:col-span-2 space-y-4 min-w-0">
              <section className="bg-white/3 border border-white/6 rounded-2xl p-3 h-[340px] md:h-[420px]">
                <PriceChart ticker={stock.ticker} ohlcv={stock.ohlcv} trading={analysis?.trading} />
              </section>
              <section className="bg-white/3 border border-white/6 rounded-2xl p-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-gray-300 flex items-center gap-1.5"><Newspaper className="w-3.5 h-3.5 text-blue-400" /> {L('最新新闻', 'Latest news')}</h3>
                  {(news?.length || 0) > 4 && (
                    <button onClick={() => setActiveTab('news')} className="text-[11px] text-blue-400 hover:text-blue-300">{L(`全部 ${news.length} 条 →`, `All ${news.length} →`)}</button>
                  )}
                </div>
                <NewsPanel news={news || []} limit={4} />
              </section>
            </div>
            <div className="space-y-4 min-w-0">
              {analysis && <VerdictCard analysis={analysis} price={price} onMore={() => setActiveTab('ai')} />}
              <Snapshot stock={stock} reddit={reddit} />
              <FundamentalsCard ticker={ticker} />
            </div>
          </div>
        )}

        {activeTab === 'chart' && (
          <div className="h-full min-h-[420px]">
            <PriceChart ticker={stock.ticker} ohlcv={stock.ohlcv} trading={analysis?.trading} />
          </div>
        )}
        {activeTab === 'technical' && (
          <div className="space-y-3">
            <TechnicalPanel technicals={stock.technicals} price={price} />
            <AdvancedIndicators ticker={ticker} />
          </div>
        )}
        {activeTab === 'ai' && analysis && <AIAnalysisCard analysis={analysis} currentPrice={price} />}
        {activeTab === 'news' && <NewsPanel news={news || []} />}
        {activeTab === 'youtube' && <YouTubePanel videos={youtube || []} />}
      </div>

      {analysis && <TradingPanel ticker={ticker} price={price} analysis={analysis} />}
    </div>
  );
}
