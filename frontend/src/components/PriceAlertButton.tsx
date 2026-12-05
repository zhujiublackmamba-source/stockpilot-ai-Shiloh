import { useEffect, useRef, useState } from 'react';
import { Bell, BellRing, Trash2 } from 'lucide-react';
import { useStore, toast } from '../store/store';
import { useL } from '../hooks/useL';
import { formatPrice } from '../utils/formatters';

/** Bell button + popover: set "notify me above / below $X" alerts for one ticker (stored in this browser). */
export function PriceAlertButton({ ticker, price }: { ticker: string; price: number | null }) {
  const { L } = useL();
  const alerts = useStore((s) => s.alerts);
  const { addAlert, removeAlert } = useStore.getState();
  const mine = alerts.filter((a) => a.ticker === ticker);
  const active = mine.filter((a) => !a.triggeredAt);

  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setValue(price != null ? price.toFixed(2) : '');
    const onDown = (e: MouseEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), setOpen(false));
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const target = parseFloat(value);
  const valid = isFinite(target) && target > 0;
  const direction: 'above' | 'below' = price != null && valid && target < price ? 'below' : 'above';
  const distance = price && valid ? ((target - price) / price) * 100 : null;

  const create = () => {
    if (!valid) return;
    addAlert({ ticker, direction, price: target });
    toast('success', L(`已设置 ${ticker} 价格提醒`, `Alert set for ${ticker}`), L(`${direction === 'above' ? '升破' : '跌破'} ${formatPrice(target)} 时通知你`, `You'll be notified when it ${direction === 'above' ? 'rises above' : 'falls below'} ${formatPrice(target)}`));
    // Ask once, at the moment it is useful — never on page load.
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-label={L('价格提醒', 'Price alerts')}
        title={L('价格提醒', 'Price alerts')}
        className={`relative p-2 rounded-lg transition-colors ${active.length ? 'text-yellow-400 bg-yellow-500/10' : 'text-gray-400 hover:text-white hover:bg-white/10'}`}
      >
        {active.length ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
        {active.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-yellow-400 text-black text-[9px] font-bold flex items-center justify-center">{active.length}</span>
        )}
      </button>

      {open && (
        <div role="dialog" aria-label={L('价格提醒', 'Price alerts')} className="absolute right-0 top-full mt-2 z-30 w-72 bg-[#1b1d22] border border-white/10 rounded-xl shadow-2xl shadow-black/60 p-3 space-y-3">
          <div className="text-xs font-semibold text-white">{L(`${ticker} 价格提醒`, `${ticker} price alert`)}</div>
          <form
            className="space-y-2"
            onSubmit={(e) => {
              e.preventDefault();
              create();
            }}
          >
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500">$</span>
                <input
                  autoFocus
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  aria-label={L('目标价格', 'Target price')}
                  className="w-full bg-white/5 border border-white/10 rounded-lg pl-6 pr-2 py-1.5 text-xs font-mono text-white focus:border-blue-500/50"
                />
              </div>
              <button type="submit" disabled={!valid} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-500/20 text-blue-300 hover:bg-blue-500/30 disabled:opacity-40 disabled:cursor-not-allowed">
                {L('设置', 'Set')}
              </button>
            </div>
            <p className="text-[11px] text-gray-500 min-h-[16px]">
              {valid && distance != null
                ? L(`价格${direction === 'above' ? '升破' : '跌破'}该价位时提醒（距现价 ${distance >= 0 ? '+' : ''}${distance.toFixed(1)}%）`, `Notifies when price ${direction === 'above' ? 'rises above' : 'falls below'} this level (${distance >= 0 ? '+' : ''}${distance.toFixed(1)}% from now)`)
                : L('输入一个高于或低于现价的价位', 'Enter a level above or below the current price')}
            </p>
            {price != null && (
              <div className="flex gap-1.5">
                {[-5, -2, 2, 5].map((pct) => (
                  <button key={pct} type="button" onClick={() => setValue((price * (1 + pct / 100)).toFixed(2))} className="flex-1 py-1 rounded-md text-[11px] font-mono bg-white/5 hover:bg-white/10 text-gray-300">
                    {pct > 0 ? '+' : ''}{pct}%
                  </button>
                ))}
              </div>
            )}
          </form>

          {mine.length > 0 && (
            <ul className="border-t border-white/8 pt-2 space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
              {mine.map((a) => (
                <li key={a.id} className="flex items-center gap-2 text-[11px]">
                  <span className={`flex-1 font-mono ${a.triggeredAt ? 'text-gray-600 line-through' : 'text-gray-300'}`}>
                    {a.direction === 'above' ? '≥' : '≤'} {formatPrice(a.price)}
                  </span>
                  {a.triggeredAt && <span className="text-yellow-500/80">{L('已触发', 'Triggered')}</span>}
                  <button onClick={() => removeAlert(a.id)} aria-label={L('删除提醒', 'Delete alert')} className="p-1 text-gray-500 hover:text-red-400">
                    <Trash2 className="w-3 h-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="text-[10px] text-gray-600 leading-snug">{L('提醒保存在本浏览器，页面打开时生效；仅对监控列表中的股票检查。', 'Alerts live in this browser and are checked while the app is open, for stocks on your watchlist.')}</p>
        </div>
      )}
    </div>
  );
}
