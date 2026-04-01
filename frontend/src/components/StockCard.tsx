import { motion } from 'framer-motion';
import { forwardRef, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { StockSummary } from '../types';
import { SIGNAL_CONFIG } from '../types';
import { formatPrice, formatPct } from '../utils/formatters';

interface Props {
  stock: StockSummary & { ai_powered?: boolean; ai_provider?: string | null; above_sma200?: boolean; golden_cross?: boolean; earnings_days?: number | null };
  isSelected: boolean;
  onClick: () => void;
}

export const StockCard = forwardRef<HTMLDivElement, Props>(function StockCard({ stock, isSelected, onClick }, ref) {
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');
  const isUp = (stock.change_pct ?? 0) >= 0;
  const cfg = SIGNAL_CONFIG[stock.signal] || SIGNAL_CONFIG.unknown;
  const prevPrice = useRef(stock.price);
  const flashClass = useRef('');

  useEffect(() => {
    if (stock.price && prevPrice.current !== stock.price) {
      flashClass.current = (stock.price > (prevPrice.current ?? 0)) ? 'animate-pulse-green' : 'animate-pulse-red';
      prevPrice.current = stock.price;
      setTimeout(() => { flashClass.current = ''; }, 1000);
    }
  }, [stock.price]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      whileHover={{ scale: 1.01 }}
      onClick={onClick}
      className={`
        cursor-pointer rounded-xl p-3 border transition-all duration-150
        ${flashClass.current}
        ${isSelected
          ? `${cfg.bg} ${cfg.border} border shadow-lg shadow-black/20`
          : 'bg-white/3 border-white/5 hover:bg-white/6 hover:border-white/10'
        }
      `}
    >
      <div className="flex items-start justify-between mb-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-white text-sm">{stock.ticker}</span>
            <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${cfg.bg} ${cfg.color} border ${cfg.border}`}>
              {cfg.icon} {cfg.label}
            </span>
          </div>
          <div className="text-xs text-gray-500 mt-0.5 truncate max-w-[140px]">{stock.company_name}</div>
        </div>
        <div className="text-right">
          <div className="font-mono text-sm font-semibold text-white">
            {formatPrice(stock.price)}
          </div>
          <div className={`text-xs font-mono ${isUp ? 'text-emerald-400' : 'text-red-400'}`}>
            {formatPct(stock.change_pct)}
          </div>
          {/* AI provider badge */}
          {stock.ai_powered === true ? (
            <span className="inline-block text-[9px] px-1.5 py-0.5 rounded-full bg-green-900/60 text-green-300 mt-0.5">
              🤖 {stock.ai_provider ? stock.ai_provider.charAt(0).toUpperCase() + stock.ai_provider.slice(1) : 'AI'}
            </span>
          ) : stock.ai_powered === false ? (
            <span className="inline-block text-[9px] px-1.5 py-0.5 rounded-full bg-yellow-900/60 text-yellow-300 mt-0.5">
              📊 {isZh ? '技术' : 'Tech'}
            </span>
          ) : null}
        </div>
      </div>

      {/* Confidence bar */}
      <div className="space-y-1">
        <div className="flex justify-between items-center">
          <span className="text-[10px] text-gray-500">{isZh ? 'AI置信度' : 'AI Confidence'}</span>
          <span className={`text-[10px] font-mono font-semibold ${cfg.color}`}>{stock.confidence}%</span>
        </div>
        <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${stock.confidence}%` }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
            className={`h-full rounded-full ${
              stock.signal === 'bottom_fishing' ? 'bg-emerald-400' :
              stock.signal === 'steady_uptrend' ? 'bg-blue-400' :
              stock.signal === 'near_entry' ? 'bg-yellow-400' :
              stock.signal === 'danger_zone' ? 'bg-red-400' :
              'bg-gray-400'
            }`}
          />
        </div>
        {stock.one_line_summary && (
          <p className="text-[10px] text-gray-500 line-clamp-1 mt-1">{stock.one_line_summary}</p>
        )}
        {/* 均线状态标签 */}
        {stock.above_sma200 !== undefined && (
          <div className="flex items-center gap-1 mt-1.5 flex-wrap">
            {stock.above_sma200 ? (
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-green-900/50 text-green-300 border border-green-700/40">
                📈 {isZh ? '趋势向上' : 'Uptrend'}
              </span>
            ) : (
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-red-900/50 text-red-300 border border-red-700/40">
                📉 {isZh ? '趋势向下，AI谨慎' : 'Downtrend'}
              </span>
            )}
            {stock.golden_cross && (
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-yellow-900/50 text-yellow-300 border border-yellow-700/40">
                ⭐ {isZh ? '金叉' : 'Golden Cross'}
              </span>
            )}
            {stock.earnings_days != null && stock.earnings_days <= 7 && (
              <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
                stock.earnings_days <= 3
                  ? 'bg-red-900/50 text-red-300 border border-red-700/40'
                  : 'bg-yellow-900/50 text-yellow-300 border border-yellow-700/40'
              }`}>
                {isZh ? `📅 财报${stock.earnings_days}天后` : `📅 Earnings in ${stock.earnings_days}d`}
              </span>
            )}
          </div>
        )}
        {/* Earnings warning when sma200 data is not available */}
        {stock.above_sma200 === undefined && stock.earnings_days != null && stock.earnings_days <= 7 && (
          <div className="flex items-center gap-1 mt-1.5 flex-wrap">
            <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${
              stock.earnings_days <= 3
                ? 'bg-red-900/50 text-red-300 border border-red-700/40'
                : 'bg-yellow-900/50 text-yellow-300 border border-yellow-700/40'
            }`}>
              {isZh ? `📅 财报${stock.earnings_days}天后` : `📅 Earnings in ${stock.earnings_days}d`}
            </span>
          </div>
        )}
      </div>
    </motion.div>
  );
});
