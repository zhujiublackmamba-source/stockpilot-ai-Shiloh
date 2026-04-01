import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, TrendingUp, TrendingDown, Activity, Loader2, BarChart3, ArrowUpDown } from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { formatPrice, formatPct } from '../utils/formatters';

// ─── Types ───────────────────────────────────────────────────────────────────

interface BacktestSummary {
  initial_capital: number;
  final_value: number;
  total_return_pct: number;
  annual_return_pct: number;
  max_drawdown_pct: number;
  sharpe_ratio: number;
  win_rate_pct: number;
  total_trades: number;
  winning_trades: number;
  losing_trades: number;
  avg_win: number;
  avg_loss: number;
  profit_factor: number;
  backtest_days: number;
  mode: string;
  sma200_filter: boolean;
}

interface DailyValue {
  date: string;
  total_value: number;
  cash: number;
  positions_value: number;
  num_positions: number;
}

interface Trade {
  date: string;
  ticker: string;
  action: string;
  price: number;
  shares: number;
  pnl_pct?: number;
  pnl_dollar?: number;
  score?: number;
  reason: string;
}

interface BacktestResult {
  summary?: BacktestSummary;
  daily_values?: DailyValue[];
  trades?: Trade[];
  error?: string;
}

interface CompareResult {
  with_sma200?: BacktestSummary;
  without_sma200?: BacktestSummary;
  daily_with?: DailyValue[];
  daily_without?: DailyValue[];
  improvement?: { return_diff: number; win_rate_diff: number; drawdown_diff: number };
  error?: string;
}

interface Props {
  onClose: () => void;
}

// ─── Stat Card ───────────────────────────────────────────────────────────────

