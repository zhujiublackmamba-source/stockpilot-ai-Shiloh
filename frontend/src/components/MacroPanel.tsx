import { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import {
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  Activity,
  RefreshCw,
  Settings2,
} from 'lucide-react';

// ── Types ────────────────────────────────────────────────────────────
interface MacroIndicator {
  value: number;
  name: string;
  [key: string]: unknown;
}

interface MacroData {
  data: {
    fed_rate: MacroIndicator;
    cpi: MacroIndicator;
    treasury_10y: MacroIndicator;
    treasury_2y: MacroIndicator;
    unemployment: MacroIndicator;
    vix: MacroIndicator;
  };
  yield_curve_spread: number;
  market_regime: 'risk_on' | 'cautious' | 'risk_off';
}

interface MacroUnconfigured {
  status: 'unconfigured';
  message: string;
}

type MacroResponse = MacroData | MacroUnconfigured;

// ── Helpers ──────────────────────────────────────────────────────────
const REGIME_CONFIG: Record<string, { color: string; bg: string; border: string; label: string }> = {
  risk_on: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', label: 'Risk On' },
  cautious: { color: 'text-yellow-400', bg: 'bg-yellow-500/10', border: 'border-yellow-500/20', label: 'Cautious' },
  risk_off: { color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20', label: 'Risk Off' },
};

interface IndicatorMeta {
  key: keyof MacroData['data'];
  i18nKey: string;
  suffix: string;
  positiveThreshold: (v: number) => boolean;
}

const INDICATORS: IndicatorMeta[] = [
  { key: 'fed_rate', i18nKey: 'macro.fedRate', suffix: '%', positiveThreshold: (v) => v < 4 },
  { key: 'cpi', i18nKey: 'macro.cpi', suffix: '', positiveThreshold: (v) => v < 300 },
  { key: 'treasury_10y', i18nKey: 'macro.treasury10y', suffix: '%', positiveThreshold: (v) => v < 4 },
  { key: 'treasury_2y', i18nKey: 'macro.treasury2y', suffix: '%', positiveThreshold: (v) => v < 4 },
  { key: 'unemployment', i18nKey: 'macro.unemployment', suffix: '%', positiveThreshold: (v) => v < 4.5 },
  { key: 'vix', i18nKey: 'macro.vix', suffix: '', positiveThreshold: (v) => v < 20 },
];

const REFRESH_INTERVAL = 5 * 60 * 1000; // 5 minutes

function isUnconfigured(r: MacroResponse): r is MacroUnconfigured {
  return (r as MacroUnconfigured).status === 'unconfigured';
}

// ── Skeleton ─────────────────────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="bg-white/3 rounded-xl p-3 border border-white/5 animate-pulse">
      <div className="h-3 w-20 bg-white/10 rounded mb-2" />
      <div className="h-6 w-16 bg-white/10 rounded mb-1" />
      <div className="h-2 w-10 bg-white/10 rounded" />
    </div>
  );
}

// ── Component ────────────────────────────────────────────────────────
export function MacroPanel() {
  const { t } = useTranslation('analysis');
  const [data, setData] = useState<MacroResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      setError(false);
      const res = await fetch('/api/macro');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json: MacroResponse = await res.json();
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
  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-10 bg-white/5 rounded-xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  // ── Error ──
  if (error || !data) {
    return (
      <div className="text-center py-8">
        <AlertTriangle className="w-8 h-8 text-gray-600 mx-auto mb-2" />
        <p className="text-sm text-gray-500">{t('macro.title')}</p>
        <button
          onClick={fetchData}
          className="mt-3 text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 mx-auto"
        >
          <RefreshCw className="w-3 h-3" />
          {t('news.readMore', 'Retry')}
        </button>
      </div>
    );
  }

  // ── Unconfigured ──
  if (isUnconfigured(data)) {
    return (
      <div className="text-center py-8 px-4">
        <div className="w-12 h-12 rounded-full bg-yellow-500/10 border border-yellow-500/20 flex items-center justify-center mx-auto mb-3">
          <Settings2 className="w-6 h-6 text-yellow-400" />
        </div>
        <p className="text-sm text-gray-300 font-medium mb-1">{t('macro.unconfigured')}</p>
        <p className="text-xs text-gray-500 max-w-xs mx-auto leading-relaxed">
          {data.message}
        </p>
        <div className="mt-4 text-[10px] text-gray-600 bg-white/3 rounded-lg px-3 py-2 inline-block border border-white/5">
          Settings &rarr; API Keys &rarr; FRED API Key
        </div>
      </div>
    );
  }

  // ── Configured ──
  const regime = REGIME_CONFIG[data.market_regime] || REGIME_CONFIG.cautious;
  const spread = data.yield_curve_spread;
  const spreadColor = spread >= 0 ? 'text-emerald-400' : 'text-red-400';

  return (
    <div className="space-y-3">
      {/* Market Regime + Yield Curve */}
      <div className="flex items-center justify-between gap-3">
        <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg ${regime.bg} border ${regime.border}`}>
          <Activity className={`w-3.5 h-3.5 ${regime.color}`} />
          <span className={`text-xs font-medium ${regime.color}`}>
            {t('macro.marketRegime')}: {regime.label}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-gray-500">{t('macro.yieldCurve')}:</span>
          <span className={`font-mono font-semibold ${spreadColor}`}>
            {spread >= 0 ? '+' : ''}{spread.toFixed(2)}%
          </span>
          {spread < 0 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20">
              Inverted
            </span>
          )}
        </div>
      </div>

      {/* Indicator Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
        {INDICATORS.map((ind) => {
          const indicator = data.data[ind.key];
          if (!indicator) return null;

          const isPositive = ind.positiveThreshold(indicator.value);

          return (
            <motion.div
              key={ind.key}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="bg-white/3 rounded-xl p-3 border border-white/5 hover:border-white/10 transition-colors"
            >
              <div className="text-[10px] text-gray-500 mb-1 truncate">{t(ind.i18nKey)}</div>
              <div className="flex items-center gap-2">
                <span className="text-lg font-mono font-bold text-gray-100">
                  {typeof indicator.value === 'number' ? indicator.value.toFixed(2) : indicator.value}
                  {ind.suffix}
                </span>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${isPositive ? 'bg-emerald-400' : 'bg-red-400'}`} />
              </div>
              <div className="flex items-center gap-1 mt-1">
                {isPositive ? (
                  <TrendingUp className="w-3 h-3 text-emerald-500/50" />
                ) : (
                  <TrendingDown className="w-3 h-3 text-red-500/50" />
                )}
                <span className={`text-[10px] ${isPositive ? 'text-emerald-400/70' : 'text-red-400/70'}`}>
                  {isPositive ? 'Favorable' : 'Elevated'}
                </span>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
