import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import { useStore } from '../store/store';
import { useL } from '../hooks/useL';
import { MOD_KEY } from './Navbar';

export function ShortcutsModal() {
  const { L } = useL();
  const close = () => useStore.getState().setShowShortcuts(false);

  const groups: Array<{ title: string; rows: Array<[string[], string]> }> = [
    {
      title: L('导航', 'Navigation'),
      rows: [
        [[`${MOD_KEY} K`, '/'], L('搜索股票 / 命令面板', 'Search stocks / command palette')],
        [['J', '↓'], L('下一只股票', 'Next stock')],
        [['K', '↑'], L('上一只股票', 'Previous stock')],
        [['Esc'], L('关闭弹窗 / 返回市场总览', 'Close dialog / back to overview')],
        [['1', '…', '6'], L('切换个股页签（总览、K线、指标、AI、新闻、视频）', 'Switch detail tab (Overview, Chart, Indicators, AI, News, Videos)')],
      ],
    },
    {
      title: L('操作', 'Actions'),
      rows: [
        [['R'], L('刷新当前股票', 'Refresh the current stock')],
        [['S'], L('固定 / 取消固定当前股票', 'Pin / unpin the current stock')],
        [['P'], L('打开 AI 模拟交易', 'Open AI paper trading')],
        [['B'], L('打开策略回测', 'Open backtest')],
        [[','], L('打开设置', 'Open settings')],
        [['?'], L('显示本帮助', 'Show this help')],
      ],
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={L('键盘快捷键', 'Keyboard shortcuts')}
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        className="w-full max-w-md bg-[#17181c] border border-white/10 rounded-2xl shadow-2xl p-5"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-semibold text-white">{L('键盘快捷键', 'Keyboard shortcuts')}</h2>
          <button onClick={close} aria-label={L('关闭', 'Close')} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-gray-600 mb-1.5">{g.title}</div>
              <dl className="space-y-1.5">
                {g.rows.map(([keys, label]) => (
                  <div key={label} className="flex items-center justify-between gap-4">
                    <dt className="text-xs text-gray-300">{label}</dt>
                    <dd className="flex items-center gap-1 flex-shrink-0">
                      {keys.map((k) => (k === '…' ? <span key={k} className="text-gray-600 text-xs">…</span> : <kbd key={k}>{k}</kbd>))}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </motion.div>
    </motion.div>
  );
}
