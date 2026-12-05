import { useEffect, useState } from 'react';
import { Gauge } from 'lucide-react';
import { api } from '../utils/api';
import { useL } from '../hooks/useL';
import { formatPrice, formatVolume } from '../utils/formatters';

interface IndicatorResponse {
  error?: string;
  indicators?: {
    bollinger_bands?: { percent_b?: number | null };
    ema12?: number | null;
    ema26?: number | null;
    atr14?: number | null;
    stochastic_rsi14?: number | null;
    adx14?: number | null;
    obv?: number | null;
    current_price?: number | null;
  };
  signal?: {
    signal: string;
    score: number;
    details: Array<{ indicator: string; value: number; signal: string; weight: number }>;
  };
}

const VERDICT: Record<string, { zh: string; en: string; cls: string }> = {
  strong_buy: { zh: '强烈看多', en: 'Strong buy', cls: 'text-emerald-400' },
  buy: { zh: '偏多', en: 'Buy', cls: 'text-emerald-400' },
  neutral: { zh: '中性', en: 'Neutral', cls: 'text-yellow-400' },
  sell: { zh: '偏空', en: 'Sell', cls: 'text-red-400' },
  strong_sell: { zh: '强烈看空', en: 'Strong sell', cls: 'text-red-400' },
};

const NAMES: Record<string, string> = {
  rsi14: 'RSI', macd: 'MACD', bollinger_bands: 'Bollinger %B', sma200: 'SMA 200', adx14: 'ADX', stochastic_rsi14: 'Stoch RSI',
};

const SIGNAL_ZH: Record<string, string> = {
  oversold: '超卖', slightly_oversold: '略超卖', overbought: '超买', slightly_overbought: '略超买', neutral: '中性',
  bullish: '看多', bearish: '看空', near_lower: '接近下轨', near_upper: '接近上轨', below_lower: '跌破下轨', above_upper: '突破上轨',
  weak_trend: '趋势弱', strong_trend: '趋势强', strong_bullish_trend: '强势上行', strong_bearish_trend: '强势下行', mid_range: '区间中部',
};

/**
 * Composite technical score + the secondary indicators (ADX, ATR, Stoch RSI, EMA, OBV, %B).
 * The backend has computed these all along at /api/indicators/{ticker}; nothing displayed them.
 */
