import { motion } from 'framer-motion';
import { TrendingUp, AlertTriangle, Target, ChevronRight } from 'lucide-react';
import type { AIAnalysis } from '../types';
import { SIGNAL_CONFIG } from '../types';
import { formatPrice } from '../utils/formatters';
import { useL } from '../hooks/useL';

interface Props {
  analysis: AIAnalysis;
  currentPrice: number;
}

export function AIAnalysisCard({ analysis, currentPrice }: Props) {
  const cfg = SIGNAL_CONFIG[analysis.signal] || SIGNAL_CONFIG.unknown;
  const { L } = useL();
  const provider = analysis.ai_provider ? analysis.ai_provider.charAt(0).toUpperCase() + analysis.ai_provider.slice(1) : null;

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className={`flex items-center justify-between gap-3 p-4 rounded-xl border ${cfg.bg} ${cfg.border}`}>
        <div className="flex items-center gap-3">
                    <div>
            <div className="flex items-center gap-2">
              <div className={`text-lg font-bold ${cfg.color}`}>{L(cfg.label, cfg.labelEn)}</div>
              {/* AI provider badge */}
              {analysis.ai_powered === true ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-green-900/60 text-green-300 border border-green-700/40">
                  {provider ? `${provider} AI` : L('AI 分析', 'AI analysis')}
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-yellow-900/60 text-yellow-300 border border-yellow-700/40">
                  {L('技术面规则（未配置 AI 密钥）', 'Rule-based (no AI key configured)')}
                </span>
              )}
            </div>
            <div className="text-sm text-gray-300 mt-0.5">{analysis.one_line_summary}</div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-xs text-gray-500 whitespace-nowrap">{L('AI 置信度', 'AI confidence')}</div>
          <div className={`text-3xl font-mono font-bold ${cfg.color}`}>{analysis.confidence}%</div>
          <div className="w-20 h-1.5 bg-white/10 rounded-full overflow-hidden mt-1 ml-auto">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${analysis.confidence}%` }}
              transition={{ duration: 1 }}
              className={`h-full rounded-full ${
                analysis.signal === 'bottom_fishing' ? 'bg-emerald-400' :
                analysis.signal === 'steady_uptrend' ? 'bg-blue-400' :
                analysis.signal === 'near_entry' ? 'bg-yellow-400' :
                'bg-red-400'
              }`}
            />
          </div>
        </div>
      </div>

      {/* Analysis sections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {[
          { label: L('技术面', 'Technical'), content: analysis.analysis?.technical },
          { label: L('基本面', 'Fundamental'), content: analysis.analysis?.fundamental },
          { label: L('情绪面', 'Sentiment'), content: analysis.analysis?.sentiment },
          { label: L('综合结论', 'Overall'), content: analysis.analysis?.overall },
        ].filter(({ content }) => !!content).map(({ label, content }) => (
          <div key={label} className="bg-white/3 rounded-xl p-3 border border-white/5">
            <div className="text-xs font-medium text-gray-400 mb-2">{label}</div>
            <p className="text-xs text-gray-300 leading-relaxed">{content}</p>
          </div>
        ))}
      </div>

      {/* Trading levels */}
      {analysis.trading && (
        <div className="bg-white/3 rounded-xl p-4 border border-white/5">
          <div className="text-xs font-medium text-gray-400 mb-3 flex items-center gap-1.5">
            <Target className="w-3.5 h-3.5" />
            {L('交易参考区间', 'Reference trading levels')}
          </div>
          <div className="grid grid-cols-5 gap-1 md:gap-2 text-center">
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500">{L('止损', 'Stop')}</div>
              <div className="text-sm font-mono text-red-400 font-semibold">{formatPrice(analysis.trading.stop_loss)}</div>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500">{L('买入区', 'Buy zone')}</div>
              <div className="text-sm font-mono text-emerald-400 font-semibold">{formatPrice(analysis.trading.buy_zone_low)}</div>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500">{L('现价', 'Now')}</div>
              <div className="text-sm font-mono text-white font-bold">{formatPrice(currentPrice)}</div>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500">{L('目标 1', 'Target 1')}</div>
              <div className="text-sm font-mono text-blue-400 font-semibold">{formatPrice(analysis.trading.target_price_1)}</div>
            </div>
            <div className="space-y-1">
              <div className="text-[10px] text-gray-500">{L('目标 2', 'Target 2')}</div>
              <div className="text-sm font-mono text-purple-400 font-semibold">{formatPrice(analysis.trading.target_price_2)}</div>
            </div>
          </div>
          {/* Price bar visualization */}
          <div className="mt-3 relative h-2 bg-white/10 rounded-full">
            {analysis.trading.stop_loss && analysis.trading.target_price_2 && (
              <>
                {[
                  { val: analysis.trading.stop_loss, color: 'bg-red-400' },
                  { val: analysis.trading.buy_zone_low, color: 'bg-emerald-400' },
                  { val: analysis.trading.buy_zone_high, color: 'bg-emerald-300' },
                  { val: currentPrice, color: 'bg-white' },
                  { val: analysis.trading.target_price_1, color: 'bg-blue-400' },
                  { val: analysis.trading.target_price_2, color: 'bg-purple-400' },
                ].filter(({ val }) => val != null).map(({ val, color }) => {
                  const low = analysis.trading.stop_loss!;
                  const high = analysis.trading.target_price_2!;
                  const pct = high > low ? ((val! - low) / (high - low)) * 100 : 50;
                  return (
                    <div
                      key={`${color}-${val}`}
                      className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-3 rounded-sm ${color}`}
                      style={{ left: `${Math.max(2, Math.min(98, pct))}%` }}
                    />
                  );
                })}
              </>
            )}
          </div>
          <div className="text-[10px] text-gray-500 mt-1.5 text-center">
            {L('持有周期', 'Time horizon')}: {analysis.trading.time_horizon || '—'}
          </div>
        </div>
      )}

      {/* Risk / Catalysts */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-red-500/5 rounded-xl p-3 border border-red-500/10">
          <div className="flex items-center gap-1.5 text-xs text-red-400 font-medium mb-2">
            <AlertTriangle className="w-3.5 h-3.5" />
            {L('风险因素', 'Risk factors')}
          </div>
          <ul className="space-y-1">
            {analysis.risk_factors?.map((r, i) => (
              <li key={i} className="text-xs text-gray-400 flex items-start gap-1.5">
                <ChevronRight className="w-3 h-3 mt-0.5 flex-shrink-0 text-red-500/50" />
                {r}
              </li>
            ))}
          </ul>
        </div>
        <div className="bg-emerald-500/5 rounded-xl p-3 border border-emerald-500/10">
          <div className="flex items-center gap-1.5 text-xs text-emerald-400 font-medium mb-2">
            <TrendingUp className="w-3.5 h-3.5" />
            {L('催化剂', 'Catalysts')}
          </div>
          <ul className="space-y-1">
            {analysis.catalysts?.map((c, i) => (
              <li key={i} className="text-xs text-gray-400 flex items-start gap-1.5">
                <ChevronRight className="w-3 h-3 mt-0.5 flex-shrink-0 text-emerald-500/50" />
                {c}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
