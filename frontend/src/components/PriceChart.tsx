import { useEffect, useMemo, useRef, useState } from 'react';
import { createChart, ColorType, CrosshairMode, LineStyle } from 'lightweight-charts';
import type { IChartApi, IPriceLine, ISeriesApi, Time } from 'lightweight-charts';
import type { AIAnalysis, OHLCVBar } from '../types';
import { formatPrice, formatVolume } from '../utils/formatters';
import { useFinanceColors } from '../utils/priceColor';
import { useL } from '../hooks/useL';
import { api } from '../utils/api';

/**
 * Daily ranges are sliced from the 1-year series that is already loaded (instant,
 * and the moving averages stay correct because they are computed on the full
 * history). Only the two intraday ranges need a request.
 */
const PERIODS = [
  { label: '1D', days: 0, fetch: { period: '1d', interval: '5m' } },
  { label: '1W', days: 0, fetch: { period: '5d', interval: '30m' } },
  { label: '1M', days: 31 },
  { label: '3M', days: 92 },
  { label: '6M', days: 183 },
  { label: '1Y', days: 366 },
] as const;
type PeriodLabel = (typeof PERIODS)[number]['label'];

interface Props {
  ticker: string;
  ohlcv: OHLCVBar[];
  trading?: AIAnalysis['trading'];
}

/** Seconds to add to a UTC timestamp so the (UTC-rendering) chart axis shows New York wall-clock time. */
function etOffsetSeconds(ts: number) {
  const d = new Date(ts * 1000);
  const et = new Date(d.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const utc = new Date(d.toLocaleString('en-US', { timeZone: 'UTC' }));
  return Math.round((et.getTime() - utc.getTime()) / 1000);
}

function sma(closes: number[], times: Time[], period: number) {
  const out: Array<{ time: Time; value: number }> = [];
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= period) sum -= closes[i - period];
    if (i >= period - 1) out.push({ time: times[i], value: sum / period });
  }
  return out;
}

