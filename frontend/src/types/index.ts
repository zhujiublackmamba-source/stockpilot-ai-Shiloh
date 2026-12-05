export type Signal = 'bottom_fishing' | 'steady_uptrend' | 'near_entry' | 'danger_zone' | 'unknown';

export const SIGNAL_CONFIG: Record<Signal, { label: string; labelEn: string; color: string; bg: string; border: string; icon: string; bar: string; hex: string }> = {
  bottom_fishing: {
    label: '抄底机会',
    labelEn: 'Bottom Fishing',
    bar: 'bg-emerald-400',
    hex: '#34d399',
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/30',
    icon: '🟢',
  },
  steady_uptrend: {
    label: '稳定上涨',
    labelEn: 'Steady Uptrend',
    bar: 'bg-blue-400',
    hex: '#60a5fa',
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/30',
    icon: '📈',
  },
  near_entry: {
    label: '近期入场',
    labelEn: 'Near Entry',
    bar: 'bg-yellow-400',
    hex: '#facc15',
    color: 'text-yellow-400',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/30',
    icon: '⚡',
  },
  danger_zone: {
    label: '危险区域',
    labelEn: 'Danger Zone',
    bar: 'bg-red-400',
    hex: '#f87171',
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    border: 'border-red-500/30',
    icon: '🔴',
  },
  unknown: {
    label: '分析中',
    labelEn: 'Analyzing',
    bar: 'bg-gray-500',
    hex: '#6b7280',
    color: 'text-gray-400',
    bg: 'bg-gray-500/10',
    border: 'border-gray-500/30',
    icon: '⏳',
  },
};

export interface Technicals {
  rsi: number | null;
  macd: number | null;
  macd_signal: number | null;
  macd_histogram: number | null;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  bb_upper: number | null;
  bb_middle: number | null;
  bb_lower: number | null;
}

export interface OHLCVBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface StockData {
  ticker: string;
  company_name: string;
  price: number;
  change: number;
  change_pct: number;
  volume: number;
  avg_volume: number;
  market_cap: number | null;
  pe_ratio: number | null;
  forward_pe: number | null;
  eps: number | null;
  beta: number | null;
  week52_high: number | null;
  week52_low: number | null;
  sector: string;
  industry: string;
  ohlcv: OHLCVBar[];
  technicals: Technicals;
}

export interface AIAnalysis {
  ai_powered?: boolean;
  ai_provider?: string | null;
  signal: Signal;
  signal_label: string;
  confidence: number;
  one_line_summary: string;
  analysis: {
    technical: string;
    fundamental: string;
    sentiment: string;
    overall: string;
  };
  trading: {
    buy_zone_low: number | null;
    buy_zone_high: number | null;
    stop_loss: number | null;
    target_price_1: number | null;
    target_price_2: number | null;
    time_horizon: string;
  };
  risk_factors: string[];
  catalysts: string[];
}

export interface NewsItem {
  title: string;
  source: string;
  url: string;
  published_at: string;
  description: string;
  sentiment: 'positive' | 'negative' | 'neutral';
}

export interface YouTubeVideo {
  video_id: string;
  title: string;
  channel: string;
  description: string;
  published_at: string;
  thumbnail: string;
  url: string;
}

export interface RedditData {
  ticker: string;
  posts: Array<{
    title: string;
    subreddit: string;
    score: number;
    num_comments: number;
    url: string;
    sentiment: string;
  }>;
  overall_sentiment: string;
  sentiment_score: number;
  total_mentions: number;
}

export interface StockSummary {
  ticker: string;
  company_name: string;
  price: number | null;
  change: number | null;
  change_pct: number | null;
  signal: Signal;
  signal_label: string;
  confidence: number;
  one_line_summary: string;
  updated_at: number | null;
  ai_powered?: boolean;
  ai_provider?: string | null;
  above_sma200?: boolean;
  golden_cross?: boolean;
  earnings_days?: number | null;
  sector?: string;
  market_cap?: number | null;
  rsi?: number | null;
  volume_ratio?: number | null;
  week52_position?: number | null;
  spark?: number[];
}

export interface TickerDetail {
  /** Present when the backend could not load the symbol (unknown ticker, data source down). */
  error?: string;
  earnings?: { date?: string; days_until?: number; warning?: boolean } | null;
  ticker: string;
  stock: StockData;
  news: NewsItem[];
  reddit: RedditData;
  youtube: YouTubeVideo[];
  analysis: AIAnalysis;
  updated_at: number;
}

export interface AccountInfo {
  connected: boolean;
  equity?: number;
  today_pnl?: number;
  today_pnl_pct?: number;
  buying_power?: number;
  holdings?: Array<{
    ticker: string;
    quantity: number;
    avg_price: number;
    current_price: number;
    market_value: number;
    gain_loss: number;
    gain_loss_pct: number;
  }>;
  error?: string;
}

export interface TradingParams {
  confidence_threshold: string;
  max_position_size: string;
  stop_loss_pct: string;
  risk_level: string;
  auto_trade_enabled: string;
}

export const SIGNAL_ORDER: Signal[] = ['bottom_fishing', 'steady_uptrend', 'near_entry', 'danger_zone', 'unknown'];
