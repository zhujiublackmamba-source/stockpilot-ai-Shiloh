import { ExternalLink } from 'lucide-react';
import type { NewsItem } from '../types';
import { useL } from '../hooks/useL';

interface Props {
  news: NewsItem[];
  limit?: number;
}

const SENTIMENT = {
  positive: { cls: 'text-emerald-300 bg-emerald-500/10', zh: '利好', en: 'Positive' },
  negative: { cls: 'text-red-300 bg-red-500/10', zh: '利空', en: 'Negative' },
  neutral: { cls: 'text-gray-400 bg-white/5', zh: '中性', en: 'Neutral' },
} as const;

function safeUrl(url: string | undefined) {
  // Only real web links are clickable (never `javascript:` or a placeholder "#").
  return url && /^https?:\/\//i.test(url) ? url : undefined;
}

export function NewsPanel({ news, limit = 20 }: Props) {
  const { L } = useL();

  const relative = (iso: string) => {
    const then = new Date(iso).getTime();
    if (!isFinite(then)) return '';
    const diff = (Date.now() - then) / 1000;
    if (diff < 60) return L('刚刚', 'just now');
    if (diff < 3600) return L(`${Math.floor(diff / 60)} 分钟前`, `${Math.floor(diff / 60)}m ago`);
    if (diff < 86400) return L(`${Math.floor(diff / 3600)} 小时前`, `${Math.floor(diff / 3600)}h ago`);
    return L(`${Math.floor(diff / 86400)} 天前`, `${Math.floor(diff / 86400)}d ago`);
  };

  if (!news.length) {
    return (
      <div className="text-center text-gray-500 text-xs py-6">
        {L('暂无相关新闻 — 在设置中配置 Finnhub / NewsAPI 密钥可获得更多来源。', 'No news yet — add a Finnhub / NewsAPI key in Settings for more sources.')}
      </div>
    );
  }

  return (
    <ul className="space-y-1.5">
      {news.slice(0, limit).map((item, i) => {
        const s = SENTIMENT[item.sentiment] || SENTIMENT.neutral;
        const href = safeUrl(item.url);
        const body = (
          <div className="flex items-start gap-2">
            <div className="flex-1 min-w-0">
              <p className="text-xs text-gray-200 group-hover:text-white transition-colors line-clamp-2 leading-relaxed">{item.title}</p>
              <div className="flex items-center gap-2 mt-1 text-[10px] text-gray-500">
                <span className={`font-medium px-1.5 py-0.5 rounded ${s.cls}`}>{L(s.zh, s.en)}</span>
                <span className="truncate">{item.source}</span>
                <span className="flex-shrink-0">{relative(item.published_at)}</span>
              </div>
            </div>
            {href && <ExternalLink className="w-3 h-3 text-gray-600 group-hover:text-gray-300 flex-shrink-0 mt-1" />}
          </div>
        );
        const cls = 'group block bg-white/3 rounded-lg p-2.5 border border-white/5 transition-colors';
        return (
          <li key={`${item.url}-${i}`}>
            {href ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className={`${cls} hover:bg-white/6 hover:border-white/12`}>
                {body}
              </a>
            ) : (
              <div className={cls}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
