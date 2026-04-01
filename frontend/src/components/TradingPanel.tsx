import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShoppingCart, TrendingDown, Zap, AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../store/store';
import { formatPrice } from '../utils/formatters';
import type { AIAnalysis } from '../types';

interface Props {
  ticker: string;
  price: number;
  analysis: AIAnalysis;
}

export function TradingPanel({ ticker, price, analysis }: Props) {
  const { account, tradingParams, setPendingOrder, setShowOrderConfirm } = useStore();
  const { i18n } = useTranslation();
  const isZh = i18n.language?.startsWith('zh');
  const [action, setAction] = useState<'BUY' | 'SELL'>('BUY');
  const [quantity, setQuantity] = useState('1');
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitPrice, setLimitPrice] = useState(price.toFixed(2));
  const [isAuto, setIsAuto] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const totalCost = (parseFloat(quantity) || 0) * (orderType === 'market' ? price : parseFloat(limitPrice) || price);
  const maxSize = parseFloat(tradingParams.max_position_size);
  const exceedsLimit = action === 'BUY' && totalCost > maxSize;

  const handleSubmit = () => {
    if (!account.connected) return;
    setPendingOrder({
      ticker,
      action,
      quantity: parseFloat(quantity) || 0,
      order_type: orderType,
      limit_price: orderType === 'limit' ? parseFloat(limitPrice) : undefined,
    });
    setShowOrderConfirm(true);
  };

  const autoTradeEnabled = tradingParams.auto_trade_enabled === 'true';

  return (
    <div className="bg-dark-100 border-t border-white/5 p-3">
      <div className="flex items-start gap-4">
        {/* Order form */}
        <div className="flex-1 flex items-center gap-2 flex-wrap">
          {/* BUY/SELL toggle */}
          <div className="flex bg-white/5 rounded-lg p-0.5">
            <button
              onClick={() => setAction('BUY')}
              className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
                action === 'BUY' ? 'bg-emerald-500 text-white' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {isZh ? '买入' : 'Buy'}
            </button>
            <button
              onClick={() => setAction('SELL')}
              className={`px-3 py-1.5 rounded text-xs font-semibold transition-colors ${
                action === 'SELL' ? 'bg-red-500 text-white' : 'text-gray-500 hover:text-gray-300'
              }`}
            >
              {isZh ? '卖出' : 'Sell'}
            </button>
          </div>

          {/* Ticker display */}
          <div className="flex items-center gap-1 bg-white/5 rounded-lg px-3 py-1.5">
            <span className="text-sm font-bold text-white">{ticker}</span>
            <span className="text-xs text-gray-400">{formatPrice(price)}</span>
          </div>

          {/* Quantity */}
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-gray-500">{isZh ? '数量' : 'Qty'}</span>
            <input
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-20 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white text-center focus:outline-none focus:border-blue-500/50"
            />
          </div>

          {/* Order type */}
          <div className="flex bg-white/5 rounded-lg p-0.5">
            <button
              onClick={() => setOrderType('market')}
              className={`px-2 py-1 rounded text-[10px] transition-colors ${orderType === 'market' ? 'bg-white/10 text-white' : 'text-gray-500'}`}
            >
              {isZh ? '市价' : 'Market'}
            </button>
            <button
              onClick={() => setOrderType('limit')}
              className={`px-2 py-1 rounded text-[10px] transition-colors ${orderType === 'limit' ? 'bg-white/10 text-white' : 'text-gray-500'}`}
            >
              {isZh ? '限价' : 'Limit'}
            </button>
          </div>

          {orderType === 'limit' && (
            <input
              type="number"
              value={limitPrice}
              onChange={(e) => setLimitPrice(e.target.value)}
              className="w-24 bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-blue-500/50"
              placeholder={isZh ? '限价' : 'Limit'}
            />
          )}

          {/* Total */}
          <div className={`text-xs font-mono ${exceedsLimit ? 'text-red-400' : 'text-gray-400'}`}>
            ≈ {formatPrice(totalCost)}
            {exceedsLimit && <span className="ml-1 text-[9px]">{isZh ? '超限额' : 'Over limit'}</span>}
          </div>

          {/* Submit */}
          <button
            onClick={handleSubmit}
            disabled={!account.connected || !!exceedsLimit || !parseFloat(quantity)}
            className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
              !account.connected
                ? 'bg-gray-700 text-gray-500 cursor-not-allowed'
                : action === 'BUY'
                ? 'bg-emerald-500 hover:bg-emerald-400 text-white'
                : 'bg-red-500 hover:bg-red-400 text-white'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            {account.connected ? `${action === 'BUY' ? (isZh ? '买入' : 'Buy') : (isZh ? '卖出' : 'Sell')} ${ticker}` : (isZh ? '需连接账户' : 'Connect Account')}
          </button>
        </div>

        {/* Auto trade toggle */}
        <div className="flex items-center gap-3 bg-white/3 rounded-xl px-3 py-2 border border-white/5">
          <div className="flex items-center gap-1.5">
            <Zap className={`w-3.5 h-3.5 ${autoTradeEnabled ? 'text-yellow-400' : 'text-gray-600'}`} />
            <span className="text-xs text-gray-400">{isZh ? '自动交易' : 'Auto Trade'}</span>
          </div>
          <button
            onClick={() => {
              const newVal = !autoTradeEnabled;
              // Update settings
              fetch('/api/settings/trading-params', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ auto_trade_enabled: newVal }),
              });
            }}
            className={`relative w-8 h-4 rounded-full transition-colors ${autoTradeEnabled ? 'bg-yellow-500' : 'bg-gray-700'}`}
          >
            <div className={`absolute top-0.5 w-3 h-3 rounded-full bg-white transition-all ${autoTradeEnabled ? 'left-4' : 'left-0.5'}`} />
          </button>
          {autoTradeEnabled && (
            <div className="flex items-center gap-1 text-[9px] text-yellow-400/70">
              <AlertTriangle className="w-3 h-3" />
              {isZh ? '阈值' : 'Threshold'} {tradingParams.confidence_threshold}%
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