function StatCard({ label, value, sub, positive }: { label: string; value: string; sub?: string; positive?: boolean }) {
  const color = positive === undefined ? 'text-white' : positive ? 'text-emerald-400' : 'text-red-400';
  return (
    <div className="bg-white/[0.03] border border-white/5 rounded-xl p-3 flex flex-col gap-1">
      <span className="text-[10px] text-gray-500 uppercase tracking-wider">{label}</span>
      <span className={`text-lg font-bold font-mono ${color}`}>{value}</span>
      {sub && <span className="text-[10px] text-gray-500">{sub}</span>}
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export function BacktestPanel({ onClose }: Props) {
  // Parameters
  const [days, setDays] = useState(365);
  const [mode, setMode] = useState<'conservative' | 'aggressive'>('conservative');
  const [sma200, setSma200] = useState(true);
  const [capital, setCapital] = useState('10000');

  // State
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [compareResult, setCompareResult] = useState<CompareResult | null>(null);
  const [tab, setTab] = useState<'single' | 'compare'>('single');
  const [tradeFilter, setTradeFilter] = useState<'all' | 'buy' | 'sell'>('all');

  const runBacktest = async () => {
    setLoading(true);
    setResult(null);
    setCompareResult(null);
    setTab('single');
    try {
      const cap = parseFloat(capital) || 10000;
      const res = await fetch(`/api/backtest?days=${days}&mode=${mode}&sma200=${sma200}&capital=${cap}`);
      const data = await res.json();
      setResult(data);
    } catch (e) {
      setResult({ error: '请求失败，请检查后端是否运行' });
    } finally {
      setLoading(false);
    }
  };

  const runCompare = async () => {
    setLoading(true);
    setResult(null);
    setCompareResult(null);
    setTab('compare');
    try {
      const cap = parseFloat(capital) || 10000;
      const res = await fetch(`/api/backtest/compare?days=${days}&capital=${cap}`);
      const data = await res.json();
      setCompareResult(data);
    } catch (e) {
      setCompareResult({ error: '请求失败' } as any);
    } finally {
      setLoading(false);
    }
  };

  const s = result?.summary;
  const trades = result?.trades || [];
  const filteredTrades = tradeFilter === 'all' ? trades : trades.filter(t => t.action === tradeFilter);

  // Merge compare daily values for chart
  const compareChartData = (() => {
    if (!compareResult?.daily_with || !compareResult?.daily_without) return [];
    const map: Record<string, any> = {};
    for (const d of compareResult.daily_with) {
      map[d.date] = { date: d.date, with_sma200: d.total_value };
    }
    for (const d of compareResult.daily_without) {
      if (!map[d.date]) map[d.date] = { date: d.date };
      map[d.date].without_sma200 = d.total_value;
    }
    return Object.values(map).sort((a: any, b: any) => a.date.localeCompare(b.date));
  })();

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/70 z-[60] flex items-center justify-center p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="bg-[#0f1011] border border-white/10 rounded-2xl w-full max-w-5xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/5 bg-gradient-to-r from-purple-500/5 to-blue-500/5 flex-shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-purple-500 to-blue-600 flex items-center justify-center">
              <BarChart3 className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Strategy Backtest</h2>
              <p className="text-[10px] text-gray-500">历史回测 · 验证策略表现 · SMA200对比</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-500 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Parameters */}
          <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4">
            <div className="flex flex-wrap items-end gap-4">
              {/* Days */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-500 uppercase tracking-wider">回测天数</label>
                <div className="flex gap-1 bg-white/5 rounded-lg p-0.5">
                  {[90, 180, 365].map(d => (
                    <button
                      key={d}
                      onClick={() => setDays(d)}
                      className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                        days === d ? 'bg-purple-500/30 text-purple-300 border border-purple-500/40' : 'text-gray-500 hover:text-gray-300'
                      }`}
                    >
                      {d}天
                    </button>
                  ))}
                </div>
              </div>

              {/* Mode */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-500 uppercase tracking-wider">模式</label>
                <div className="flex gap-1 bg-white/5 rounded-lg p-0.5">
                  <button
                    onClick={() => setMode('conservative')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                      mode === 'conservative' ? 'bg-blue-500/30 text-blue-300 border border-blue-500/40' : 'text-gray-500 hover:text-gray-300'
                    }`}
                  >
                    稳健
                  </button>
                  <button
                    onClick={() => setMode('aggressive')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
                      mode === 'aggressive' ? 'bg-orange-500/30 text-orange-300 border border-orange-500/40' : 'text-gray-500 hover:text-gray-300'
                    }`}
                  >
                    激进
                  </button>
                </div>
              </div>

              {/* SMA200 */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-500 uppercase tracking-wider">SMA200过滤</label>
                <button
                  onClick={() => setSma200(!sma200)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all border ${
                    sma200
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                      : 'bg-white/5 text-gray-500 border-white/10'
                  }`}
                >
                  {sma200 ? 'ON' : 'OFF'}
                </button>
              </div>

              {/* Capital */}
              <div className="flex flex-col gap-1">
                <label className="text-[10px] text-gray-500 uppercase tracking-wider">初始资金</label>
                <input
                  type="number"
                  value={capital}
                  onChange={(e) => setCapital(e.target.value)}
                  className="w-28 px-3 py-1.5 rounded-lg text-xs font-mono bg-white/5 border border-white/10 text-white outline-none focus:border-purple-500/50"
                />
              </div>

              <div className="flex gap-2 ml-auto">
                <button
                  onClick={runBacktest}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-purple-600 to-blue-600 text-white hover:from-purple-500 hover:to-blue-500 transition-all disabled:opacity-50"
                >
                  {loading && tab === 'single' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Activity className="w-3.5 h-3.5" />}
                  运行回测
                </button>
                <button
                  onClick={runCompare}
                  disabled={loading}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10 transition-all disabled:opacity-50"
                >
                  {loading && tab === 'compare' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowUpDown className="w-3.5 h-3.5" />}
                  SMA200对比
                </button>
              </div>
            </div>
          </div>

          {/* Loading */}
          {loading && (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Loader2 className="w-8 h-8 text-purple-400 animate-spin" />
              <p className="text-sm text-gray-400">正在下载数据并运行回测...</p>
              <p className="text-[10px] text-gray-600">首次可能需要10-30秒</p>
            </div>
          )}

          {/* Error */}
          {(result?.error) && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 text-center text-red-400 text-sm">
              {result.error}
            </div>
          )}

          {/* ── Single Backtest Results ── */}
          {!loading && s && tab === 'single' && (
            <>
              {/* Summary Stats */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                <StatCard
                  label="总收益"
                  value={formatPct(s.total_return_pct)}
                  sub={`${formatPrice(s.initial_capital)} -> ${formatPrice(s.final_value)}`}
                  positive={s.total_return_pct >= 0}
                />
                <StatCard
                  label="年化收益"
                  value={formatPct(s.annual_return_pct)}
                  sub={`${s.backtest_days}个交易日`}
                  positive={s.annual_return_pct >= 0}
                />
                <StatCard
                  label="Sharpe比率"
                  value={s.sharpe_ratio.toFixed(2)}
                  sub={s.sharpe_ratio >= 1 ? '表现良好' : s.sharpe_ratio >= 0 ? '一般' : '较差'}
                  positive={s.sharpe_ratio >= 1}
                />
                <StatCard
                  label="胜率"
                  value={`${s.win_rate_pct.toFixed(1)}%`}
                  sub={`${s.winning_trades}赢 / ${s.losing_trades}亏`}
                  positive={s.win_rate_pct >= 50}
                />
                <StatCard
                  label="最大回撤"
                  value={`-${s.max_drawdown_pct.toFixed(2)}%`}
                  sub={s.max_drawdown_pct < 10 ? '风控良好' : '偏高'}
                  positive={s.max_drawdown_pct < 10}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="盈亏比" value={s.profit_factor.toFixed(2)} positive={s.profit_factor >= 1.5} />
                <StatCard label="总交易" value={String(s.total_trades)} />
                <StatCard label="平均盈利" value={formatPrice(s.avg_win)} positive={true} />
                <StatCard label="平均亏损" value={formatPrice(s.avg_loss)} positive={false} />
              </div>

              {/* Equity Curve */}
              {result?.daily_values && result.daily_values.length > 0 && (
                <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4">
                  <h3 className="text-xs font-semibold text-white mb-3">权益曲线</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={result.daily_values}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: '#6b7280', fontSize: 10 }}
                          tickFormatter={(v: string) => v.slice(5)}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          tick={{ fill: '#6b7280', fontSize: 10 }}
                          tickFormatter={(v: number) => `$${v.toFixed(0)}`}
                          domain={['auto', 'auto']}
                        />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#1a1b2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', fontSize: '11px' }}
                          labelStyle={{ color: '#9ca3af' }}
                          formatter={(value: any) => [`$${Number(value).toFixed(2)}`, '总值']}
                        />
                        <Line
                          type="monotone"
                          dataKey="total_value"
                          stroke={s.total_return_pct >= 0 ? '#34d399' : '#f87171'}
                          strokeWidth={2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {/* Trade List */}
              <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-xs font-semibold text-white">交易记录 ({filteredTrades.length})</h3>
                  <div className="flex gap-1 bg-white/5 rounded-lg p-0.5">
                    {(['all', 'buy', 'sell'] as const).map(f => (
                      <button
                        key={f}
                        onClick={() => setTradeFilter(f)}
                        className={`px-2.5 py-1 rounded-md text-[10px] font-medium transition-all ${
                          tradeFilter === f ? 'bg-purple-500/30 text-purple-300' : 'text-gray-500 hover:text-gray-300'
                        }`}
                      >
                        {f === 'all' ? '全部' : f === 'buy' ? '买入' : '卖出'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto custom-scrollbar">
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 bg-[#0f1011]">
                      <tr className="text-gray-500 border-b border-white/5">
                        <th className="text-left py-2 px-2">日期</th>
                        <th className="text-left py-2 px-2">股票</th>
                        <th className="text-left py-2 px-2">操作</th>
                        <th className="text-right py-2 px-2">价格</th>
                        <th className="text-right py-2 px-2">数量</th>
                        <th className="text-right py-2 px-2">盈亏</th>
                        <th className="text-left py-2 px-2">原因</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredTrades.slice(-100).reverse().map((t, i) => (
                        <tr key={i} className="border-b border-white/[0.03] hover:bg-white/[0.02]">
                          <td className="py-1.5 px-2 text-gray-400 font-mono">{t.date}</td>
                          <td className="py-1.5 px-2 text-white font-semibold">{t.ticker}</td>
                          <td className="py-1.5 px-2">
                            <span className={`inline-flex items-center gap-1 ${t.action === 'buy' ? 'text-emerald-400' : 'text-red-400'}`}>
                              {t.action === 'buy' ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                              {t.action === 'buy' ? '买入' : '卖出'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono text-gray-300">${t.price.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-right font-mono text-gray-400">{t.shares.toFixed(2)}</td>
                          <td className="py-1.5 px-2 text-right font-mono">
                            {t.pnl_dollar != null ? (
                              <span className={t.pnl_dollar >= 0 ? 'text-emerald-400' : 'text-red-400'}>
                                {t.pnl_dollar >= 0 ? '+' : ''}{formatPrice(t.pnl_dollar)}
                                <span className="text-[9px] opacity-70 ml-0.5">({t.pnl_pct}%)</span>
                              </span>
                            ) : (
                              <span className="text-gray-600">-</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 text-gray-500">{t.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* ── Compare Results ── */}
          {!loading && compareResult && tab === 'compare' && compareResult.with_sma200 && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* With SMA200 */}
                <div className="bg-emerald-500/5 border border-emerald-500/10 rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-emerald-400 mb-2">SMA200 ON</h3>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="text-gray-500">总收益</div>
                    <div className={`text-right font-mono ${(compareResult.with_sma200?.total_return_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {formatPct(compareResult.with_sma200?.total_return_pct)}
                    </div>
                    <div className="text-gray-500">Sharpe</div>
                    <div className="text-right font-mono text-white">{compareResult.with_sma200?.sharpe_ratio?.toFixed(2)}</div>
                    <div className="text-gray-500">胜率</div>
                    <div className="text-right font-mono text-white">{compareResult.with_sma200?.win_rate_pct?.toFixed(1)}%</div>
                    <div className="text-gray-500">最大回撤</div>
                    <div className="text-right font-mono text-red-400">-{compareResult.with_sma200?.max_drawdown_pct?.toFixed(2)}%</div>
                    <div className="text-gray-500">交易次数</div>
                    <div className="text-right font-mono text-white">{compareResult.with_sma200?.total_trades}</div>
                  </div>
                </div>

                {/* Without SMA200 */}
                <div className="bg-orange-500/5 border border-orange-500/10 rounded-xl p-4 space-y-2">
                  <h3 className="text-xs font-bold text-orange-400 mb-2">SMA200 OFF</h3>
                  <div className="grid grid-cols-2 gap-2 text-[11px]">
                    <div className="text-gray-500">总收益</div>
                    <div className={`text-right font-mono ${(compareResult.without_sma200?.total_return_pct ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                      {formatPct(compareResult.without_sma200?.total_return_pct)}
                    </div>
                    <div className="text-gray-500">Sharpe</div>
                    <div className="text-right font-mono text-white">{compareResult.without_sma200?.sharpe_ratio?.toFixed(2)}</div>
                    <div className="text-gray-500">胜率</div>
                    <div className="text-right font-mono text-white">{compareResult.without_sma200?.win_rate_pct?.toFixed(1)}%</div>
                    <div className="text-gray-500">最大回撤</div>
                    <div className="text-right font-mono text-red-400">-{compareResult.without_sma200?.max_drawdown_pct?.toFixed(2)}%</div>
                    <div className="text-gray-500">交易次数</div>
                    <div className="text-right font-mono text-white">{compareResult.without_sma200?.total_trades}</div>
                  </div>
                </div>
              </div>

              {/* Improvement summary */}
              {compareResult.improvement && (
                <div className="bg-purple-500/5 border border-purple-500/10 rounded-xl p-4">
                  <h3 className="text-xs font-bold text-purple-400 mb-2">SMA200 过滤效果</h3>
                  <div className="flex gap-6 text-[11px]">
                    <div>
                      <span className="text-gray-500">收益差: </span>
                      <span className={`font-mono font-semibold ${compareResult.improvement.return_diff >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {compareResult.improvement.return_diff >= 0 ? '+' : ''}{compareResult.improvement.return_diff.toFixed(2)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500">胜率差: </span>
                      <span className={`font-mono font-semibold ${compareResult.improvement.win_rate_diff >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {compareResult.improvement.win_rate_diff >= 0 ? '+' : ''}{compareResult.improvement.win_rate_diff.toFixed(1)}%
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-500">回撤改善: </span>
                      <span className={`font-mono font-semibold ${compareResult.improvement.drawdown_diff >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {compareResult.improvement.drawdown_diff >= 0 ? '+' : ''}{compareResult.improvement.drawdown_diff.toFixed(2)}%
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Overlaid equity curves */}
              {compareChartData.length > 0 && (
                <div className="bg-white/[0.03] border border-white/5 rounded-xl p-4">
                  <h3 className="text-xs font-semibold text-white mb-3">权益曲线对比</h3>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={compareChartData}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                        <XAxis
                          dataKey="date"
                          tick={{ fill: '#6b7280', fontSize: 10 }}
                          tickFormatter={(v: string) => v.slice(5)}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          tick={{ fill: '#6b7280', fontSize: 10 }}
                          tickFormatter={(v: number) => `$${v.toFixed(0)}`}
                          domain={['auto', 'auto']}
                        />
                        <Tooltip
                          contentStyle={{ backgroundColor: '#1a1b2e', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', fontSize: '11px' }}
                          labelStyle={{ color: '#9ca3af' }}
                          formatter={(value: any, name: string) => [`$${Number(value).toFixed(2)}`, name === 'with_sma200' ? 'SMA200 ON' : 'SMA200 OFF']}
                        />
                        <Legend
                          formatter={(value: string) => value === 'with_sma200' ? 'SMA200 ON' : 'SMA200 OFF'}
                          wrapperStyle={{ fontSize: '11px' }}
                        />
                        <Line type="monotone" dataKey="with_sma200" stroke="#34d399" strokeWidth={2} dot={false} />
                        <Line type="monotone" dataKey="without_sma200" stroke="#fb923c" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </>
          )}

          {/* Empty state */}
          {!loading && !result && !compareResult && (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
              <BarChart3 className="w-12 h-12 text-gray-700" />
              <p className="text-sm text-gray-500">配置参数后点击"运行回测"</p>
              <p className="text-[10px] text-gray-600">将使用当前观察列表中的股票进行模拟交易</p>
            </div>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