export function PriceChart({ ticker, ohlcv, trading }: Props) {
  const { L } = useL();
  const { upHex, downHex, getColor } = useFinanceColors();
  const containerRef = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<{
    candle: ISeriesApi<'Candlestick'>;
    volume: ISeriesApi<'Histogram'>;
    sma20: ISeriesApi<'Line'>;
    sma50: ISeriesApi<'Line'>;
    sma200: ISeriesApi<'Line'>;
    bbUpper: ISeriesApi<'Line'>;
    bbLower: ISeriesApi<'Line'>;
  } | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);

  const [period, setPeriod] = useState<PeriodLabel>('3M');
  const [intraday, setIntraday] = useState<OHLCVBar[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showSMA, setShowSMA] = useState(true);
  const [showLevels, setShowLevels] = useState(true);
  const [hover, setHover] = useState<OHLCVBar | null>(null);

  const periodCfg = PERIODS.find((p) => p.label === period)!;
  const isIntraday = 'fetch' in periodCfg;

  // Bars currently on screen, sorted, de-duplicated, intraday shifted to ET.
  const bars = useMemo(() => {
    const src = isIntraday ? intraday ?? [] : ohlcv ?? [];
    const sorted = [...src].sort((a, b) => a.time - b.time).filter((b, i, arr) => i === 0 || b.time !== arr[i - 1].time);
    if (!isIntraday || !sorted.length) return sorted;
    const shift = etOffsetSeconds(sorted[sorted.length - 1].time);
    return sorted.map((b) => ({ ...b, time: b.time + shift }));
  }, [ohlcv, intraday, isIntraday]);

  // Intraday fetch (with cancellation so a slow response can't overwrite a newer choice).
  useEffect(() => {
    if (!('fetch' in periodCfg)) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    setIntraday(null);
    api<{ ohlcv: OHLCVBar[] }>(`/api/stocks/${encodeURIComponent(ticker)}/ohlcv?period=${periodCfg.fetch.period}&interval=${periodCfg.fetch.interval}`)
      .then((d) => !cancelled && setIntraday(d.ohlcv || []))
      .catch(() => !cancelled && setFailed(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, ticker]);

  // Create the chart once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const c = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#6b7280', fontSize: 11, fontFamily: "'JetBrains Mono', ui-monospace, monospace" },
      grid: { vertLines: { color: 'rgba(255,255,255,0.03)' }, horzLines: { color: 'rgba(255,255,255,0.04)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.08)' },
      timeScale: { borderColor: 'rgba(255,255,255,0.08)', timeVisible: true, secondsVisible: false, rightOffset: 3 },
    });
    chart.current = c;

    const volume = c.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'volume', priceLineVisible: false, lastValueVisible: false });
    c.priceScale('volume').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    const line = (color: string, width: 1 | 2 = 1) =>
      c.addLineSeries({ color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
    series.current = {
      volume,
      bbUpper: line('rgba(168,85,247,0.45)'),
      bbLower: line('rgba(168,85,247,0.45)'),
      sma200: line('#e879f9'),
      sma50: line('#f59e0b'),
      sma20: line('#60a5fa'),
      candle: c.addCandlestickSeries({}),
    };
    c.priceScale('right').applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });

    c.subscribeCrosshairMove((param) => {
      const s = series.current;
      if (!s || !param.time || !param.seriesData) return setHover(null);
      const candle = param.seriesData.get(s.candle) as any;
      const vol = param.seriesData.get(s.volume) as any;
      if (!candle) return setHover(null);
      setHover({ time: param.time as number, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: vol?.value ?? 0 });
    });

    const ro = new ResizeObserver(() => {
      if (el.clientWidth && el.clientHeight) c.applyOptions({ width: el.clientWidth, height: el.clientHeight });
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      c.remove();
      chart.current = null;
      series.current = null;
      priceLines.current = [];
    };
  }, []);

  // Colour convention (green-up / red-up).
  useEffect(() => {
    series.current?.candle.applyOptions({
      upColor: upHex, downColor: downHex, borderUpColor: upHex, borderDownColor: downHex, wickUpColor: upHex, wickDownColor: downHex,
    });
  }, [upHex, downHex]);

  // Data + overlays.
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    const times = bars.map((b) => b.time as Time);
    const closes = bars.map((b) => b.close);

    s.candle.setData(bars.map((b) => ({ time: b.time as Time, open: b.open, high: b.high, low: b.low, close: b.close })));
    s.volume.setData(bars.map((b) => ({ time: b.time as Time, value: b.volume, color: `${b.close >= b.open ? upHex : downHex}55` })));

    s.sma20.setData(showSMA ? sma(closes, times, 20) : []);
    s.sma50.setData(showSMA ? sma(closes, times, 50) : []);
    s.sma200.setData(showSMA && !isIntraday ? sma(closes, times, 200) : []);

    if (showBB && closes.length >= 20) {
      const upper: Array<{ time: Time; value: number }> = [];
      const lower: Array<{ time: Time; value: number }> = [];
      for (let i = 19; i < closes.length; i++) {
        const slice = closes.slice(i - 19, i + 1);
        const mean = slice.reduce((a, b) => a + b, 0) / 20;
        // Sample standard deviation — matches the backend's pandas `.std()` so chart and panel agree.
        const sd = Math.sqrt(slice.reduce((a, x) => a + (x - mean) ** 2, 0) / 19);
        upper.push({ time: times[i], value: mean + 2 * sd });
        lower.push({ time: times[i], value: mean - 2 * sd });
      }
      s.bbUpper.setData(upper);
      s.bbLower.setData(lower);
    } else {
      s.bbUpper.setData([]);
      s.bbLower.setData([]);
    }

    // Visible window
    const ts = chart.current?.timeScale();
    if (ts && bars.length) {
      const last = bars[bars.length - 1].time;
      if (!isIntraday && 'days' in periodCfg && periodCfg.days < 366) {
        const from = Math.max(bars[0].time, last - periodCfg.days * 86400);
        ts.setVisibleRange({ from: from as Time, to: last as Time });
      } else {
        ts.fitContent();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bars, showSMA, showBB, upHex, downHex, period]);

  // AI price levels drawn straight onto the chart.
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    priceLines.current.forEach((l) => s.candle.removePriceLine(l));
    priceLines.current = [];
    if (!showLevels || !trading) return;
    // On narrow charts the text labels would cover the candles — keep just the price tags.
    const narrow = (containerRef.current?.clientWidth ?? 999) < 520;
    const add = (price: number | null | undefined, color: string, label: string, style = LineStyle.Dashed) => {
      if (price == null || !isFinite(price) || price <= 0) return;
      const title = narrow ? '' : label;
      priceLines.current.push(s.candle.createPriceLine({ price, color, lineWidth: 1, lineStyle: style, axisLabelVisible: true, title }));
    };
    add(trading.target_price_2, '#a78bfa', L('目标2', 'Target 2'));
    add(trading.target_price_1, '#60a5fa', L('目标1', 'Target 1'));
    add(trading.buy_zone_high, '#34d399', L('买入上沿', 'Buy high'), LineStyle.Dotted);
    add(trading.buy_zone_low, '#34d399', L('买入下沿', 'Buy low'), LineStyle.Dotted);
    add(trading.stop_loss, '#f87171', L('止损', 'Stop'));
  }, [trading, showLevels, L, bars]);

  const shown = hover ?? bars[bars.length - 1] ?? null;
  const shownChange = shown && shown.open ? ((shown.close - shown.open) / shown.open) * 100 : null;
  const hasLevels = !!trading && [trading.stop_loss, trading.buy_zone_low, trading.target_price_1].some((v) => v != null);

  const toggle = (on: boolean, activeCls: string) =>
    `px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${on ? activeCls : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'}`;

  return (
    <div className="flex flex-col h-full min-h-0">
      <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <div className="flex gap-0.5 bg-white/5 rounded-lg p-0.5" role="tablist" aria-label={L('时间范围', 'Time range')}>
          {PERIODS.map((p) => (
            <button
              key={p.label}
              role="tab"
              aria-selected={period === p.label}
              onClick={() => setPeriod(p.label)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${period === p.label ? 'bg-blue-500/25 text-blue-300' : 'text-gray-500 hover:text-gray-300'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1">
          <button onClick={() => setShowSMA(!showSMA)} aria-pressed={showSMA} className={toggle(showSMA, 'text-blue-300 bg-blue-500/15')} title={L('移动平均线 20 / 50 / 200', 'Moving averages 20 / 50 / 200')}>
            MA
          </button>
          <button onClick={() => setShowBB(!showBB)} aria-pressed={showBB} className={toggle(showBB, 'text-purple-300 bg-purple-500/15')} title={L('布林带 (20, 2)', 'Bollinger Bands (20, 2)')}>
            BOLL
          </button>
          {hasLevels && (
            <button onClick={() => setShowLevels(!showLevels)} aria-pressed={showLevels} className={toggle(showLevels, 'text-emerald-300 bg-emerald-500/15')} title={L('在图上显示 AI 买入区 / 止损 / 目标价', 'Show the AI buy zone / stop / targets on the chart')}>
            {L('AI 价位', 'AI levels')}
          </button>
        )}
        </div>
      </div>

      <div className="relative flex-1 min-h-0">
        {/* OHLC legend */}
        {shown && (
          <div className="absolute top-1 left-1 z-10 pointer-events-none flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] font-mono bg-[#141517]/80 rounded px-1.5 py-0.5 max-w-[calc(100%-70px)]">
            {(['open', 'high', 'low', 'close'] as const).map((k) => (
              <span key={k} className="text-gray-500">
                {k[0].toUpperCase()} <span className={getColor(shown.close - shown.open)}>{formatPrice(shown[k]).replace('$', '')}</span>
              </span>
            ))}
            {shownChange != null && <span className={getColor(shownChange)}>{shownChange >= 0 ? '+' : ''}{shownChange.toFixed(2)}%</span>}
            <span className="text-gray-500">Vol <span className="text-gray-300">{formatVolume(shown.volume)}</span></span>
            {showSMA && (
              <span className="hidden sm:flex items-center gap-2">
                <span className="text-blue-400">MA20</span>
                <span className="text-amber-400">MA50</span>
                {!isIntraday && <span className="text-fuchsia-400">MA200</span>}
              </span>
            )}
          </div>
        )}
        <div ref={containerRef} className="absolute inset-0" />
        {(loading || failed || (!loading && bars.length === 0)) && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#141517]/60 rounded-lg">
            {loading ? (
              <div className="w-6 h-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" role="status" aria-label={L('加载中', 'Loading')} />
            ) : (
              <div className="text-xs text-gray-500 text-center px-4">
                {failed ? L('该时间范围的数据加载失败', 'Could not load data for this range') : L('该时间范围暂无数据（可能休市）', 'No data for this range (market may be closed)')}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
