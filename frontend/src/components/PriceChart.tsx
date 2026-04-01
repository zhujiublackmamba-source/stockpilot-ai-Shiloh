import { useEffect, useRef, useState } from 'react';
import { createChart, ColorType, CrosshairMode } from 'lightweight-charts';
import type { OHLCVBar, Technicals } from '../types';
import { formatPrice } from '../utils/formatters';

const PERIODS = [
  { label: '1D', value: '1d', interval: '5m' },
  { label: '1W', value: '5d', interval: '30m' },
  { label: '1M', value: '1mo', interval: '1d' },
  { label: '3M', value: '3mo', interval: '1d' },
  { label: '1Y', value: '1y', interval: '1wk' },
];

interface Props {
  ticker: string;
  ohlcv: OHLCVBar[];
  technicals: Technicals;
  currentPrice: number;
  changePct: number;
}

export function PriceChart({ ticker, ohlcv, technicals, currentPrice, changePct }: Props) {
  const chartRef = useRef<HTMLDivElement>(null);
  const chart = useRef<ReturnType<typeof createChart> | null>(null);
  const candleSeries = useRef<any>(null);
  const volumeSeries = useRef<any>(null);
  const sma20Series = useRef<any>(null);
  const sma50Series = useRef<any>(null);
  const bbUpperSeries = useRef<any>(null);
  const bbLowerSeries = useRef<any>(null);
  const [selectedPeriod, setSelectedPeriod] = useState('3mo');
  const [loadedOhlcv, setLoadedOhlcv] = useState<OHLCVBar[]>(ohlcv);
  const [showBB, setShowBB] = useState(true);
  const [showSMA, setShowSMA] = useState(true);

  useEffect(() => {
    setLoadedOhlcv(ohlcv);
  }, [ohlcv]);

  // Fetch different period data
  const fetchPeriod = async (period: string, interval: string) => {
    try {
      const res = await fetch(`/api/stocks/${ticker}/ohlcv?period=${period}&interval=${interval}`);
      const data = await res.json();
      if (data.ohlcv) setLoadedOhlcv(data.ohlcv);
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    if (!chartRef.current) return;

    chart.current = createChart(chartRef.current, {
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#6b7280',
        fontSize: 11,
      },
      grid: {
        vertLines: { color: 'rgba(255,255,255,0.03)' },
        horzLines: { color: 'rgba(255,255,255,0.03)' },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: 'rgba(255,255,255,0.1)' },
      timeScale: {
        borderColor: 'rgba(255,255,255,0.1)',
        timeVisible: true,
        secondsVisible: false,
      },
      handleScroll: true,
      handleScale: true,
    });

    // Candlestick series
    candleSeries.current = chart.current.addCandlestickSeries({
      upColor: '#00d68f',
      downColor: '#ff3d71',
      borderUpColor: '#00d68f',
      borderDownColor: '#ff3d71',
      wickUpColor: '#00d68f',
      wickDownColor: '#ff3d71',
    });

    // Volume series (histogram)
    volumeSeries.current = chart.current.addHistogramSeries({
      color: '#26a69a',
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
    });
    chart.current.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });

    // SMA lines
    sma20Series.current = chart.current.addLineSeries({
      color: '#60a5fa',
      lineWidth: 1,
      priceLineVisible: false,
      title: 'SMA20',
    });
    sma50Series.current = chart.current.addLineSeries({
      color: '#f59e0b',
      lineWidth: 1,
      priceLineVisible: false,
      title: 'SMA50',
    });

    // Bollinger Bands
    bbUpperSeries.current = chart.current.addLineSeries({
      color: 'rgba(168,85,247,0.4)',
      lineWidth: 1,
      priceLineVisible: false,
      title: 'BB Upper',
    });
    bbLowerSeries.current = chart.current.addLineSeries({
      color: 'rgba(168,85,247,0.4)',
      lineWidth: 1,
      priceLineVisible: false,
      title: 'BB Lower',
    });

    const ro = new ResizeObserver(() => {
      if (chartRef.current && chart.current) {
        chart.current.applyOptions({
          width: chartRef.current.clientWidth,
          height: chartRef.current.clientHeight,
        });
      }
    });
    ro.observe(chartRef.current);

    return () => {
      ro.disconnect();
      chart.current?.remove();
    };
  }, []);

  // Update data
  useEffect(() => {
    if (!candleSeries.current || !loadedOhlcv.length) return;

    const sorted = [...loadedOhlcv].sort((a, b) => a.time - b.time);

    candleSeries.current.setData(
      sorted.map((bar) => ({
        time: bar.time as any,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
      }))
    );

    volumeSeries.current?.setData(
      sorted.map((bar) => ({
        time: bar.time as any,
        value: bar.volume,
        color: bar.close >= bar.open ? 'rgba(0,214,143,0.3)' : 'rgba(255,61,113,0.3)',
      }))
    );

    // Calculate rolling SMAs for visualization from the loaded data
    const closes = sorted.map((b) => b.close);
    const times = sorted.map((b) => b.time);

    if (showSMA) {
      const sma20Data: any[] = [];
      const sma50Data: any[] = [];
      for (let i = 0; i < closes.length; i++) {
        if (i >= 19) {
          const avg = closes.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20;
          sma20Data.push({ time: times[i], value: avg });
        }
        if (i >= 49) {
          const avg = closes.slice(i - 49, i + 1).reduce((a, b) => a + b, 0) / 50;
          sma50Data.push({ time: times[i], value: avg });
        }
      }
      sma20Series.current?.setData(sma20Data);
      sma50Series.current?.setData(sma50Data);
    } else {
      sma20Series.current?.setData([]);
      sma50Series.current?.setData([]);
    }

    if (showBB) {
      const bbData: any[] = [];
      for (let i = 19; i < closes.length; i++) {
        const slice = closes.slice(i - 19, i + 1);
        const mean = slice.reduce((a, b) => a + b, 0) / 20;
        const std = Math.sqrt(slice.map((x) => (x - mean) ** 2).reduce((a, b) => a + b, 0) / 20);
        bbData.push({ i, time: times[i], upper: mean + 2 * std, lower: mean - 2 * std });
      }
      bbUpperSeries.current?.setData(bbData.map((d) => ({ time: d.time, value: d.upper })));
      bbLowerSeries.current?.setData(bbData.map((d) => ({ time: d.time, value: d.lower })));
    } else {
      bbUpperSeries.current?.setData([]);
      bbLowerSeries.current?.setData([]);
    }

    chart.current?.timeScale().fitContent();
  }, [loadedOhlcv, showSMA, showBB]);

  const isUp = changePct >= 0;

  return (
    <div className="flex flex-col h-full">
      {/* Controls */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p.value}
              onClick={() => {
                setSelectedPeriod(p.value);
                fetchPeriod(p.value, p.interval);
              }}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                selectedPeriod === p.value
                  ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                  : 'text-gray-500 hover:text-gray-300 hover:bg-white/5'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setShowSMA(!showSMA)}
            className={`px-2 py-1 rounded text-[10px] transition-colors ${showSMA ? 'text-blue-400 bg-blue-500/10' : 'text-gray-500 hover:text-gray-300'}`}
          >
            SMA
          </button>
          <button
            onClick={() => setShowBB(!showBB)}
            className={`px-2 py-1 rounded text-[10px] transition-colors ${showBB ? 'text-purple-400 bg-purple-500/10' : 'text-gray-500 hover:text-gray-300'}`}
          >
            BB
          </button>
        </div>
      </div>

      {/* Chart */}
      <div ref={chartRef} className="flex-1 min-h-0" />
    </div>
  );
}
