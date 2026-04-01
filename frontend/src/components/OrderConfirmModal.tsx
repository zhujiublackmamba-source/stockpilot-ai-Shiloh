import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle, X, AlertTriangle, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { useStore } from '../store/store';
import { formatPrice } from '../utils/formatters';

export function OrderConfirmModal() {
  const { showOrderConfirm, setShowOrderConfirm, pendingOrder, setPendingOrder, account } = useStore();
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ success: boolean; message: string } | null>(null);

  if (!pendingOrder) return null;

  const handleConfirm = async () => {
    setSubmitting(true);
    try {
      const price = pendingOrder.limit_price ||
        (account.holdings?.find(h => h.ticker === pendingOrder.ticker)?.current_price || 0);

      const res = await fetch('/api/trading/order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticker: pendingOrder.ticker,
          action: pendingOrder.action,
          quantity: pendingOrder.quantity,
          order_type: pendingOrder.order_type,
          limit_price: pendingOrder.limit_price,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setResult({ success: true, message: `订单成功提交！订单ID: ${data.order_id || 'N/A'}` });
      } else {
        setResult({ success: false, message: data.detail || '订单失败' });
      }
    } catch (e: any) {
      setResult({ success: false, message: e.message || '网络错误' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setShowOrderConfirm(false);
    setPendingOrder(null);
    setResult(null);
  };

  return (
    <AnimatePresence>
      {showOrderConfirm && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4"
          onClick={(e) => e.target === e.currentTarget && handleClose()}
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 20 }}
            className="bg-[#1a1b1e] border border-white/10 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
          >
            {result ? (
              <div className="text-center space-y-4">
                {result.success ? (
                  <CheckCircle className="w-16 h-16 text-emerald-400 mx-auto" />
                ) : (
                  <AlertTriangle className="w-16 h-16 text-red-400 mx-auto" />
                )}
                <div className={`text-lg font-semibold ${result.success ? 'text-emerald-400' : 'text-red-400'}`}>
                  {result.success ? '订单已提交' : '订单失败'}
                </div>
                <p className="text-sm text-gray-400">{result.message}</p>
                <button onClick={handleClose} className="w-full py-2.5 bg-white/10 hover:bg-white/15 rounded-xl text-sm text-white transition-colors">
                  关闭
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-lg font-bold text-white">确认订单</h3>
                  <button onClick={handleClose} className="text-gray-500 hover:text-white">
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="space-y-3 mb-6">
                  <div className={`text-center py-3 rounded-xl ${pendingOrder.action === 'BUY' ? 'bg-emerald-500/10' : 'bg-red-500/10'}`}>
                    <div className={`text-2xl font-bold ${pendingOrder.action === 'BUY' ? 'text-emerald-400' : 'text-red-400'}`}>
                      {pendingOrder.action === 'BUY' ? '买入' : '卖出'} {pendingOrder.ticker}
                    </div>
                  </div>

                  {[
                    { label: '数量', value: `${pendingOrder.quantity} 股` },
                    { label: '类型', value: pendingOrder.order_type === 'market' ? '市价单' : '限价单' },
                    ...(pendingOrder.limit_price ? [{ label: '限价', value: formatPrice(pendingOrder.limit_price) }] : []),
                  ].map(({ label, value }) => (
                    <div key={label} className="flex justify-between text-sm">
                      <span className="text-gray-500">{label}</span>
                      <span className="text-white font-mono">{value}</span>
                    </div>
                  ))}

                  <div className="pt-2 border-t border-white/5">
                    <div className="flex items-center gap-2 text-xs text-yellow-400/80 bg-yellow-500/5 rounded-lg p-2">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      市价单将以当前市场最优价格执行，成交价格可能与显示价格有偏差。
                    </div>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button onClick={handleClose} className="flex-1 py-2.5 bg-white/5 hover:bg-white/10 rounded-xl text-sm text-gray-400 transition-colors">
                    取消
                  </button>
                  <button
                    onClick={handleConfirm}
                    disabled={submitting}
                    className={`flex-1 py-2.5 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors ${
                      pendingOrder.action === 'BUY' ? 'bg-emerald-500 hover:bg-emerald-400' : 'bg-red-500 hover:bg-red-400'
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    {submitting ? '提交中...' : '确认执行'}
                  </button>
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
