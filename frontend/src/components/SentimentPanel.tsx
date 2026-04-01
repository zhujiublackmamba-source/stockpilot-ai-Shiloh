import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { AlertTriangle, RefreshCw, MessageCircle, Settings2 } from 'lucide-react';

// ── Types ────────────────────────────────────────────────────────────
interface FearGreed {
  value: number;
  description: string;
}

interface RedditTrending {
  ticker: string;
  count: number;
  sentiment_hint: 'bullish' | 'bearish' | 'neutral';
}

interface SentimentData {
  fear_greed: FearGreed;
  reddit_trending: RedditTrending[];
  overall_sentiment: string;
}

// ── Constants ────────────────────────────────────────────────────────
const REFRESH_INTERVAL = 5 * 60 * 1000;

function getGaugeColor(value: number): string {
  if (value <= 25) return '#ef4444';      // red
  if (value <= 45) return '#f97316';      // orange
  if (value <= 55) return '#eab308';      // yellow
  if (value <= 75) return '#84cc16';      // light green
  return '#22c55e';                       // green
}

function getGaugeLabel(value: number, t: (key: string) => string): string {
  if (value <= 25) return t('sentiment.extremeFear');
  if (value <= 45) return t('sentiment.fear');
  if (value <= 55) return t('sentiment.neutral');
  if (value <= 75) return t('sentiment.greed');
  return t('sentiment.extremeGreed');
}

const SENTIMENT_BADGE: Record<string, { color: string; bg: string; label: string }> = {
  bullish: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', label: 'Bullish' },
  bearish: { color: 'text-red-400', bg: 'bg-red-500/10', label: 'Bearish' },
  neutral: { color: 'text-gray-400', bg: 'bg-gray-500/10', label: 'Neutral' },
};

// ── Fear & Greed Gauge (SVG semicircle) ──────────────────────────────
function FearGreedGauge({ value, t }: { value: number; t: (key: string) => string }) {
  const color = getGaugeColor(value);
  const label = getGaugeLabel(value, t);
  const clampedValue = Math.max(0, Math.min(100, value));

  // Semicircle gauge: left (0) to right (100)
  // Center at (100, 95), radius 80
  // Arc goes from PI (left) to 0 (right), value fills from left
  const cx = 100;
  const cy = 95;
  const r = 80;

  // Convert value 0-100 to angle: 0 = PI (left), 100 = 0 (right)
  const valueAngle = Math.PI - (clampedValue / 100) * Math.PI;

  // Full background arc: from PI to 0
  const bgPath = `M ${cx - r} ${cy} A ${r} ${r} 0 1 1 ${cx + r} ${cy}`;

  // Value arc: from PI to valueAngle
  const vx = cx + r * Math.cos(valueAngle);
  const vy = cy - r * Math.sin(valueAngle);
  const largeArc = clampedValue > 50 ? 1 : 0;
  const valuePath = clampedValue > 0
    ? `M ${cx - r} ${cy} A ${r} ${r} 0 ${largeArc} 1 ${vx.toFixed(2)} ${vy.toFixed(2)}`
    : '';

  return (
    <div className="flex flex-col items-center">
      <svg width="200" height="120" viewBox="0 0 200 120" className="overflow-visible">
        <defs>
          <linearGradient id="gaugeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#ef4444" />
            <stop offset="25%" stopColor="#f97316" />
            <stop offset="50%" stopColor="#eab308" />
            <stop offset="75%" stopColor="#84cc16" />
            <stop offset="100%" stopColor="#22c55e" />
          </linearGradient>
        </defs>
        {/* Background track */}
        <path d={bgPath} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="14" strokeLinecap="round" />
        {/* Gradient hint (dimmed full arc) */}
        <path d={bgPath} fill="none" stroke="url(#gaugeGrad)" strokeWidth="14" strokeLinecap="round" opacity="0.15" />
        {/* Value arc */}
        {valuePath && (
          <path d={valuePath} fill="none" stroke={color} strokeWidth="14" strokeLinecap="round" />
        )}
        {/* Needle dot at value position */}
        <circle cx={vx} cy={vy} r="4" fill={color} stroke="#0f1011" strokeWidth="2" />
        {/* Score text */}
        <text x={cx} y={cy - 12} textAnchor="middle" className="fill-white text-3xl font-mono font-bold">
          {Math.round(value)}
        </text>
        {/* Label */}
        <text x={cx} y={cy + 8} textAnchor="middle" className="text-xs" fill={color}>
          {label}
        </text>
      </svg>
    </div>
  );
}

