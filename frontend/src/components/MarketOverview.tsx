import { useMemo } from 'react';
import { AlertTriangle, CalendarClock, Gauge, Search, Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useStore } from '../store/store';
import { useL } from '../hooks/useL';
import { useFinanceColors } from '../utils/priceColor';
import { formatPct, formatPrice } from '../utils/formatters';
import { SIGNAL_CONFIG, SIGNAL_ORDER } from '../types';
import type { StockSummary } from '../types';
import { Sparkline } from './Sparkline';
import { SentimentPanel } from './SentimentPanel';
import { MacroPanel } from './MacroPanel';
import { MOD_KEY } from './Navbar';

interface Props {
  onSelectTicker: (ticker: string) => void;
}

const BUY_SIGNALS = new Set(['bottom_fishing', 'steady_uptrend', 'near_entry']);

function Card({ title, icon, right, children, className = '' }: { title: string; icon?: React.ReactNode; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`bg-white/3 border border-white/6 rounded-2xl p-4 ${className}`}>
      <header className="flex items-center justify-between mb-3">
        <h2 className="text-xs font-semibold text-gray-300 flex items-center gap-1.5">
          {icon}
          {title}
        </h2>
        {right}
      </header>
      {children}
    </section>
  );
}

function Stat({ label, value, sub, tone = 'text-white' }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: string }) {
  return (
    <div className="bg-white/3 border border-white/6 rounded-2xl px-4 py-3 min-w-0">
      <div className="text-[11px] text-gray-500 truncate">{label}</div>
      <div className={`text-xl md:text-2xl font-mono font-bold leading-tight mt-0.5 ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-gray-500 mt-0.5 truncate">{sub}</div>}
    </div>
  );
}

function Row({ stock, onClick, right }: { stock: StockSummary; onClick: () => void; right?: React.ReactNode }) {
  const { getColor, getHex } = useFinanceColors();
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-2 py-1.5 -mx-2 rounded-lg hover:bg-white/5 transition-colors text-left">
      <div className="w-14 flex-shrink-0">
        <div className="text-[13px] font-bold text-white leading-tight">{stock.ticker}</div>
      </div>
      <div className="flex-1 min-w-0 text-[11px] text-gray-500 truncate">{stock.company_name}</div>
      <Sparkline data={stock.spark} color={getHex(stock.change_pct)} width={56} height={20} className="hidden sm:block flex-shrink-0" />
      {right ?? (
        <div className="text-right flex-shrink-0 w-[72px]">
          <div className="text-xs font-mono text-gray-200 leading-tight">{formatPrice(stock.price)}</div>
          <div className={`text-[11px] font-mono leading-tight ${getColor(stock.change_pct)}`}>{formatPct(stock.change_pct)}</div>
        </div>
      )}
    </button>
  );
}

export function MarketOverview({ onSelectTicker }: Props) {
  const { L } = useL();
  const { getColor, heat, up, down } = useFinanceColors();
  const summaries = useStore((s) => s.summaries);
  const loaded = useStore((s) => s.summariesLoaded);

  const stats = useMemo(() => {
    const priced = summaries.filter((s) => s.change_pct != null);
    const advancers = priced.filter((s) => (s.change_pct ?? 0) > 0).length;
    const decliners = priced.filter((s) => (s.change_pct ?? 0) < 0).length;
    const avg = priced.length ? priced.reduce((a, s) => a + (s.change_pct ?? 0), 0) / priced.length : null;
    const bySignal: Record<string, number> = {};
    summaries.forEach((s) => (bySignal[s.signal] = (bySignal[s.signal] || 0) + 1));
    const byChange = [...priced].sort((a, b) => (b.change_pct ?? 0) - (a.change_pct ?? 0));
    return {
      priced: priced.length,
      advancers,
      decliners,
      avg,
      bySignal,
      buyCount: summaries.filter((s) => BUY_SIGNALS.has(s.signal)).length,
      opportunities: summaries
        .filter((s) => BUY_SIGNALS.has(s.signal))
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 5),
      danger: summaries.filter((s) => s.signal === 'danger_zone').sort((a, b) => b.confidence - a.confidence).slice(0, 4),
      gainers: byChange.filter((s) => (s.change_pct ?? 0) > 0).slice(0, 4),
      losers: byChange.filter((s) => (s.change_pct ?? 0) < 0).slice(-4).reverse(),
      earnings: summaries
        .filter((s) => s.earnings_days != null && s.earnings_days >= 0 && s.earnings_days <= 14)
        .sort((a, b) => a.earnings_days! - b.earnings_days!)
        .slice(0, 6),
      heat: [...priced].sort((a, b) => (b.change_pct ?? 0) - (a.change_pct ?? 0)),
      latest: Math.max(0, ...summaries.map((s) => s.updated_at ?? 0)),
    };
  }, [summaries]);

  const empty = summaries.length === 0;
  const breadth = stats.priced ? (stats.advancers / stats.priced) * 100 : 50;

  return (
    <div className="h-full overflow-y-auto custom-scrollbar">
      <div className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto">
        <header className="flex items-end justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-lg md:text-xl font-bold text-white">{L('市场总览', 'Market overview')}</h1>
            <p className="text-xs text-gray-500 mt-0.5">
              {empty
                ? L('AI 正在准备你的监控列表…', 'The AI is preparing your watchlist…')
                : L(`监控中 ${summaries.length} 只股票 · 每 60 秒自动刷新`, `Tracking ${summaries.length} stocks · refreshed every 60s`)}
              {stats.latest > 0 && (
                <span className="text-gray-600">
                  {' · '}
                  {L('数据时间 ', 'as of ')}
                  {new Date(stats.latest * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
          </div>
          <button
            onClick={() => useStore.getState().setShowPalette(true)}
            className="hidden md:flex items-center gap-2 text-xs text-gray-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg px-3 py-1.5 transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            {L('查找任意股票', 'Find any stock')}
            <kbd>{MOD_KEY} K</kbd>
          </button>
        </header>

        {!empty && summaries.every((x) => x.ai_powered === false) && (
          <div className="flex items-center gap-3 flex-wrap bg-yellow-500/5 border border-yellow-500/20 rounded-2xl px-4 py-2.5 text-xs text-yellow-100/90" role="status">
            <AlertTriangle className="w-4 h-4 text-yellow-400 flex-shrink-0" />
            <span className="flex-1 min-w-[200px]">
              {L(
                '尚未配置 AI 密钥 — 当前信号来自技术面规则，而非大模型分析。添加免费的 Groq 或 Gemini 密钥即可启用完整 AI 分析。',
                'No AI key configured — signals currently come from technical rules, not an LLM. Add a free Groq or Gemini key to enable full AI analysis.',
              )}
            </span>
            <button onClick={() => useStore.getState().setShowSettings(true)} className="px-3 py-1.5 rounded-lg bg-yellow-500/15 hover:bg-yellow-500/25 text-yellow-200 font-medium whitespace-nowrap">
              {L('去设置', 'Open settings')}
            </button>
          </div>
        )}

        {/* KPI strip */}
        {!loaded || empty ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="skeleton h-[78px] !rounded-2xl" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat
              label={L('平均涨跌幅', 'Average change')}
              value={formatPct(stats.avg)}
              tone={getColor(stats.avg)}
              sub={L(`基于 ${stats.priced} 只股票`, `Across ${stats.priced} stocks`)}
            />
            <div className="bg-white/3 border border-white/6 rounded-2xl px-4 py-3">
              <div className="text-[11px] text-gray-500">{L('涨跌家数', 'Advancers / decliners')}</div>
              <div className="text-xl md:text-2xl font-mono font-bold leading-tight mt-0.5">
                <span className={up.text}>{stats.advancers}</span>
                <span className="text-gray-600 mx-1.5">/</span>
                <span className={down.text}>{stats.decliners}</span>
              </div>
              <div className="flex h-1.5 rounded-full overflow-hidden mt-2 bg-white/5" aria-hidden>
                <div style={{ width: `${breadth}%`, background: up.hex }} />
                <div className="flex-1" style={{ background: down.hex, opacity: stats.decliners ? 1 : 0 }} />
              </div>
            </div>
            <Stat
              label={L('AI 买入类信号', 'AI buy-side signals')}
              value={stats.buyCount}
              tone="text-emerald-400"
              sub={L(`抄底 ${stats.bySignal.bottom_fishing || 0} · 上涨 ${stats.bySignal.steady_uptrend || 0} · 入场 ${stats.bySignal.near_entry || 0}`, `Dip ${stats.bySignal.bottom_fishing || 0} · Trend ${stats.bySignal.steady_uptrend || 0} · Entry ${stats.bySignal.near_entry || 0}`)}
            />
            <Stat
              label={L('危险区域', 'Danger zone')}
              value={stats.bySignal.danger_zone || 0}
              tone={stats.bySignal.danger_zone ? 'text-red-400' : 'text-gray-400'}
              sub={stats.earnings.length ? L(`${stats.earnings.length} 只两周内发财报`, `${stats.earnings.length} report earnings within 2 weeks`) : L('两周内无财报', 'No earnings within 2 weeks')}
            />
          </div>
        )}

        {/* Signal distribution */}
        {!empty && (
          <div className="bg-white/3 border border-white/6 rounded-2xl px-4 py-3">
            <div className="flex h-2 rounded-full overflow-hidden gap-px" role="img" aria-label={L('信号分布', 'Signal distribution')}>
              {SIGNAL_ORDER.filter((k) => stats.bySignal[k]).map((k) => (
                <div key={k} className={SIGNAL_CONFIG[k].bar} style={{ flex: stats.bySignal[k] }} />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
              {SIGNAL_ORDER.filter((k) => stats.bySignal[k]).map((k) => (
                <button
                  key={k}
                  onClick={() => {
                    useStore.getState().setActiveTab(k);
                    useStore.getState().setMobileView('stocks');
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-gray-400 hover:text-white transition-colors"
                  title={L('在列表中筛选该信号', 'Filter the list by this signal')}
                >
                  <span className={`w-2 h-2 rounded-full ${SIGNAL_CONFIG[k].bar}`} />
                  {L(SIGNAL_CONFIG[k].label, SIGNAL_CONFIG[k].labelEn)}
                  <span className="font-mono text-gray-500">{stats.bySignal[k]}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Heat map */}
        {!empty && (
          <Card
            title={L('涨跌热力图', 'Performance heat map')}
            icon={<Gauge className="w-3.5 h-3.5 text-blue-400" />}
            right={<span className="text-[10px] text-gray-600">{L('颜色越深，波动越大 · 点击查看个股', 'Deeper colour = bigger move · click to open')}</span>}
          >
            <div className="grid gap-1.5 grid-cols-[repeat(auto-fill,minmax(76px,1fr))]">
              {stats.heat.map((s) => (
                <button
                  key={s.ticker}
                  onClick={() => onSelectTicker(s.ticker)}
                  style={{ background: heat(s.change_pct) }}
                  title={`${s.company_name} · ${formatPrice(s.price)}`}
                  className="rounded-lg px-2 py-2 text-left border border-white/5 hover:border-white/30 hover:scale-[1.03] transition-all"
                >
                  <div className="text-xs font-bold text-white leading-tight">{s.ticker}</div>
                  <div className="text-[11px] font-mono text-white/85 leading-tight">{formatPct(s.change_pct)}</div>
                </button>
              ))}
            </div>
          </Card>
        )}

        {!empty && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title={L('AI 最看好的机会', 'Top AI opportunities')} icon={<Target className="w-3.5 h-3.5 text-emerald-400" />}>
              {stats.opportunities.length === 0 ? (
                <p className="text-xs text-gray-500 py-4 text-center">{L('当前没有买入类信号 — 耐心也是一种仓位。', 'No buy-side signals right now — patience is a position too.')}</p>
              ) : (
                <div className="space-y-0.5">
                  {stats.opportunities.map((s) => {
                    const cfg = SIGNAL_CONFIG[s.signal];
                    return (
                      <Row
                        key={s.ticker}
                        stock={s}
                        onClick={() => onSelectTicker(s.ticker)}
                        right={
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className={`text-[10px] px-1.5 py-0.5 rounded-md whitespace-nowrap ${cfg.bg} ${cfg.color}`}>{L(cfg.label, cfg.labelEn)}</span>
                            <span className={`text-xs font-mono font-semibold w-9 text-right ${cfg.color}`}>{s.confidence}%</span>
                          </div>
                        }
                      />
                    );
                  })}
                </div>
              )}
            </Card>

            <Card title={L('今日涨跌幅榜', "Today's movers")} icon={<TrendingUp className="w-3.5 h-3.5 text-blue-400" />}>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                <div>
                  <div className={`text-[10px] font-semibold mb-1 flex items-center gap-1 ${up.text}`}>
                    <TrendingUp className="w-3 h-3" /> {L('领涨', 'Gainers')}
                  </div>
                  {stats.gainers.length ? stats.gainers.map((s) => <Row key={s.ticker} stock={{ ...s, spark: undefined }} onClick={() => onSelectTicker(s.ticker)} />) : <p className="text-[11px] text-gray-600 py-2">—</p>}
                </div>
                <div>
                  <div className={`text-[10px] font-semibold mb-1 flex items-center gap-1 ${down.text}`}>
                    <TrendingDown className="w-3 h-3" /> {L('领跌', 'Losers')}
                  </div>
                  {stats.losers.length ? stats.losers.map((s) => <Row key={s.ticker} stock={{ ...s, spark: undefined }} onClick={() => onSelectTicker(s.ticker)} />) : <p className="text-[11px] text-gray-600 py-2">—</p>}
                </div>
              </div>
            </Card>

            {stats.danger.length > 0 && (
              <Card title={L('风险警示', 'Risk watch')} icon={<AlertTriangle className="w-3.5 h-3.5 text-red-400" />}>
                <div className="space-y-0.5">
                  {stats.danger.map((s) => (
                    <Row key={s.ticker} stock={s} onClick={() => onSelectTicker(s.ticker)} />
                  ))}
                </div>
              </Card>
            )}

            {stats.earnings.length > 0 && (
              <Card title={L('即将发布财报', 'Upcoming earnings')} icon={<CalendarClock className="w-3.5 h-3.5 text-yellow-400" />}>
                <div className="space-y-0.5">
                  {stats.earnings.map((s) => (
                    <Row
                      key={s.ticker}
                      stock={s}
                      onClick={() => onSelectTicker(s.ticker)}
                      right={
                        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full whitespace-nowrap ${s.earnings_days! <= 3 ? 'bg-red-500/10 text-red-300' : 'bg-yellow-500/10 text-yellow-300'}`}>
                          {s.earnings_days === 0 ? L('今天', 'Today') : L(`${s.earnings_days} 天后`, `in ${s.earnings_days}d`)}
                        </span>
                      }
                    />
                  ))}
                </div>
              </Card>
            )}
          </div>
        )}

        {/* Market-wide context */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <SentimentPanel />
          <MacroPanel />
        </div>

        <p className="text-[10px] text-gray-600 text-center pb-2 leading-relaxed">
          {L(
            'StockPilot AI 提供的信号与分析仅供研究参考，不构成投资建议。行情数据可能存在延迟。',
            'Signals and analysis from StockPilot AI are for research only and are not investment advice. Market data may be delayed.',
          )}
        </p>
      </div>
    </div>
  );
}
