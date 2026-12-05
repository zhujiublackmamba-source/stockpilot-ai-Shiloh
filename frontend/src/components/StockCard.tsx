import { forwardRef, memo, useEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import type { StockSummary } from '../types';
import { SIGNAL_CONFIG } from '../types';
import { formatPrice, formatPct } from '../utils/formatters';
import { useFinanceColors } from '../utils/priceColor';
import { useL } from '../hooks/useL';
import { Sparkline } from './Sparkline';
import type { Density } from '../store/store';

interface Props {
  stock: StockSummary;
  isSelected: boolean;
  isPinned: boolean;
  density: Density;
  onClick: () => void;
  onTogglePin: () => void;
}

/** Brief background flash when the price ticks (the old ref-based version never re-rendered). */
function usePriceFlash(price: number | null) {
  const prev = useRef(price);
  const [flash, setFlash] = useState<'up' | 'down' | null>(null);
  useEffect(() => {
    if (price == null || prev.current == null || prev.current === price) {
      prev.current = price;
      return;
    }
    setFlash(price > prev.current ? 'up' : 'down');
    prev.current = price;
    const timer = setTimeout(() => setFlash(null), 900);
    return () => clearTimeout(timer);
  }, [price]);
  return flash;
}

export const StockCard = memo(
  forwardRef<HTMLDivElement, Props>(function StockCard({ stock, isSelected, isPinned, density, onClick, onTogglePin }, ref) {
    const { L } = useL();
    const { getColor, getHex, up, down } = useFinanceColors();
    const cfg = SIGNAL_CONFIG[stock.signal] || SIGNAL_CONFIG.unknown;
    const flash = usePriceFlash(stock.price);
    const compact = density === 'compact';
    const pctColor = getColor(stock.change_pct);
    const earningsSoon = stock.earnings_days != null && stock.earnings_days >= 0 && stock.earnings_days <= 7;

    const flashStyle = flash
      ? { boxShadow: `inset 0 0 0 1px ${flash === 'up' ? up.hex : down.hex}66`, backgroundColor: `${flash === 'up' ? up.hex : down.hex}14` }
      : undefined;

    const pin = (
      <button
        onClick={(e) => {
          e.stopPropagation();
          onTogglePin();
        }}
        aria-label={isPinned ? L('取消固定', 'Unpin') : L('固定到监控列表', 'Pin to watchlist')}
        aria-pressed={isPinned}
        title={isPinned ? L('已固定 — 扫描器不会替换它', 'Pinned — the scanner will not rotate it out') : L('固定（不被扫描器替换）', 'Pin (keep through scanner rotation)')}
        className={`p-1 -m-1 rounded transition-all ${
          isPinned ? 'text-yellow-400 opacity-100' : 'text-gray-600 hover:text-yellow-400 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'
        }`}
      >
        <Star className="w-3.5 h-3.5" fill={isPinned ? 'currentColor' : 'none'} />
      </button>
    );

    return (
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-current={isSelected ? 'true' : undefined}
        aria-label={`${stock.ticker} ${stock.company_name}`}
        onClick={onClick}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onClick();
          }
        }}
        style={flashStyle}
        className={`group relative cursor-pointer rounded-xl border transition-colors duration-200 ${compact ? 'px-3 py-2' : 'p-3'} ${
          isSelected ? `${cfg.bg} ${cfg.border} shadow-lg shadow-black/20` : 'bg-white/3 border-white/5 hover:bg-white/6 hover:border-white/12'
        }`}
      >
        {/* Signal accent rail */}
        <span className={`absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r ${cfg.bar}`} aria-hidden />

        {compact ? (
          <div className="flex items-center gap-2 pl-1.5">
            <div className="w-[52px] flex-shrink-0">
              <div className="font-bold text-white text-[13px] leading-tight">{stock.ticker}</div>
              <div className={`text-[9px] leading-tight ${cfg.color}`}>{stock.confidence}%</div>
            </div>
            <Sparkline data={stock.spark} color={getHex(stock.change_pct)} width={56} height={20} className="flex-shrink-0" />
            <div className="flex-1 text-right min-w-0">
              <div className="font-mono text-[13px] font-semibold text-white leading-tight">{formatPrice(stock.price)}</div>
              <div className={`text-[11px] font-mono leading-tight ${pctColor}`}>{formatPct(stock.change_pct)}</div>
            </div>
            {pin}
          </div>
        ) : (
          <div className="pl-1.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-white text-sm">{stock.ticker}</span>
                  {pin}
                </div>
                <div className="text-[11px] text-gray-500 truncate">{stock.company_name}</div>
              </div>
              <Sparkline data={stock.spark} color={getHex(stock.change_pct)} className="flex-shrink-0 mt-0.5" />
              <div className="text-right flex-shrink-0">
                <div className="font-mono text-sm font-semibold text-white">{formatPrice(stock.price)}</div>
                <div className={`text-xs font-mono ${pctColor}`}>{formatPct(stock.change_pct)}</div>
              </div>
            </div>

            {/* Signal + confidence */}
            <div className="flex items-center gap-2 mt-2">
              <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md whitespace-nowrap ${cfg.bg} ${cfg.color}`}>
                {L(cfg.label, cfg.labelEn)}
              </span>
              <div
                className="flex-1 h-1 bg-white/10 rounded-full overflow-hidden"
                role="meter"
                aria-valuenow={stock.confidence}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={L('AI 置信度', 'AI confidence')}
              >
                <div className={`h-full rounded-full transition-[width] duration-700 ${cfg.bar}`} style={{ width: `${stock.confidence}%` }} />
              </div>
              <span className={`text-[10px] font-mono font-semibold w-7 text-right ${cfg.color}`}>{stock.confidence}%</span>
            </div>

            {stock.one_line_summary && (
              <p className="text-[10.5px] text-gray-500 line-clamp-1 mt-1.5" title={stock.one_line_summary}>
                {stock.one_line_summary}
              </p>
            )}

            {/* Context badges */}
            <div className="flex items-center gap-1 mt-1.5 flex-wrap empty:hidden">
              {stock.above_sma200 === true && <Badge tone="up">{L('200日线上方', 'Above SMA200')}</Badge>}
              {stock.above_sma200 === false && <Badge tone="down">{L('200日线下方', 'Below SMA200')}</Badge>}
              {stock.golden_cross && <Badge tone="warn">{L('金叉', 'Golden cross')}</Badge>}
              {stock.volume_ratio != null && stock.volume_ratio >= 1.5 && (
                <Badge tone="info">{L(`放量 ${stock.volume_ratio.toFixed(1)}×`, `Vol ${stock.volume_ratio.toFixed(1)}×`)}</Badge>
              )}
              {earningsSoon && (
                <Badge tone={stock.earnings_days! <= 3 ? 'down' : 'warn'}>
                  {stock.earnings_days === 0 ? L('今日财报', 'Earnings today') : L(`财报 ${stock.earnings_days} 天后`, `Earnings in ${stock.earnings_days}d`)}
                </Badge>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }),
);

const TONES = {
  up: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
  down: 'bg-red-500/10 text-red-300 border-red-500/20',
  warn: 'bg-yellow-500/10 text-yellow-300 border-yellow-500/20',
  info: 'bg-blue-500/10 text-blue-300 border-blue-500/20',
} as const;

function Badge({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={`text-[9px] px-1.5 py-0.5 rounded-full border whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}