// ── Skeleton ─────────────────────────────────────────────────────────
function Skeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="flex justify-center">
        <div className="w-[200px] h-[120px] bg-white/5 rounded-xl" />
      </div>
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-8 bg-white/5 rounded-lg" />
        ))}
      </div>
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────
export function SentimentPanel() {
  const { t, i18n } = useTranslation('analysis');
  const isZh = i18n.language?.startsWith('zh');
  const [data, setData] = useState<SentimentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setError(false);
      const res = await fetch('/api/sentiment');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: SentimentData = await res.json();
      setData(json);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    const timer = setInterval(fetchData, REFRESH_INTERVAL);
    return () => clearInterval(timer);
  }, [fetchData]);

  // ── Loading ──
  if (loading) return <Skeleton />;

  // ── Error ──
  if (error || !data) {
    return (
      <div className="text-center py-8">
        <AlertTriangle className="w-8 h-8 text-gray-600 mx-auto mb-2" />
        <p className="text-sm text-gray-500">{t('sentiment.title')}</p>
        <button
          onClick={fetchData}
          className="mt-3 text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 mx-auto"
        >
          <RefreshCw className="w-3 h-3" />
          Retry
        </button>
      </div>
    );
  }

  const maxCount = data.reddit_trending.length > 0
    ? Math.max(...data.reddit_trending.map((r) => r.count))
    : 1;

  return (
    <div className="space-y-4">
      {/* Fear & Greed Gauge */}
      <div className="bg-white/3 rounded-xl p-4 border border-white/5">
        <div className="text-xs text-gray-500 mb-2 text-center font-medium">
          {t('sentiment.fearGreed')}
        </div>
        <FearGreedGauge value={data.fear_greed.value} t={t} />
      </div>

      {/* Reddit Trending */}
      <div className="bg-white/3 rounded-xl p-4 border border-white/5">
        <div className="flex items-center gap-1.5 text-xs text-gray-500 font-medium mb-3">
          <MessageCircle className="w-3.5 h-3.5" />
          {t('sentiment.redditTrending')}
        </div>

        {data.reddit_trending.length === 0 ? (
          <div className="text-center py-4">
            <div className="w-10 h-10 rounded-full bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center mx-auto mb-2">
              <Settings2 className="w-5 h-5 text-yellow-400" />
            </div>
            <p className="text-xs text-gray-500">{isZh ? 'Reddit API未配置' : 'Reddit API not configured'}</p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {data.reddit_trending.slice(0, 10).map((item, i) => {
              const badge = SENTIMENT_BADGE[item.sentiment_hint] || SENTIMENT_BADGE.neutral;
              const barWidth = (item.count / maxCount) * 100;

              return (
                <motion.div
                  key={item.ticker}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3, delay: i * 0.04 }}
                  className="flex items-center gap-2 group"
                >
                  {/* Ticker */}
                  <span className="text-xs font-mono font-semibold text-gray-200 w-14 flex-shrink-0">
                    {item.ticker}
                  </span>

                  {/* Bar */}
                  <div className="flex-1 h-5 bg-white/5 rounded overflow-hidden relative">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${barWidth}%` }}
                      transition={{ duration: 0.6, delay: i * 0.04 }}
                      className={`h-full rounded ${
                        item.sentiment_hint === 'bullish'
                          ? 'bg-emerald-500/30'
                          : item.sentiment_hint === 'bearish'
                          ? 'bg-red-500/30'
                          : 'bg-gray-500/30'
                      }`}
                    />
                    <span className="absolute inset-y-0 left-2 flex items-center text-[10px] text-gray-400 font-mono">
                      {item.count} {t('sentiment.mentions')}
                    </span>
                  </div>

                  {/* Badge */}
                  <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded flex-shrink-0 ${badge.bg} ${badge.color}`}>
                    {item.sentiment_hint === 'bullish' ? t('sentiment.bullish') : item.sentiment_hint === 'bearish' ? t('sentiment.bearish') : t('sentiment.neutral')}
                  </span>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