export function AdvancedIndicators({ ticker }: { ticker: string }) {
  const { L, isZh } = useL();
  const [data, setData] = useState<IndicatorResponse | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailed(false);
    api<IndicatorResponse>(`/api/indicators/${encodeURIComponent(ticker)}`)
      .then((d) => alive && (d?.indicators ? setData(d) : setFailed(true)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [ticker]);

  if (failed) return null; // The core indicator cards above still stand on their own.
  if (!data) return <div className="skeleton h-40 !rounded-xl" />;

  const ind = data.indicators!;
  const sig = data.signal;
  const price = ind.current_price ?? null;
  const verdict = sig ? VERDICT[sig.signal] || VERDICT.neutral : null;
  const fmt = (v: number | null | undefined, d = 2) => (v == null ? '—' : v.toFixed(d));

  const tiles: Array<{ label: string; value: string; hint: string; tone?: string }> = [
    {
      label: 'ADX (14)',
      value: fmt(ind.adx14, 1),
      hint: ind.adx14 == null ? '' : ind.adx14 >= 25 ? L('趋势明确（≥25）', 'Trending (≥25)') : L('震荡 / 趋势弱（<25）', 'Range-bound (<25)'),
      tone: ind.adx14 != null && ind.adx14 >= 25 ? 'text-blue-400' : undefined,
    },
    {
      label: 'ATR (14)',
      value: ind.atr14 != null ? formatPrice(ind.atr14) : '—',
      hint: ind.atr14 != null && price ? L(`日均波幅约 ${((ind.atr14 / price) * 100).toFixed(1)}%`, `≈ ${((ind.atr14 / price) * 100).toFixed(1)}% of price per day`) : '',
    },
    {
      // Backend scale is 0–100.
      label: 'Stoch RSI',
      value: fmt(ind.stochastic_rsi14, 1),
      hint: ind.stochastic_rsi14 == null ? '' : ind.stochastic_rsi14 <= 20 ? L('超卖区（≤20）', 'Oversold (≤20)') : ind.stochastic_rsi14 >= 80 ? L('超买区（≥80）', 'Overbought (≥80)') : L('中性区间', 'Mid range'),
      tone: ind.stochastic_rsi14 == null ? undefined : ind.stochastic_rsi14 <= 20 ? 'text-emerald-400' : ind.stochastic_rsi14 >= 80 ? 'text-red-400' : undefined,
    },
    {
      label: L('布林 %B', 'Bollinger %B'),
      value: fmt(ind.bollinger_bands?.percent_b),
      hint: L('0 = 下轨，1 = 上轨', '0 = lower band, 1 = upper band'),
    },
    {
      label: 'EMA 12 / 26',
      value: `${fmt(ind.ema12)} / ${fmt(ind.ema26)}`,
      hint: ind.ema12 != null && ind.ema26 != null ? (ind.ema12 > ind.ema26 ? L('短期均线在上（偏多）', 'Fast above slow (bullish)') : L('短期均线在下（偏空）', 'Fast below slow (bearish)')) : '',
      tone: ind.ema12 != null && ind.ema26 != null ? (ind.ema12 > ind.ema26 ? 'text-emerald-400' : 'text-red-400') : undefined,
    },
    {
      label: 'OBV',
      value: ind.obv != null ? `${ind.obv < 0 ? '−' : ''}${formatVolume(Math.abs(ind.obv))}` : '—',
      hint: L('能量潮：累计资金流向', 'On-balance volume: cumulative flow'),
    },
  ];

  return (
    <div className="space-y-3">
      {sig && verdict && (
        <div className="bg-white/3 rounded-xl p-4 border border-white/5">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <div className="text-xs text-gray-500 flex items-center gap-1.5"><Gauge className="w-3.5 h-3.5 text-blue-400" /> {L('技术面综合评分', 'Composite technical score')}</div>
              <div className="flex items-baseline gap-2 mt-1">
                <span className={`text-2xl font-mono font-bold ${verdict.cls}`}>{Math.round(sig.score)}</span>
                <span className="text-xs text-gray-500">/ 100</span>
                <span className={`text-sm font-semibold ${verdict.cls}`}>{L(verdict.zh, verdict.en)}</span>
              </div>
            </div>
            <div className="flex-1 min-w-[200px] max-w-md">
              <div className="relative h-2 rounded-full bg-gradient-to-r from-red-500/60 via-yellow-500/60 to-emerald-500/60">
                <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-white border-2 border-[#141517] shadow" style={{ left: `${Math.max(0, Math.min(100, sig.score))}%` }} />
              </div>
              <div className="flex justify-between text-[10px] text-gray-600 mt-1"><span>{L('看空', 'Bearish')}</span><span>{L('中性', 'Neutral')}</span><span>{L('看多', 'Bullish')}</span></div>
            </div>
          </div>
          {sig.details.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-3">
              {sig.details.map((d) => (
                <span
                  key={d.indicator}
                  className={`text-[11px] px-2 py-1 rounded-lg border ${d.weight > 0 ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300' : d.weight < 0 ? 'bg-red-500/10 border-red-500/20 text-red-300' : 'bg-white/5 border-white/10 text-gray-400'}`}
                >
                  <span className="text-gray-400">{NAMES[d.indicator] || d.indicator}</span>{' '}
                  {isZh ? SIGNAL_ZH[d.signal] || d.signal.replace(/_/g, ' ') : d.signal.replace(/_/g, ' ')}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {tiles.map((t) => (
          <div key={t.label} className="bg-white/3 rounded-xl p-3 border border-white/5">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className={`text-base font-mono font-bold mt-0.5 ${t.tone || 'text-gray-100'}`}>{t.value}</div>
            <div className="text-[10px] text-gray-500 mt-0.5 min-h-[14px]">{t.hint}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
