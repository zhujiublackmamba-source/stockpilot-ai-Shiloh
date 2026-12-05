import { useEffect, useState } from 'react';
import { Bot, LogIn, ShoppingCart } from 'lucide-react';
import { useStore } from '../store/store';
import { formatPrice } from '../utils/formatters';
import { useL } from '../hooks/useL';
import type { AIAnalysis } from '../types';

interface Props {
  ticker: string;
  price: number;
  analysis: AIAnalysis;
}

/**
 * Order bar docked under the stock detail.
 * Not connected → one slim line (AI reference levels + how to trade) so the content keeps the space.
 * Connected → the live Robinhood order ticket; every order still goes through the confirm dialog.
 */
export function TradingPanel({ ticker, price, analysis }: Props) {
  const { L } = useL();
  const account = useStore((s) => s.account);
  const tradingParams = useStore((s) => s.tradingParams);
  const { setPendingOrder, setShowOrderConfirm, setShowLogin, setShowPaperDashboard } = useStore.getState();
  const [action, setAction] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState(price.toFixed(2));

  // A new ticker starts from a clean ticket.
  useEffect(() => {
    setQuantity('1');
    setOrderType('market');
    setLimitPrice(price.toFixed(2));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticker]);

  const tr = analysis.trading;
  const qty = parseFloat(quantity) || 0;
  const unit = orderType === 'market' ? price : parseFloat(limitPrice) || price;
  const totalCost = qty * unit;
  const maxSize = parseFloat(tradingParams.max_position_size) || Infinity;
  const exceedsLimit = action === 'BUY' && totalCost > maxSize;
  const exceedsCash = action === 'BUY' && account.buying_power != null && totalCost > account.buying_power;
  const holding = account.holdings?.find((h) => h.ticker === ticker);
  const exceedsHolding = action === 'SELL' && qty > (holding?.quantity ?? 0);
  const blocked = !qty || exceedsLimit || exceedsCash || exceedsHolding;
  const warning = exceedsLimit
    ? L(`超过单笔上限 ${formatPrice(maxSize)}`, `Above your ${formatPrice(maxSize)} per-order limit`)
    : exceedsCash
      ? L('超过可用购买力', 'Exceeds buying power')
      : exceedsHolding
        ? L(`持仓不足（持有 ${holding?.quantity ?? 0} 股）`, `Not enough shares (you hold ${holding?.quantity ?? 0})`)
        : null;

  if (!account.connected) {
    return (
      <div className="flex-shrink-0 bg-dark-100 border-t border-white/5 px-4 py-2 flex items-center gap-x-4 gap-y-1.5 flex-wrap text-xs">
        {tr && (tr.buy_zone_low != null || tr.stop_loss != null) && (
          <div className="hidden md:flex items-center gap-x-3 gap-y-1 flex-wrap font-mono text-[11px] text-gray-400">
            <span className="font-sans text-gray-500">{L('AI 参考', 'AI reference')}</span>
            {tr.buy_zone_low != null && <span>{L('买入区', 'Buy')} <span className="text-emerald-400">{formatPrice(tr.buy_zone_low)}–{formatPrice(tr.buy_zone_high)}</span></span>}
            {tr.stop_loss != null && <span>{L('止损', 'Stop')} <span className="text-red-400">{formatPrice(tr.stop_loss)}</span></span>}
            {tr.target_price_1 != null && <span>{L('目标', 'Target')} <span className="text-blue-400">{formatPrice(tr.target_price_1)}</span></span>}
          </div>
        )}
        <div className="flex items-center gap-2 ml-auto max-md:w-full max-md:[&>button]:flex-1 max-md:[&>button]:justify-center">
          <button onClick={() => setShowPaperDashboard(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-purple-300 bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/20 transition-colors">
            <Bot className="w-3.5 h-3.5" /> {L('模拟盘', 'Paper trading')}
          </button>
          <button onClick={() => setShowLogin(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-gray-300 bg-white/5 hover:bg-white/10 transition-colors">
            <LogIn className="w-3.5 h-3.5" /> {L('连接 Robinhood 下单', 'Connect Robinhood to trade')}
          </button>
        </div>
      </div>
    );
  }

  const submit = () => {
    if (blocked) return;
    setPendingOrder({ ticker, action, quantity: qty, order_type: orderType, limit_price: orderType === 'limit' ? parseFloat(limitPrice) : undefined });
    setShowOrderConfirm(true);
  };

  const field = 'bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs font-mono text-white focus:border-blue-500/50';
  const seg = (on: boolean, onCls = 'bg-white/10 text-white') => `px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${on ? onCls : 'text-gray-500 hover:text-gray-300'}`;

  return (
    <form
      className="flex-shrink-0 bg-dark-100 border-t border-white/5 px-4 py-2.5 flex items-center gap-x-3 gap-y-2 flex-wrap"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex bg-white/5 rounded-lg p-0.5" role="radiogroup" aria-label={L('方向', 'Side')}>
        <button type="button" role="radio" aria-checked={action === 'BUY'} onClick={() => setAction('BUY')} className={seg(action === 'BUY', 'bg-emerald-500 text-white')}>{L('买入', 'Buy')}</button>
        <button type="button" role="radio" aria-checked={action === 'SELL'} onClick={() => setAction('SELL')} className={seg(action === 'SELL', 'bg-red-500 text-white')}>{L('卖出', 'Sell')}</button>
      </div>

      <label className="flex items-center gap-1.5 text-xs text-gray-500">
        {L('数量', 'Qty')}
        <input type="number" inputMode="decimal" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} className={`${field} w-20 text-center`} />
      </label>

      <div className="flex bg-white/5 rounded-lg p-0.5" role="radiogroup" aria-label={L('订单类型', 'Order type')}>
        <button type="button" role="radio" aria-checked={orderType === 'market'} onClick={() => setOrderType('market')} className={seg(orderType === 'market')}>{L('市价', 'Market')}</button>
        <button type="button" role="radio" aria-checked={orderType === 'limit'} onClick={() => setOrderType('limit')} className={seg(orderType === 'limit')}>{L('限价', 'Limit')}</button>
      </div>

      {orderType === 'limit' && (
        <>
          <input type="number" inputMode="decimal" min="0" step="0.01" value={limitPrice} onChange={(e) => setLimitPrice(e.target.value)} aria-label={L('限价', 'Limit price')} className={`${field} w-24`} />
          {action === 'BUY' && tr?.buy_zone_high != null && (
            <button type="button" onClick={() => setLimitPrice(tr.buy_zone_high!.toFixed(2))} className="text-[11px] text-emerald-400 hover:text-emerald-300" title={L('使用 AI 买入区上沿作为限价', 'Use the top of the AI buy zone as the limit')}>
              {L('用 AI 买入价', 'Use AI buy price')}
            </button>
          )}
        </>
      )}

      <div className="text-xs font-mono text-gray-400">
        ≈ <span className={warning ? 'text-red-400' : 'text-gray-200'}>{formatPrice(totalCost)}</span>
        {warning && <span className="ml-2 font-sans text-[11px] text-red-400" role="alert">{warning}</span>}
      </div>

      <div className="flex items-center gap-3 ml-auto">
        {account.buying_power != null && <span className="text-[11px] text-gray-500">{L('购买力', 'Buying power')} <span className="font-mono text-gray-300">{formatPrice(account.buying_power)}</span></span>}
        <button
          type="submit"
          disabled={blocked}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${action === 'BUY' ? 'bg-emerald-500 hover:bg-emerald-400' : 'bg-red-500 hover:bg-red-400'}`}
        >
          <ShoppingCart className="w-3.5 h-3.5" />
          {action === 'BUY' ? L('买入', 'Buy') : L('卖出', 'Sell')} {ticker}
        </button>
      </div>
    </form>
  );
}
