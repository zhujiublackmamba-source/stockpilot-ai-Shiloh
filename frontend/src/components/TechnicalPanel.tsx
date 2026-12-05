import type { Technicals } from '../types';
import { getRsiColor, getMacdColor, formatPrice } from '../utils/formatters';
import { clamp } from '../utils/formatters';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';

interface Props {
  technicals: Technicals;
  price: number;
}

function GaugeMeter({ value, min, max, label, color }: { value: number; min: number; max: number; label: string; color: string }) {
  const pct = clamp(((value - min) / (max - min)) * 100, 0, 100);
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[10px]">
        <span className="text-gray-500">{label}</span>
        <span className={color}>{value.toFixed(1)}</span>
      </div>
      <div className="h-1.5 bg-white/10 rounded-full overflow-hidden relative">
        {/* Zones */}
        <div className="absolute inset-0 flex">
          <div className="flex-1 bg-emerald-500/20" />
          <div className="flex-1 bg-yellow-500/20" />
          <div className="flex-1 bg-red-500/20" />
        </div>
        <motion.div
          initial={{ width: 0 }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.8 }}
          className={`h-full rounded-full relative z-10 ${color.includes('emerald') ? 'bg-emerald-400' : color.includes('red') ? 'bg-red-400' : 'bg-yellow-400'}`}
        />
      </div>
    </div>
  );
}

export function TechnicalPanel({ technicals, price }: Props) {
  const { rsi, macd, macd_signal, macd_histogram, sma20, sma50, sma200, bb_upper, bb_middle, bb_lower } = technicals;
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');

  const rsiColor = getRsiColor(rsi);
  const macdColor = getMacdColor(macd_histogram);

  const rsiLabel = rsi == null ? '—' : rsi < 30 ? (isZh ? '超卖' : 'Oversold') : rsi > 70 ? (isZh ? '超买' : 'Overbought') : (isZh ? '中性' : 'Neutral');

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      {/* RSI */}
      <div className="bg-white/3 rounded-xl p-3 border border-white/5">
        <div className="text-xs text-gray-500 mb-1">RSI (14)</div>
        <div className={`text-xl font-mono font-bold ${rsiColor}`}>{rsi?.toFixed(1) ?? '—'}</div>
        <div className={`text-[10px] mt-1 ${rsiColor}`}>{rsiLabel}</div>
        {rsi != null && (
          <div className="mt-2">
            <GaugeMeter value={rsi} min={0} max={100} label="" color={rsiColor} />
          </div>
        )}
      </div>

      {/* MACD */}
      <div className="bg-white/3 rounded-xl p-3 border border-white/5">
        <div className="text-xs text-gray-500 mb-1">MACD</div>
        <div className={`text-xl font-mono font-bold ${macdColor}`}>
          {macd_histogram != null ? (macd_histogram >= 0 ? '+' : '') + macd_histogram.toFixed(3) : '—'}
        </div>
        <div className="text-[10px] text-gray-500 mt-1 font-mono">
          <span className="text-blue-400">{macd?.toFixed(3) ?? '—'}</span>
          {' / '}
          <span className="text-orange-400">{macd_signal?.toFixed(3) ?? '—'}</span>
        </div>
        <div className={`text-[10px] mt-1 ${macdColor}`}>
          {macd_histogram == null ? '' : macd_histogram > 0 ? (isZh ? '多头动能' : 'Bullish') : (isZh ? '空头动能' : 'Bearish')}
        </div>
      </div>

      {/* Bollinger Bands */}
      <div className="bg-white/3 rounded-xl p-3 border border-white/5">
        <div className="text-xs text-gray-500 mb-1">{isZh ? '布林带' : 'Bollinger Bands'}</div>
        <div className="space-y-1 text-[11px] font-mono">
          <div className="flex justify-between">
            <span className="text-gray-500">{isZh ? '上轨' : 'Upper'}</span>
            <span className="text-purple-400">{formatPrice(bb_upper)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">{isZh ? '中轨' : 'Middle'}</span>
            <span className="text-gray-300">{formatPrice(bb_middle)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">{isZh ? '下轨' : 'Lower'}</span>
            <span className="text-purple-400">{formatPrice(bb_lower)}</span>
          </div>
        </div>
        {bb_upper != null && bb_lower != null && (
          <div className={`text-[10px] mt-1.5 ${
            price > bb_upper ? 'text-red-400' : price < (bb_lower || 0) ? 'text-emerald-400' : 'text-gray-400'
          }`}>
            {price > (bb_upper || Infinity) ? (isZh ? '触及上轨 ⚠️' : 'Hit Upper ⚠️') : price < (bb_lower || 0) ? (isZh ? '触及下轨 📉' : 'Hit Lower 📉') : (isZh ? '带内运行' : 'In Band')}
          </div>
        )}
      </div>

      {/* Moving Averages */}
      <div className="sm:col-span-3 bg-white/3 rounded-xl p-3 border border-white/5">
        <div className="text-xs text-gray-500 mb-2">{isZh ? '均线 vs 当前价' : 'SMA vs Price'}</div>
        <div className="flex gap-x-6 gap-y-2 flex-wrap">
          {[
            { label: 'SMA20', value: sma20, period: 20 },
            { label: 'SMA50', value: sma50, period: 50 },
            { label: 'SMA200', value: sma200, period: 200 },
          ].map(({ label, value }) => {
            const isAbove = value != null && price > value;
            const diff = value != null ? ((price - value) / value * 100) : null;
            return (
              <div key={label} className="flex items-center gap-2">
                <span className="text-xs text-gray-500">{label}</span>
                <span className="font-mono text-xs text-gray-300">{formatPrice(value)}</span>
                {diff != null && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded ${isAbove ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
                    {isAbove ? '↑' : '↓'} {Math.abs(diff).toFixed(1)}%
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
