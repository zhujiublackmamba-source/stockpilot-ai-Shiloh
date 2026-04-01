import { useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bot, TrendingUp, TrendingDown, DollarSign, Percent,
  Trophy, RefreshCw, Pause, Play, RotateCcw, X,
  Activity, Target, Zap, Shield, Edit2, Check, AlertTriangle,
  BarChart3, ChevronDown, ChevronUp
} from 'lucide-react';
import {
  LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine, ReferenceArea
} from 'recharts';
import { formatPrice, formatPct } from '../utils/formatters';
import { BacktestPanel } from './BacktestPanel';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PaperAccount {
  cash: number;
  position_value: number;
  total_value: number;
  true_baseline: number;
  pnl: number;
  pnl_pct: number;
  win_rate: number;
  total_trades: number;
  wins: number;
  losses: number;
  avg_win_pct: number;
  avg_loss_pct: number;
  r_ratio: number;
  kelly_pct: number;
  sharpe: number;
  max_drawdown: number;
  is_paused: boolean;
  market_state: string;
  vix: number | null;
  spy_1d_change: number | null;
  trading_mode: string;
  circuit_breaker_active: boolean;
  today_realized_loss: number;
  circuit_breaker_threshold: number;
}

interface PaperPosition {
  id: number;
  ticker: string;
  shares: number;
  avg_cost: number;
  current_price: number;
  market_value: number;
  pnl: number;
  pnl_pct: number;
  opened_at: number;
  entry_score: number | null;
  stop_price: number | null;
  trailing_stop: number | null;
  highest_price: number | null;
  partial_sold: boolean;
  entry_factors: string | null;
}

interface PaperTrade {
  id: number;
  ticker: string;
  action: 'buy' | 'sell' | 'partial_sell';
  shares: number;
  price: number;
  reason: string;
  timestamp: number;
  pnl_realized: number | null;
  pnl_net: number | null;
  entry_score: number | null;
}

interface EquityPoint {
  timestamp: number;
  total_value: number;
  is_capital_event: boolean;
  event_note: string | null;
}

interface Props {
  onClose: () => void;
  wsMessage?: { type: string; data: any } | null;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const marketStateConfig: Record<string, { label: string; color: string; bg: string }> = {
  BULL:    { label: '牛市', color: 'text-emerald-400', bg: 'bg-emerald-500/20' },
  NEUTRAL: { label: '震荡', color: 'text-yellow-400',  bg: 'bg-yellow-500/20'  },
  BEAR:    { label: '熊市', color: 'text-red-400',     bg: 'bg-red-500/20'     },
  PANIC:   { label: '恐慌', color: 'text-red-500',     bg: 'bg-red-600/30'     },
};

const marketStateLabelEn: Record<string, string> = {
  '牛市': 'Bull',
  '震荡': 'Neutral',
  '熊市': 'Bear',
  '恐慌': 'Panic',
};

function daysSince(ts: number) {
  return Math.floor((Date.now() / 1000 - ts) / 86400);
}

// ─── Tooltip helper ───────────────────────────────────────────────────────────

function Tip({ text }: { text: string }) {
  return (
    <span className="relative group/tip inline-flex items-center cursor-help ml-0.5">
      <span className="text-gray-600 text-[9px] select-none">❓</span>
      <span className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-44 bg-[#1a1b2e] border border-white/15 text-gray-300 text-[10px] leading-relaxed rounded-lg px-2.5 py-2 opacity-0 group-hover/tip:opacity-100 transition-opacity z-[80] pointer-events-none shadow-2xl whitespace-normal text-left">
        {text}
      </span>
    </span>
  );
}

// ─── Capital Modal ────────────────────────────────────────────────────────────

function CapitalModal({
  current,
  onClose,
  onSave,
}: {
  current: number;
  onClose: () => void;
  onSave: (amount: number, mode: string, reason: string) => Promise<void>;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');
  const [mode, setMode] = useState<'set' | 'add' | 'subtract'>('set');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    const v = parseFloat(amount);
    if (isNaN(v) || v <= 0) return;
    setSaving(true);
    try { await onSave(v, mode, reason); } finally { setSaving(false); }
  };

  const presets = mode === 'set'
    ? [100, 200, 500, 1000]
    : mode === 'add'
    ? [50, 100, 200, 500]
    : [50, 100];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/60 z-[70] flex items-center justify-center"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-[#141519] border border-white/10 rounded-2xl p-6 w-80 shadow-2xl"
      >
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-sm font-bold text-white flex items-center gap-2">
            <Edit2 className="w-4 h-4 text-purple-400" />
            {isZh ? '调整本金' : 'Adjust Capital'}
          </h3>
          <button onClick={onClose} className="text-gray-500 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-xs text-gray-500 mb-4">
          {isZh ? '当前账户总值:' : 'Current value:'} <span className="text-white font-mono font-semibold">{formatPrice(current)}</span>
        </div>

        {/* Mode tabs */}
        <div className="flex gap-1 mb-4 bg-white/5 rounded-lg p-1">
          {(['set', 'add', 'subtract'] as const).map((m) => (
            <button
              key={m}
              onClick={() => setMode(m)}
              className={`flex-1 py-1.5 rounded-md text-xs font-medium transition-colors ${
                mode === m ? 'bg-purple-500 text-white' : 'text-gray-400 hover:text-white'
              }`}
            >
              {m === 'set' ? (isZh ? '设置为' : 'Set To') : m === 'add' ? (isZh ? '注入' : 'Deposit') : (isZh ? '提取' : 'Withdraw')}
            </button>
          ))}
        </div>

        {/* Preset buttons */}
        <div className="flex gap-2 mb-3">
          {presets.map((p) => (
            <button
              key={p}
              onClick={() => setAmount(String(p))}
              className="flex-1 py-1 text-xs bg-white/5 hover:bg-white/10 text-gray-300 rounded-lg transition-colors"
            >
              ${p}
            </button>
          ))}
        </div>

        {/* Amount input */}
        <div className="relative mb-3">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 text-sm">$</span>
          <input
            type="number"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder={isZh ? '自定义金额' : 'Custom amount'}
            className="w-full bg-white/5 border border-white/10 rounded-lg pl-7 pr-3 py-2 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-purple-500/50"
          />
        </div>

        {/* Reason */}
        <input
          type="text"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={isZh ? '备注（可选）' : 'Note (optional)'}
          className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-purple-500/50 mb-4"
        />

        {mode === 'subtract' && (
          <div className="text-[10px] text-yellow-400/70 bg-yellow-500/10 rounded-lg px-3 py-2 mb-3 flex items-start gap-1.5">
            <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
            {isZh ? '如现金不足，系统将自动平仓以满足提取需求。' : 'If cash is insufficient, positions will be liquidated automatically.'}
          </div>
        )}

        <button
          onClick={handleSave}
          disabled={saving || !amount || parseFloat(amount) <= 0}
          className="w-full py-2 bg-purple-500 hover:bg-purple-600 disabled:bg-purple-500/30 disabled:text-white/30 text-white text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          {saving ? (
            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          ) : (
            <Check className="w-4 h-4" />
          )}
          {isZh ? '确认调整' : 'Confirm'}
        </button>
      </motion.div>
    </motion.div>
  );
}

