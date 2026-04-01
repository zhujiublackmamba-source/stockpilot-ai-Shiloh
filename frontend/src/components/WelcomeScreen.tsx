import { motion } from 'framer-motion';
import { Activity, Zap, Brain, TrendingUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SentimentPanel } from './SentimentPanel';
import { MacroPanel } from './MacroPanel';

export function WelcomeScreen() {
  const { t } = useTranslation(['common', 'analysis']);

  return (
    <div className="flex-1 overflow-y-auto custom-scrollbar">
      <div className="p-4 md:p-6 space-y-4 md:space-y-6 max-w-5xl mx-auto">
        {/* Hero */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-3 py-4"
        >
          <div className="w-16 h-16 md:w-20 md:h-20 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center mx-auto">
            <Activity className="w-8 h-8 md:w-10 md:h-10 text-white" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-white mb-1">
              Stock<span className="text-blue-400">Pilot</span> <span className="text-purple-400">AI</span>
            </h1>
            <p className="text-gray-500 text-xs md:text-sm">
              {t('common:status.connected') === 'Connected'
                ? 'Intelligent Stock Analysis \u00b7 Real-Time Data \u00b7 AI-Driven Decisions'
                : '智能股票分析 · 实时数据 · AI驱动决策'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 md:gap-4 max-w-md mx-auto">
            {[
              { icon: Brain, label: t('analysis:aiAnalysis'), desc: 'Groq AI', color: 'text-purple-400' },
              { icon: Zap, label: t('common:status.connected') === 'Connected' ? 'Real-Time' : '实时数据', desc: '60s', color: 'text-yellow-400' },
              { icon: TrendingUp, label: t('common:status.connected') === 'Connected' ? 'Auto Trade' : '自动交易', desc: 'Robinhood', color: 'text-emerald-400' },
            ].map(({ icon: Icon, label, desc, color }) => (
              <div key={label} className="bg-white/3 rounded-xl p-2.5 md:p-3 border border-white/5 text-center">
                <Icon className={`w-5 h-5 md:w-6 md:h-6 mx-auto mb-1.5 ${color}`} />
                <div className="text-xs md:text-sm font-medium text-white">{label}</div>
                <div className="text-[10px] md:text-xs text-gray-500">{desc}</div>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Dashboard panels */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <SentimentPanel />
          <MacroPanel />
        </div>

        <p className="text-xs text-gray-600 text-center pb-4">
          {t('common:status.connected') === 'Connected'
            ? '\u2190 Select a stock from the left panel to start analysis'
            : '← 从左侧选择一只股票开始分析'}
        </p>
      </div>
    </div>
  );
}
