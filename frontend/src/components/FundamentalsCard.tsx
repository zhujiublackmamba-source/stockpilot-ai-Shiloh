import { useEffect, useState } from 'react';
import { Building2 } from 'lucide-react';
import { api } from '../utils/api';
import { useL } from '../hooks/useL';
import { formatMarketCap } from '../utils/formatters';

interface Fundamentals {
  revenue: number | null;
  net_income: number | null;
  profit_margin: number | null;
  roe: number | null;
  debt_to_equity: number | null;
  free_cash_flow: number | null;
  price_to_book: number | null;
  price_to_sales: number | null;
  dividend_yield: number | null;
  description: string | null;
  data_source: string;
}

/** Ratios may arrive as a fraction (0.23) or a percentage (23). */
const pct = (v: number | null) => (v == null ? null : `${(Math.abs(v) <= 1.5 ? v * 100 : v).toFixed(1)}%`);
const money = (v: number | null) => (v == null ? null : `${v < 0 ? '−' : ''}${formatMarketCap(Math.abs(v))}`);
const num = (v: number | null) => (v == null ? null : v.toFixed(2));

/** Company fundamentals (FMP). Renders nothing until a data source is configured. */
export function FundamentalsCard({ ticker }: { ticker: string }) {
  const { L } = useL();
  const [data, setData] = useState<Fundamentals | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setExpanded(false);
    api<Fundamentals>(`/api/fundamentals/${encodeURIComponent(ticker)}`)
      .then((d) => alive && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [ticker]);

  if (!data || data.data_source === 'none') return null;

  const rows = [
    [L('营收', 'Revenue'), money(data.revenue)],
    [L('净利润', 'Net income'), money(data.net_income)],
    [L('净利率', 'Profit margin'), pct(data.profit_margin)],
    [L('净资产收益率', 'ROE'), pct(data.roe)],
    [L('自由现金流', 'Free cash flow'), money(data.free_cash_flow)],
    [L('负债权益比', 'Debt / equity'), num(data.debt_to_equity)],
    [L('市净率', 'P/B'), num(data.price_to_book)],
    [L('市销率', 'P/S'), num(data.price_to_sales)],
    [L('股息率', 'Dividend yield'), pct(data.dividend_yield)],
  ].filter(([, v]) => v != null) as Array<[string, string]>;

  if (!rows.length && !data.description) return null;

  return (
    <section className="bg-white/3 border border-white/6 rounded-2xl p-4">
      <h3 className="text-xs font-semibold text-gray-300 flex items-center gap-1.5 mb-2"><Building2 className="w-3.5 h-3.5 text-blue-400" /> {L('基本面', 'Fundamentals')}</h3>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between text-xs gap-2 min-w-0">
            <dt className="text-gray-500 truncate">{label}</dt>
            <dd className="font-mono text-gray-200 flex-shrink-0">{value}</dd>
          </div>
        ))}
      </dl>
      {data.description && (
        <>
          <p className={`text-[11px] text-gray-400 leading-relaxed mt-3 ${expanded ? '' : 'line-clamp-2'}`}>{data.description}</p>
          <button onClick={() => setExpanded(!expanded)} className="text-[11px] text-blue-400 hover:text-blue-300 mt-1">{expanded ? L('收起', 'Show less') : L('展开公司简介', 'Read more')}</button>
        </>
      )}
    </section>
  );
}