// ─── Aggressive mode confirm modal ────────────────────────────────────────────

function AggressiveConfirmModal({
  onConfirm,
  onCancel,
}: {
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/70 z-[70] flex items-center justify-center"
      onClick={(e) => e.target === e.currentTarget && onCancel()}
    >
      <motion.div
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        className="bg-[#141519] border border-orange-500/30 rounded-2xl p-6 w-84 max-w-sm shadow-2xl"
      >
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-xl bg-orange-500/20 flex items-center justify-center text-xl">🔥</div>
          <div>
            <h3 className="text-sm font-bold text-white">{isZh ? '切换到激进模式' : 'Switch to Aggressive'}</h3>
            <p className="text-[10px] text-orange-400">{isZh ? '风险提示' : 'Risk Warning'}</p>
          </div>
        </div>
        <div className="text-xs text-gray-400 leading-relaxed mb-5 space-y-1.5">
          <p>{isZh ? '• 入场门槛降低（55分 vs 稳健65分），AI会更频繁买入' : '• Lower entry threshold (55 vs 65), AI buys more frequently'}</p>
          <p>{isZh ? '• 最多持仓12只股票（vs 稳健8只），分散但集中风险' : '• Up to 12 positions (vs 8), diversified but riskier'}</p>
          <p>{isZh ? '• 每笔仓位更大（Kelly×1.2），赚更多也亏更多' : '• Larger position size (Kelly x1.2), higher gains and losses'}</p>
          <p>{isZh ? '• 止损更宽（ATR×1.5），允许股票更大波动' : '• Wider stops (ATR x1.5), allows more volatility'}</p>
          <p className="text-orange-400 font-medium">{isZh ? '适合能接受较大亏损换取更高收益的用户。' : 'For users who accept larger losses for higher returns.'}</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2 text-sm text-gray-400 bg-white/5 hover:bg-white/10 rounded-lg transition-colors"
          >
            {isZh ? '取消' : 'Cancel'}
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 py-2 text-sm font-semibold text-white bg-orange-500 hover:bg-orange-600 rounded-lg transition-colors"
          >
            {isZh ? '🔥 切换激进' : '🔥 Switch'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

// ─── Custom Equity Tooltip ────────────────────────────────────────────────────

function EquityTooltip({ active, payload, label }: any) {
  if (!active || !payload?.[0]) return null;
  const d = payload[0].payload;
  return (
    <div className="bg-[#1a1b2e] border border-white/10 rounded-lg p-2.5 text-xs shadow-xl">
      <div className="text-gray-400 mb-1">{label}</div>
      <div className="text-white font-mono font-bold">{formatPrice(d.value)}</div>
      {d.is_capital_event && (
        <div className="text-purple-400 mt-1 flex items-center gap-1">
          <span>💰</span> {d.event_note}
        </div>
      )}
    </div>
  );
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────

export function PaperTradingDashboard({ onClose, wsMessage }: Props) {
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');
  const [account, setAccount] = useState<PaperAccount | null>(null);
  const [positions, setPositions] = useState<PaperPosition[]>([]);
  const [trades, setTrades] = useState<PaperTrade[]>([]);
  const [equity, setEquity] = useState<EquityPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [showCapitalModal, setShowCapitalModal] = useState(false);
  const [showAggressiveConfirm, setShowAggressiveConfirm] = useState(false);
  const [showBacktest, setShowBacktest] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [showPerformance, setShowPerformance] = useState(false);
  const [perfData, setPerfData] = useState<any>(null);
  const [perfLoading, setPerfLoading] = useState(false);
  const [advisorMode, setAdvisorMode] = useState<'advisor' | 'auto'>('advisor');
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [executing, setExecuting] = useState<string | null>(null); // ticker being executed

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4500);
  };

  const fetchAll = useCallback(async () => {
    try {
      const [acctRes, posRes, tradeRes, eqRes] = await Promise.all([
        fetch('/api/paper/account'),
        fetch('/api/paper/positions'),
        fetch('/api/paper/trades?limit=40'),
        fetch('/api/paper/equity'),
      ]);
      const [acct, pos, tr, eq] = await Promise.all([
        acctRes.json(), posRes.json(), tradeRes.json(), eqRes.json()
      ]);
      setAccount(acct);
      setPositions(pos.positions || []);
      setTrades(tr.trades || []);
      setEquity(eq.snapshots || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // WebSocket updates
  useEffect(() => {
    if (!wsMessage) return;
    if (wsMessage.type === 'paper_trade') {
      const t = wsMessage.data;
      const action = t.action === 'buy' ? (isZh ? '🤖 买入' : '🤖 Buy') : t.action === 'partial_sell' ? (isZh ? '💸 部分卖出' : '💸 Partial Sell') : (isZh ? '💰 卖出' : '💰 Sell');
      const pnlStr = t.pnl_realized != null ? ` | ${t.pnl_realized >= 0 ? '+' : ''}${formatPrice(t.pnl_realized)}` : '';
      const scoreStr = t.entry_score != null ? ` [${t.entry_score}${isZh ? '分' : 'pts'}]` : '';
      showToast(`${action} ${t.ticker}${scoreStr} @${formatPrice(t.price)}${pnlStr}`);
      fetchAll();
    }
    if (wsMessage.type === 'paper_account_update') {
      setAccount(wsMessage.data);
    }
  }, [wsMessage, fetchAll, isZh]);

  const handleTogglePause = async () => {
    await fetch('/api/paper/pause', { method: 'POST' });
    fetchAll();
  };

  const handleReset = async () => {
    if (!window.confirm(isZh ? '确认重置？将清空所有持仓和交易记录，重新分配 $200 虚拟资金。' : 'Confirm reset? All positions and trades will be cleared, $200 virtual capital will be re-allocated.')) return;
    setResetting(true);
    try {
      await fetch('/api/paper/reset', { method: 'POST' });
      await fetchAll();
      showToast(isZh ? '✅ 账户已重置，$200 虚拟资金已就绪' : '✅ Account reset, $200 virtual capital ready');
    } finally {
      setResetting(false);
    }
  };

  const handleCapitalSave = async (amount: number, mode: string, reason: string) => {
    await fetch('/api/paper/capital', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount, mode, reason }),
    });
    setShowCapitalModal(false);
    await fetchAll();
    const labels: Record<string, string> = isZh
      ? { set: '设置为', add: '注入', subtract: '提取' }
      : { set: 'Set to', add: 'Deposited', subtract: 'Withdrawn' };
    showToast(isZh
      ? `💰 本金${labels[mode]} ${formatPrice(amount)} 已${mode === 'set' ? '设置' : '完成'}`
      : `💰 Capital ${labels[mode]} ${formatPrice(amount)} ${mode === 'set' ? 'set' : 'done'}`
    );
  };

  const fetchPerformance = useCallback(async () => {
    setPerfLoading(true);
    try {
      const res = await fetch('/api/paper/performance');
      const data = await res.json();
      setPerfData(data);
    } catch (e) {
      // ignore
    } finally {
      setPerfLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showPerformance && !perfData) {
      fetchPerformance();
    }
  }, [showPerformance, perfData, fetchPerformance]);

  // Advisor mode
  const fetchAdvisorMode = useCallback(async () => {
    try {
      const res = await fetch('/api/advisor/mode');
      const data = await res.json();
      setAdvisorMode(data.mode || 'advisor');
    } catch { /* ignore */ }
  }, []);

  const fetchRecommendations = useCallback(async () => {
    setRecsLoading(true);
    try {
      const res = await fetch('/api/advisor/recommendations');
      const data = await res.json();
      setRecommendations(data.recommendations || []);
    } catch { /* ignore */ }
    finally { setRecsLoading(false); }
  }, []);

  useEffect(() => { fetchAdvisorMode(); }, [fetchAdvisorMode]);

  useEffect(() => {
    if (advisorMode === 'advisor') {
      fetchRecommendations();
      const interval = setInterval(fetchRecommendations, 30000);
      return () => clearInterval(interval);
    }
  }, [advisorMode, fetchRecommendations]);

  const handleAdvisorModeSwitch = async (mode: 'advisor' | 'auto') => {
    await fetch('/api/advisor/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    setAdvisorMode(mode);
    showToast(mode === 'advisor'
      ? (isZh ? '🧠 已切换到顾问模式（AI推荐，你确认）' : '🧠 Switched to Advisor mode (AI recommends, you confirm)')
      : (isZh ? '🤖 已切换到全自动模式' : '🤖 Switched to Auto mode')
    );
  };

  const handleExecuteRec = async (ticker: string, action: string, amount: number = 500) => {
    setExecuting(ticker);
    try {
      const res = await fetch('/api/advisor/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, action, amount }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast(isZh
          ? `✅ ${action === 'buy' ? '买入' : '卖出'} ${ticker} 已执行`
          : `✅ ${action === 'buy' ? 'Buy' : 'Sell'} ${ticker} executed`
        );
        fetchRecommendations();
        fetchAll();
      } else {
        showToast(`❌ ${data.detail || (isZh ? '执行失败' : 'Execution failed')}`);
      }
    } catch {
      showToast(isZh ? '❌ 网络错误' : '❌ Network error');
    } finally {
      setExecuting(null);
    }
  };

  const handleModeSwitch = (targetMode: string) => {
    if (targetMode === account?.trading_mode) return;
    if (targetMode === 'aggressive') {
      setShowAggressiveConfirm(true);
    } else {
      applyMode('conservative');
    }
  };

  const applyMode = async (mode: string) => {
    setShowAggressiveConfirm(false);
    await fetch('/api/paper/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    });
    await fetchAll();
    showToast(mode === 'aggressive'
      ? (isZh ? '🔥 已切换到激进模式' : '🔥 Switched to Aggressive mode')
      : (isZh ? '🛡️ 已切换到稳健模式' : '🛡️ Switched to Conservative mode')
    );
  };

  // Equity chart data
  const equityChartData = equity.map((e) => ({
    time: new Date(e.timestamp * 1000).toLocaleString(isZh ? 'zh-CN' : 'en-US', {
      month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'
    }),
    value: e.total_value,
    is_capital_event: e.is_capital_event,
    event_note: e.event_note,
  }));

  const capitalEvents = equityChartData.filter((d) => d.is_capital_event);
  const equityPeak = Math.max(...equityChartData.map((d) => d.value), 0);
  const baseline = account?.true_baseline ?? 200;

  const mktCfg = marketStateConfig[account?.market_state ?? 'NEUTRAL'] ?? marketStateConfig.NEUTRAL;

  // Today's summary
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayTs = todayStart.getTime() / 1000;
  const todayTrades = trades.filter((t) => t.timestamp >= todayTs);
  const todayBuys = todayTrades.filter((t) => t.action === 'buy').length;
  const todaySells = todayTrades.filter((t) => t.action !== 'buy').length;
  const todayNet = todayTrades.reduce((sum, t) => sum + (t.pnl_net ?? 0), 0);

  const currentMode = account?.trading_mode ?? 'conservative';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-3"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key="toast"
            initial={{ opacity: 0, y: -40, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-6 left-1/2 -translate-x-1/2 z-[60] bg-[#1a1b2e] border border-purple-500/30 text-white text-sm px-5 py-3 rounded-2xl shadow-2xl shadow-purple-500/10 flex items-center gap-2 max-w-sm"
          >
            <Bot className="w-4 h-4 text-purple-400 flex-shrink-0" />
            <span className="text-xs">{toast}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Capital modal */}
      <AnimatePresence>
        {showCapitalModal && (
          <CapitalModal
            current={account?.total_value ?? 200}
            onClose={() => setShowCapitalModal(false)}
            onSave={handleCapitalSave}
          />
        )}
      </AnimatePresence>

      {/* Aggressive confirm modal */}
      <AnimatePresence>
        {showAggressiveConfirm && (
          <AggressiveConfirmModal
            onConfirm={() => applyMode('aggressive')}
            onCancel={() => setShowAggressiveConfirm(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showBacktest && (
          <BacktestPanel onClose={() => setShowBacktest(false)} />
        )}
      </AnimatePresence>

      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        className="bg-[#0f1011] border border-white/10 rounded-2xl w-full max-w-6xl max-h-[94vh] md:max-h-[94vh] max-h-[100vh] flex flex-col shadow-2xl overflow-hidden"
      >
        {/* ── Circuit Breaker Banner ── */}
        {account?.circuit_breaker_active && (
          <div className="flex items-center justify-center gap-2 px-4 py-2 bg-red-500/20 border-b border-red-500/30 text-red-300 text-sm font-medium">
            <span>🛑</span>
            <span>{isZh ? `今日熔断中 · 已亏 $${Math.abs(account.today_realized_loss).toFixed(2)} · 明天自动恢复` : `Circuit breaker active · Lost $${Math.abs(account.today_realized_loss).toFixed(2)} · Resets tomorrow`}</span>
          </div>
        )}

        {/* ── Header ── */}
        <div className="flex flex-col md:flex-row md:items-center justify-between px-4 md:px-6 py-3 md:py-4 border-b border-white/5 bg-gradient-to-r from-blue-500/5 to-purple-500/5 flex-shrink-0 gap-2">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center">
              <Bot className="w-4 h-4 md:w-5 md:h-5 text-white" />
            </div>
            <div>
              <h2 className="text-sm md:text-base font-bold text-white">AI Paper Trading</h2>
              <p className="text-[10px] text-gray-500 hidden md:block">{isZh ? '机构级7因子选股 · 建议买入比例 · 最低保护价追踪 · 10层退出体系' : '7-factor stock selection · Kelly sizing · Stop-loss tracking · 10-layer exit system'}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 md:gap-2 flex-wrap">
            {/* Advisor/Auto mode toggle */}
            <div className="flex items-center bg-white/5 rounded-lg p-0.5 border border-white/10">
              <button
                onClick={() => handleAdvisorModeSwitch('advisor')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  advisorMode === 'advisor'
                    ? 'bg-cyan-500/30 text-cyan-300 border border-cyan-500/40'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {isZh ? '🧠 顾问' : '🧠 Advisor'}
              </button>
              <button
                onClick={() => handleAdvisorModeSwitch('auto')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  advisorMode === 'auto'
                    ? 'bg-green-500/30 text-green-300 border border-green-500/40'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {isZh ? '🤖 全自动' : '🤖 Auto'}
              </button>
            </div>

            {/* Conservative/Aggressive toggle */}
            <div className="flex items-center bg-white/5 rounded-lg p-0.5 border border-white/10">
              <button
                onClick={() => handleModeSwitch('conservative')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  currentMode === 'conservative'
                    ? 'bg-blue-500/30 text-blue-300 border border-blue-500/40'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {isZh ? '🛡️ 稳健' : '🛡️ Safe'}
              </button>
              <button
                onClick={() => handleModeSwitch('aggressive')}
                className={`flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-all ${
                  currentMode === 'aggressive'
                    ? 'bg-orange-500/30 text-orange-300 border border-orange-500/40'
                    : 'text-gray-500 hover:text-gray-300'
                }`}
              >
                {isZh ? '🔥 激进' : '🔥 Aggr'}
              </button>
            </div>

            {/* Market state badge */}
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${mktCfg.bg} ${mktCfg.color}`}>
              <Shield className="w-3 h-3" />
              {isZh ? mktCfg.label : (marketStateLabelEn[mktCfg.label] || mktCfg.label)}
              {account?.vix != null && <span className="text-[10px] opacity-70">VIX {account.vix.toFixed(1)}</span>}
            </div>
            <button
              onClick={() => setShowBacktest(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-500/10 text-purple-400 border border-purple-500/20 hover:bg-purple-500/20 transition-colors"
            >
              <Activity className="w-3.5 h-3.5" />
              {isZh ? '回测' : 'Backtest'}
            </button>
            <button
              onClick={handleTogglePause}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                account?.is_paused
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/30'
                  : 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 hover:bg-yellow-500/30'
              }`}
            >
              {account?.is_paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
              {account?.is_paused ? (isZh ? '恢复AI' : 'Resume') : (isZh ? '暂停AI' : 'Pause')}
            </button>
            <button
              onClick={handleReset}
              disabled={resetting}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-red-500/10 text-red-400 border border-red-500/20 hover:bg-red-500/20 transition-colors"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${resetting ? 'animate-spin' : ''}`} />
              {isZh ? '重置' : 'Reset'}
            </button>
            <button onClick={fetchAll} className="p-1.5 text-gray-500 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
            <button onClick={onClose} className="p-1.5 text-gray-500 hover:text-white hover:bg-white/10 rounded-lg transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-8 h-8 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
            </div>
          ) : (
            <>
              {/* ── 5-card stats row ── */}
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {/* 本金 */}
                <div className="bg-gradient-to-br from-slate-500/10 to-transparent rounded-xl p-4 border border-white/5 relative group">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-gray-500">{isZh ? '本金基准' : 'Baseline'}</span>
                    <button
                      onClick={() => setShowCapitalModal(true)}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded text-gray-600 hover:text-purple-400 hover:bg-purple-500/10 transition-all"
                      title={isZh ? '调整本金' : 'Adjust Capital'}
                    >
                      <Edit2 className="w-3 h-3" />
                    </button>
                  </div>
                  <div className="text-xl font-mono font-bold text-gray-200">{formatPrice(baseline)}</div>
                  <div className="text-[10px] text-gray-600 mt-0.5">{isZh ? '点击✏️调整' : 'Click ✏️ to adjust'}</div>
                </div>

                {/* 总资产 */}
                <div className="bg-gradient-to-br from-blue-500/10 to-transparent rounded-xl p-4 border border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-gray-500">{isZh ? '总资产' : 'Total Value'}</span>
                    <Activity className="w-4 h-4 text-blue-400" />
                  </div>
                  <div className="text-xl font-mono font-bold text-blue-400">{formatPrice(account?.total_value)}</div>
                  <div className="text-[10px] text-gray-500 mt-0.5">{isZh ? '持仓' : 'Positions'} {formatPrice(account?.position_value)}</div>
                </div>

                {/* 总盈亏 */}
                <div className={`bg-gradient-to-br ${(account?.pnl ?? 0) >= 0 ? 'from-emerald-500/10' : 'from-red-500/10'} to-transparent rounded-xl p-4 border border-white/5`}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-gray-500">{isZh ? '总盈亏' : 'Total P&L'}</span>
                    {(account?.pnl ?? 0) >= 0
                      ? <TrendingUp className="w-4 h-4 text-emerald-400" />
                      : <TrendingDown className="w-4 h-4 text-red-400" />
                    }
                  </div>
                  <div className={`text-xl font-mono font-bold ${(account?.pnl ?? 0) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {(account?.pnl ?? 0) >= 0 ? '+' : ''}{formatPrice(account?.pnl)}
                  </div>
                  <div className={`text-[10px] mt-0.5 ${(account?.pnl ?? 0) >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                    {formatPct(account?.pnl_pct)}
                  </div>
                </div>

                {/* 胜率 */}
                <div className="bg-gradient-to-br from-yellow-500/10 to-transparent rounded-xl p-4 border border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-gray-500">{isZh ? '胜率' : 'Win Rate'}</span>
                    <Trophy className="w-4 h-4 text-yellow-400" />
                  </div>
                  <div className="text-xl font-mono font-bold text-yellow-400">
                    {account?.win_rate?.toFixed(0) ?? 0}%
                  </div>
                  <div className="text-[10px] text-gray-500 mt-0.5">
                    {isZh
                      ? `${account?.wins ?? 0}胜 / ${account?.losses ?? 0}败 / ${account?.total_trades ?? 0}笔`
                      : `${account?.wins ?? 0}W / ${account?.losses ?? 0}L / ${account?.total_trades ?? 0} trades`
                    }
                  </div>
                </div>

                {/* 现金 */}
                <div className="bg-gradient-to-br from-purple-500/10 to-transparent rounded-xl p-4 border border-white/5">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-gray-500">{isZh ? '可用现金' : 'Cash'}</span>
                    <DollarSign className="w-4 h-4 text-purple-400" />
                  </div>
                  <div className="text-xl font-mono font-bold text-purple-400">{formatPrice(account?.cash)}</div>
                  <div className="text-[10px] text-gray-500 mt-0.5">
                    {account?.total_value ? ((account.cash / account.total_value) * 100).toFixed(1) : 0}% {isZh ? '仓位空间' : 'capacity'}
                  </div>
                </div>
              </div>

              {/* ── Strategy stats panel ── */}
              <div className="grid grid-cols-4 gap-3">
                <div className="bg-white/3 rounded-xl border border-white/5 p-3">
                  <div className="text-[10px] text-gray-500 mb-1 flex items-center gap-1">
                    <Zap className="w-3 h-3 text-blue-400" />
                    {isZh ? '建议买入比例' : 'Kelly Size'}
                    <Tip text={isZh ? 'Kelly公式算出的最优仓位比例。比如20%意味着AI建议每次用总资金的20%买入一只股票。' : 'Optimal position size from Kelly formula. E.g. 20% means AI suggests using 20% of total capital per trade.'} />
                  </div>
                  <div className="text-lg font-mono font-bold text-blue-400">
                    {account?.kelly_pct?.toFixed(1) ?? '—'}%
                  </div>
                  <div className="text-[10px] text-gray-600">{isZh ? '当前建议仓位' : 'Suggested position'}</div>
                </div>
                <div className="bg-white/3 rounded-xl border border-white/5 p-3">
                  <div className="text-[10px] text-gray-500 mb-1 flex items-center gap-1">
                    <Target className="w-3 h-3 text-orange-400" />
                    {isZh ? 'R:R 盈亏比' : 'R:R Ratio'}
                    <Tip text={isZh ? '平均每笔盈利 ÷ 平均每笔亏损。2.0意味着平均赚2块才亏1块，数字越大越好。' : 'Avg win / avg loss. 2.0 means you earn $2 for every $1 lost. Higher is better.'} />
                  </div>
                  <div className="text-lg font-mono font-bold text-orange-400">
                    {account?.r_ratio != null ? account.r_ratio.toFixed(2) : '—'}
                  </div>
                  <div className="text-[10px] text-gray-600">
                    {isZh
                      ? `均盈${account?.avg_win_pct?.toFixed(1) ?? 0}% / 均亏${account?.avg_loss_pct?.toFixed(1) ?? 0}%`
                      : `Avg win ${account?.avg_win_pct?.toFixed(1) ?? 0}% / Avg loss ${account?.avg_loss_pct?.toFixed(1) ?? 0}%`
                    }
                  </div>
                </div>
                <div className="bg-white/3 rounded-xl border border-white/5 p-3">
                  <div className="text-[10px] text-gray-500 mb-1 flex items-center gap-1">
                    <Activity className="w-3 h-3 text-emerald-400" />
                    {isZh ? '稳定性评分' : 'Sharpe Ratio'}
                    <Tip text={isZh ? '衡量收益是否稳定。1分以上=优秀（赚钱且稳）；0~1=一般；负数=整体亏损。' : 'Measures return stability. Above 1 = excellent; 0-1 = average; negative = losing.'} />
                  </div>
                  <div className={`text-lg font-mono font-bold ${(account?.sharpe ?? 0) >= 1 ? 'text-emerald-400' : (account?.sharpe ?? 0) >= 0 ? 'text-yellow-400' : 'text-red-400'}`}>
                    {account?.sharpe != null ? account.sharpe.toFixed(2) : '—'}
                  </div>
                  <div className="text-[10px] text-gray-600">
                    {(account?.sharpe ?? 0) >= 1
                      ? (isZh ? '优秀' : 'Excellent')
                      : (account?.sharpe ?? 0) >= 0.5
                        ? (isZh ? '良好' : 'Good')
                        : (account?.sharpe ?? 0) >= 0
                          ? (isZh ? '一般' : 'Average')
                          : (isZh ? '差' : 'Poor')
                    }
                  </div>
                </div>
                <div className="bg-white/3 rounded-xl border border-white/5 p-3">
                  <div className="text-[10px] text-gray-500 mb-1 flex items-center gap-1">
                    <TrendingDown className="w-3 h-3 text-red-400" />
                    {isZh ? '最大回撤' : 'Max Drawdown'}
                    <Tip text={isZh ? '账户从历史最高点下跌的最大幅度。比如-15%表示最惨时比最高点少了15%。' : 'Largest drop from peak. E.g. -15% means the worst decline was 15% from the high.'} />
                  </div>
                  <div className="text-lg font-mono font-bold text-red-400">
                    {account?.max_drawdown != null ? `-${Math.abs(account.max_drawdown).toFixed(1)}%` : '0%'}
                  </div>
                  <div className="text-[10px] text-gray-600">{isZh ? '历史峰谷差' : 'Peak to trough'}</div>
                </div>
              </div>

              {/* ── Advisor Recommendations ── */}
              {advisorMode === 'advisor' && (
                <div className="bg-gradient-to-br from-cyan-500/5 to-transparent rounded-xl border border-cyan-500/20 overflow-hidden">
                  <div className="px-4 py-3 border-b border-cyan-500/10 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <Zap className="w-4 h-4 text-cyan-400" />
                      {isZh ? 'AI推荐' : 'AI Recs'}
                      <span className="text-gray-600 font-normal text-xs">({recommendations.length}{isZh ? '条' : ''})</span>
                    </h3>
                    <button
                      onClick={fetchRecommendations}
                      className="text-gray-500 hover:text-cyan-400 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${recsLoading ? 'animate-spin' : ''}`} />
                    </button>
                  </div>
                  {recommendations.length === 0 ? (
                    <div className="py-6 text-center text-gray-600 text-sm">
                      {isZh ? '🧠 AI正在分析，推荐将在下次刷新后出现...' : '🧠 AI is analyzing, recommendations will appear on next refresh...'}
                    </div>
                  ) : (
                    <div className="divide-y divide-white/3">
                      {recommendations.map((rec, idx) => {
                        const actionMap: Record<string, { icon: string; label: string; color: string; bg: string; border: string }> = {
                          buy:  { icon: '📈', label: isZh ? '买入' : 'Buy',  color: 'text-emerald-400', bg: 'bg-emerald-500/10', border: 'border-emerald-500/30' },
                          sell: { icon: '📉', label: isZh ? '卖出' : 'Sell', color: 'text-red-400',     bg: 'bg-red-500/10',     border: 'border-red-500/30' },
                          hold: { icon: '📊', label: isZh ? '持有' : 'Hold', color: 'text-yellow-400',  bg: 'bg-yellow-500/10',  border: 'border-yellow-500/30' },
                        };
                        const actionConfig = actionMap[rec.action] || { icon: '📊', label: rec.action, color: 'text-gray-400', bg: 'bg-gray-500/10', border: 'border-gray-500/30' };

                        return (
                          <div key={`${rec.ticker}-${rec.action}-${idx}`} className="px-4 py-3 flex items-center justify-between hover:bg-white/3 transition-colors">
                            <div className="flex items-center gap-3 flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-white text-sm font-mono">{rec.ticker}</span>
                                <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-full ${actionConfig.bg} ${actionConfig.color} border ${actionConfig.border}`}>
                                  {actionConfig.icon} {actionConfig.label}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-[10px] text-gray-500">
                                <span className="font-mono">${rec.price?.toFixed(2)}</span>
                                <span>{isZh ? '置信度' : 'Conf'} <span className="text-white font-semibold">{rec.confidence}%</span></span>
                                {rec.score > 0 && <span>{isZh ? '评分' : 'Score'} <span className="text-cyan-400 font-semibold">{rec.score}</span></span>}
                              </div>
                              <div className="text-[10px] text-gray-500 truncate flex-1">{rec.reason}</div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0 ml-2">
                              {(rec.action === 'buy' || rec.action === 'sell') && (
                                <button
                                  onClick={() => handleExecuteRec(rec.ticker, rec.action)}
                                  disabled={executing === rec.ticker}
                                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                                    executing === rec.ticker
                                      ? 'bg-white/5 text-gray-500'
                                      : rec.action === 'buy'
                                        ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/30'
                                        : 'bg-red-500/20 text-red-400 border border-red-500/30 hover:bg-red-500/30'
                                  }`}
                                >
                                  {executing === rec.ticker ? (
                                    <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                  ) : (
                                    <Check className="w-3 h-3" />
                                  )}
                                  {isZh ? '执行' : 'Execute'}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* ── Positions ── */}
              <div className="bg-white/3 rounded-xl border border-white/5 overflow-hidden">
                <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-blue-400" />
                    {isZh ? '当前持仓' : 'Positions'}
                    <span className="text-gray-600 font-normal text-xs">({positions.length}/{currentMode === 'aggressive' ? 12 : 8})</span>
                    {account?.is_paused && (
                      <span className="text-yellow-400 bg-yellow-500/10 rounded px-1.5 py-0.5 text-[10px]">{isZh ? 'AI已暂停' : 'AI Paused'}</span>
                    )}
                  </h3>
                </div>
                {positions.length === 0 ? (
                  <div className="py-8 text-center text-gray-600 text-sm">
                    {account?.circuit_breaker_active
                      ? (isZh ? '今天AI亏了太多，已暂停买入保护本金 🛡️' : 'AI paused buying today due to excessive losses 🛡️')
                      : advisorMode === 'advisor'
                        ? (isZh ? '暂无持仓 · 顾问模式下请查看上方推荐并手动确认执行 🧠' : 'No positions · In Advisor mode, review recommendations above and confirm 🧠')
                        : (isZh
                            ? `暂无持仓 · AI正在等待7因子评分≥${currentMode === 'aggressive' ? 55 : 65}分的入场信号...`
                            : `No positions · AI waiting for 7-factor score >= ${currentMode === 'aggressive' ? 55 : 65}...`
                          )
                    }
                  </div>
                ) : (
                  <div className="divide-y divide-white/3">
                    {positions.map((pos) => {
                      const isUp = pos.pnl >= 0;
                      const days = daysSince(pos.opened_at);
                      const stopPct = pos.stop_price ? ((pos.current_price - pos.stop_price) / pos.current_price * 100) : null;
                      const trailPct = pos.trailing_stop ? ((pos.current_price - pos.trailing_stop) / pos.current_price * 100) : null;
                      const scoreColor = (pos.entry_score ?? 0) >= 80 ? 'text-emerald-400' : (pos.entry_score ?? 0) >= 65 ? 'text-yellow-400' : 'text-gray-400';

                      return (
                        <div key={pos.id} className="px-4 py-3">
                          <div className="flex items-center gap-4">
                            {/* Ticker + score */}
                            <div className="w-20">
                              <div className="font-bold text-sm text-white">{pos.ticker}</div>
                              <div className="text-[10px] text-gray-500">{pos.shares.toFixed(4)}{isZh ? '股' : ' shares'}</div>
                              {pos.entry_score != null && (
                                <div className={`text-[10px] font-mono font-semibold ${scoreColor}`}>
                                  {pos.entry_score}{isZh ? '分' : 'pts'}
                                </div>
                              )}
                            </div>

                            {/* Prices */}
                            <div className="flex items-center gap-4 text-xs font-mono flex-1">
                              <div>
                                <div className="text-gray-500 text-[10px]">{isZh ? '买入均价' : 'Avg Cost'}</div>
                                <div className="text-gray-300">{formatPrice(pos.avg_cost)}</div>
                              </div>
                              <div className="text-gray-700">→</div>
                              <div>
                                <div className="text-gray-500 text-[10px]">{isZh ? '现价' : 'Price'}</div>
                                <div className="text-white font-semibold">{formatPrice(pos.current_price)}</div>
                              </div>
                              <div>
                                <div className="text-gray-500 text-[10px]">{isZh ? '市值' : 'Value'}</div>
                                <div className="text-gray-300">{formatPrice(pos.market_value)}</div>
                              </div>
                              <div>
                                <div className="text-gray-500 text-[10px]">{isZh ? '持有天' : 'Days'}</div>
                                <div className={`${days >= 15 ? 'text-orange-400' : 'text-gray-400'}`}>{days}{isZh ? '天' : 'd'}</div>
                              </div>
                            </div>

                            {/* PnL */}
                            <div className={`text-right ${isUp ? 'text-emerald-400' : 'text-red-400'} w-20`}>
                              <div className="text-sm font-mono font-bold">
                                {isUp ? '+' : ''}{formatPrice(pos.pnl)}
                              </div>
                              <div className="text-xs">{formatPct(pos.pnl_pct)}</div>
                              {pos.partial_sold && (
                                <div className="text-[9px] text-yellow-400">{isZh ? '已部分卖出' : 'Partial sold'}</div>
                              )}
                            </div>
                          </div>

                          {/* Stop levels bar */}
                          {(pos.stop_price || pos.trailing_stop) && (
                            <div className="mt-2 ml-20 flex items-center gap-4 text-[10px]">
                              {pos.stop_price && (
                                <div className="flex items-center gap-1">
                                  <span className="text-red-500">{isZh ? '▼ 最低保护价' : '▼ Stop'}</span>
                                  <span className="text-red-400 font-mono">{formatPrice(pos.stop_price)}</span>
                                  {stopPct != null && <span className="text-gray-600">(-{stopPct.toFixed(1)}%)</span>}
                                  <Tip text={isZh ? '跌破这个价格AI会自动卖出止损，防止继续亏损。' : 'AI will auto-sell if price drops below this level to prevent further losses.'} />
                                </div>
                              )}
                              {pos.trailing_stop && (
                                <div className="flex items-center gap-1">
                                  <span className="text-orange-500">{isZh ? '▲ 锁定利润至' : '▲ Lock profit at'}</span>
                                  <span className="text-orange-400 font-mono">{formatPrice(pos.trailing_stop)}</span>
                                  {trailPct != null && <span className="text-gray-600">(-{trailPct.toFixed(1)}%)</span>}
                                  <Tip text={isZh ? '股价涨越高，这条线也跟着上移。跌到这里时卖出，锁住已赚的利润。' : 'This line rises as the stock climbs. Sells when price drops to this level, locking in profits.'} />
                                </div>
                              )}
                              {pos.highest_price && pos.highest_price > pos.avg_cost && (
                                <div className="flex items-center gap-1">
                                  <span className="text-emerald-600">{isZh ? '↑ 峰值' : '↑ Peak'}</span>
                                  <span className="text-emerald-500 font-mono">{formatPrice(pos.highest_price)}</span>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Score bar — renamed to AI信心 */}
                          {pos.entry_score != null && (
                            <div className="mt-2 ml-20">
                              <div className="flex items-center gap-2">
                                <div className="flex-1 h-1 bg-white/5 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all ${
                                      pos.entry_score >= 80 ? 'bg-emerald-400' :
                                      pos.entry_score >= 65 ? 'bg-yellow-400' : 'bg-gray-500'
                                    }`}
                                    style={{ width: `${Math.min(100, pos.entry_score)}%` }}
                                  />
                                </div>
                                <span className="text-[9px] text-gray-600 flex items-center gap-0.5">
                                  {isZh ? 'AI信心' : 'AI Score'} {pos.entry_score}/100
                                  <Tip text={isZh ? 'AI买入时的综合评分（7项指标加权）。80分以上=高度看好；65~80=一般看好；低于65=谨慎。' : 'Composite score at entry (7 weighted factors). 80+ = strong conviction; 65-80 = moderate; below 65 = cautious.'} />
                                </span>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* ── Today's summary bar ── */}
              <div className="bg-gradient-to-r from-blue-500/8 to-purple-500/8 rounded-xl border border-white/5 px-4 py-3 flex items-center gap-3">
                <span className="text-base">📊</span>
                <span className="text-xs text-gray-400">
                  {isZh ? (
                    <>
                      今天AI
                      {todayBuys > 0
                        ? <><span className="text-blue-400 font-semibold mx-0.5">买了{todayBuys}只</span></>
                        : <span className="text-gray-600 mx-0.5">没有买入</span>
                      }
                      {todaySells > 0 && <>
                        、<span className="text-yellow-400 font-semibold mx-0.5">卖了{todaySells}只</span>
                      </>}
                      {todayTrades.length === 0
                        ? '，没有任何操作'
                        : todayNet === 0
                        ? '，今日无已实现盈亏'
                        : <>，税后净{todayNet >= 0 ? <span className="text-emerald-400 font-semibold mx-0.5">赚了 {formatPrice(todayNet)}</span> : <span className="text-red-400 font-semibold mx-0.5">亏了 {formatPrice(Math.abs(todayNet))}</span>}</>
                      }
                    </>
                  ) : (
                    <>
                      Today AI
                      {todayBuys > 0
                        ? <><span className="text-blue-400 font-semibold mx-0.5"> bought {todayBuys}</span></>
                        : <span className="text-gray-600 mx-0.5"> no buys</span>
                      }
                      {todaySells > 0 && <>
                        , <span className="text-yellow-400 font-semibold mx-0.5">sold {todaySells}</span>
                      </>}
                      {todayTrades.length === 0
                        ? ', no activity'
                        : todayNet === 0
                        ? ', no realized P&L'
                        : <>, net {todayNet >= 0 ? <span className="text-emerald-400 font-semibold mx-0.5">+{formatPrice(todayNet)}</span> : <span className="text-red-400 font-semibold mx-0.5">-{formatPrice(Math.abs(todayNet))}</span>}</>
                      }
                    </>
                  )}
                </span>
                {todayTrades.length > 0 && (
                  <span className="ml-auto text-[10px] text-gray-600">{todayTrades.length}{isZh ? '笔交易' : ' trades'}</span>
                )}
              </div>

              {/* ── Equity curve + trades ── */}
              <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                {/* Equity curve (wider) */}
                <div className="col-span-1 md:col-span-3 bg-white/3 rounded-xl border border-white/5 p-4">
                  <h3 className="text-sm font-semibold text-white mb-1 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    {isZh ? '资产曲线' : 'Equity Curve'}
                    {capitalEvents.length > 0 && (
                      <span className="text-[10px] text-purple-400 bg-purple-500/10 px-1.5 py-0.5 rounded">
                        💰 {capitalEvents.length} {isZh ? '次本金调整' : ' capital adjustments'}
                      </span>
                    )}
                  </h3>
                  {equityChartData.length < 2 ? (
                    <div className="h-44 flex items-center justify-center text-gray-600 text-xs text-center">
                      {isZh ? '快照数据累积中...' : 'Accumulating snapshot data...'}<br />
                      <span className="text-[10px]">{isZh ? '每小时记录一次，交易时即时记录' : 'Recorded hourly and on each trade'}</span>
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height={176}>
                      <LineChart data={equityChartData} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                        <XAxis
                          dataKey="time"
                          tick={{ fontSize: 9, fill: '#4b5563' }}
                          tickLine={false}
                          axisLine={false}
                          interval="preserveStartEnd"
                        />
                        <YAxis
                          tick={{ fontSize: 9, fill: '#4b5563' }}
                          tickLine={false}
                          axisLine={false}
                          domain={['auto', 'auto']}
                          tickFormatter={(v) => `$${v.toFixed(0)}`}
                          width={42}
                        />
                        <Tooltip content={<EquityTooltip />} />
                        {/* Baseline reference */}
                        <ReferenceLine y={baseline} stroke="rgba(139,92,246,0.3)" strokeDasharray="4 4" label={{ value: isZh ? '本金' : 'Baseline', fill: '#7c3aed', fontSize: 9 }} />
                        {/* Capital event markers */}
                        {capitalEvents.map((ce, i) => (
                          <ReferenceLine
                            key={i}
                            x={ce.time}
                            stroke="rgba(139,92,246,0.5)"
                            strokeDasharray="2 2"
                          />
                        ))}
                        <Line
                          type="monotone"
                          dataKey="value"
                          stroke={(account?.pnl ?? 0) >= 0 ? '#10b981' : '#ef4444'}
                          strokeWidth={2}
                          isAnimationActive={false}
                          dot={(props: any) => {
                            const d = props.payload;
                            if (d.is_capital_event) {
                              return <circle key={props.key} cx={props.cx} cy={props.cy} r={4} fill="#a855f7" stroke="#0f1011" strokeWidth={2} />;
                            }
                            if (d.value === equityPeak && equityChartData.length > 3) {
                              return <circle key={props.key} cx={props.cx} cy={props.cy} r={3} fill="#10b981" stroke="#0f1011" strokeWidth={1.5} />;
                            }
                            return <g key={props.key} />;
                          }}
                          activeDot={{ r: 4, fill: '#60a5fa' }}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>

                {/* Trade history */}
                <div className="col-span-1 md:col-span-2 bg-white/3 rounded-xl border border-white/5 overflow-hidden flex flex-col">
                  <div className="px-4 py-3 border-b border-white/5 flex-shrink-0">
                    <h3 className="text-sm font-semibold text-white">{isZh ? '最近交易' : 'Recent Trades'}</h3>
                  </div>
                  {trades.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-gray-600 text-xs">{isZh ? '暂无交易记录' : 'No trades yet'}</div>
                  ) : (
                    <div className="overflow-y-auto flex-1 custom-scrollbar" style={{ maxHeight: '220px' }}>
                      {trades.map((trade) => {
                        const isBuy = trade.action === 'buy';
                        const isPartial = trade.action === 'partial_sell';
                        const isWin = trade.pnl_realized != null && trade.pnl_realized > 0;
                        return (
                          <div key={trade.id} className="px-3 py-2.5 border-b border-white/3 flex items-center gap-2.5">
                            <div className={`flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center text-[9px] ${
                              isBuy ? 'bg-blue-500/20' :
                              isPartial ? 'bg-yellow-500/20' :
                              isWin ? 'bg-emerald-500/20' : 'bg-red-500/20'
                            }`}>
                              {isBuy ? '📈' : isPartial ? '💸' : isWin ? '✅' : '🔴'}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1 text-[11px]">
                                <span className={`font-semibold ${isBuy ? 'text-blue-400' : isPartial ? 'text-yellow-400' : isWin ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {isBuy ? (isZh ? '买' : 'Buy') : isPartial ? (isZh ? '部卖' : 'P.Sell') : (isZh ? '卖' : 'Sell')}
                                </span>
                                <span className="font-bold text-white">{trade.ticker}</span>
                                <span className="text-gray-500">{trade.shares.toFixed(3)}{isZh ? '股' : ' shares'}</span>
                                <span className="text-gray-600 text-[10px]">@{formatPrice(trade.price)}</span>
                              </div>
                              <div className="text-[9px] text-gray-600 truncate">{trade.reason}</div>
                              {trade.entry_score != null && (
                                <div className="text-[9px] text-gray-700">{isZh ? 'AI信心' : 'AI Score'}: {trade.entry_score}</div>
                              )}
                            </div>
                            {/* PnL + net */}
                            {trade.pnl_realized != null && (
                              <div className="text-right flex-shrink-0">
                                <div className={`text-xs font-mono font-semibold ${trade.pnl_realized >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {trade.pnl_realized >= 0 ? '+' : ''}{formatPrice(trade.pnl_realized)}
                                </div>
                                {trade.pnl_net != null && (
                                  <div className="text-[9px] text-gray-500 flex items-center justify-end gap-0.5">
                                    {isZh ? '税后' : 'After tax'} {trade.pnl_net >= 0 ? '+' : ''}{formatPrice(trade.pnl_net)}
                                    <Tip text={isZh ? '扣除24%短期资本利得税后实际到手金额。亏损不征税。' : 'Net amount after 24% short-term capital gains tax. Losses are not taxed.'} />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* ── Performance Section (collapsible) ── */}
              <div className="bg-white/3 rounded-xl border border-white/5 overflow-hidden">
                <button
                  onClick={() => setShowPerformance(!showPerformance)}
                  className="w-full px-4 py-3 flex items-center justify-between hover:bg-white/3 transition-colors"
                >
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-purple-400" />
                    {isZh ? '策略表现' : 'Performance'}
                  </h3>
                  {showPerformance ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
                </button>
                <AnimatePresence>
                  {showPerformance && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden"
                    >
                      <div className="px-4 pb-4 border-t border-white/5 pt-3">
                        {perfLoading ? (
                          <div className="flex items-center justify-center py-6">
                            <div className="w-5 h-5 border-2 border-purple-500/30 border-t-purple-500 rounded-full animate-spin" />
                          </div>
                        ) : !perfData || perfData.total_trades === 0 ? (
                          <div className="text-center text-gray-600 text-xs py-6">
                            {perfData?.message || (isZh ? '暂无交易记录' : 'No trades yet')}
                          </div>
                        ) : (
                          <div className="space-y-4">
                            {/* Overall stats row */}
                            <div className="grid grid-cols-4 gap-3">
                              <div className="bg-white/3 rounded-lg p-3 text-center">
                                <div className="text-[10px] text-gray-500 mb-1">{isZh ? '总交易' : 'Total Trades'}</div>
                                <div className="text-lg font-mono font-bold text-white">{perfData.total_trades}</div>
                              </div>
                              <div className="bg-white/3 rounded-lg p-3 text-center">
                                <div className="text-[10px] text-gray-500 mb-1">{isZh ? '胜率' : 'Win Rate'}</div>
                                <div className={`text-lg font-mono font-bold ${perfData.win_rate >= 50 ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {perfData.win_rate}%
                                </div>
                              </div>
                              <div className="bg-white/3 rounded-lg p-3 text-center">
                                <div className="text-[10px] text-gray-500 mb-1">{isZh ? '总盈亏' : 'Total P&L'}</div>
                                <div className={`text-lg font-mono font-bold ${perfData.total_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                  {perfData.total_pnl >= 0 ? '+' : ''}{formatPrice(perfData.total_pnl)}
                                </div>
                              </div>
                              <div className="bg-white/3 rounded-lg p-3 text-center">
                                <div className="text-[10px] text-gray-500 mb-1">{isZh ? '均盈/均亏' : 'Avg Win/Loss'}</div>
                                <div className="text-xs font-mono">
                                  <span className="text-emerald-400">{formatPrice(perfData.avg_win)}</span>
                                  <span className="text-gray-600 mx-1">/</span>
                                  <span className="text-red-400">{formatPrice(perfData.avg_loss)}</span>
                                </div>
                              </div>
                            </div>

                            {/* Monthly PnL bars */}
                            {perfData.monthly_pnl && perfData.monthly_pnl.length > 0 && (
                              <div>
                                <div className="text-[10px] text-gray-500 mb-2">{isZh ? '月度盈亏' : 'Monthly P&L'}</div>
                                <div className="flex items-end gap-1 h-20">
                                  {(() => {
                                    const maxAbs = Math.max(...perfData.monthly_pnl.map((m: any) => Math.abs(m.pnl)), 0.01);
                                    return perfData.monthly_pnl.map((m: any) => {
                                      const pct = Math.abs(m.pnl) / maxAbs * 100;
                                      const isPos = m.pnl >= 0;
                                      return (
                                        <div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full relative group">
                                          <div className="absolute bottom-full mb-1 opacity-0 group-hover:opacity-100 transition-opacity bg-[#1a1b2e] border border-white/10 rounded px-2 py-1 text-[9px] text-white whitespace-nowrap z-10">
                                            {m.month}: {m.pnl >= 0 ? '+' : ''}{formatPrice(m.pnl)}
                                          </div>
                                          <div
                                            className={`w-full rounded-t ${isPos ? 'bg-emerald-500/60' : 'bg-red-500/60'}`}
                                            style={{ height: `${Math.max(pct, 4)}%` }}
                                          />
                                          <div className="text-[8px] text-gray-600 mt-1 truncate w-full text-center">{m.month.slice(5)}</div>
                                        </div>
                                      );
                                    });
                                  })()}
                                </div>
                              </div>
                            )}

                            {/* Best / worst tickers */}
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <div className="text-[10px] text-gray-500 mb-2">{isZh ? '表现最好' : 'Best Performers'}</div>
                                <div className="space-y-1">
                                  {(perfData.best_tickers || []).map((t: any) => (
                                    <div key={t.ticker} className="flex items-center justify-between text-xs bg-white/3 rounded-lg px-2.5 py-1.5">
                                      <span className="font-bold text-white">{t.ticker}</span>
                                      <div className="flex items-center gap-2">
                                        <span className="text-gray-500">{t.win_rate}%</span>
                                        <span className={`font-mono font-semibold ${t.total_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                          {t.total_pnl >= 0 ? '+' : ''}{formatPrice(t.total_pnl)}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                              <div>
                                <div className="text-[10px] text-gray-500 mb-2">{isZh ? '表现最差' : 'Worst Performers'}</div>
                                <div className="space-y-1">
                                  {(perfData.worst_tickers || []).map((t: any) => (
                                    <div key={t.ticker} className="flex items-center justify-between text-xs bg-white/3 rounded-lg px-2.5 py-1.5">
                                      <span className="font-bold text-white">{t.ticker}</span>
                                      <div className="flex items-center gap-2">
                                        <span className="text-gray-500">{t.win_rate}%</span>
                                        <span className={`font-mono font-semibold ${t.total_pnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                                          {t.total_pnl >= 0 ? '+' : ''}{formatPrice(t.total_pnl)}
                                        </span>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
