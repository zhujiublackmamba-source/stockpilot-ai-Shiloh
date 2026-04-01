import { ExternalLink } from 'lucide-react';
import type { NewsItem } from '../types';
import { formatRelativeTime } from '../utils/formatters';

interface Props {
  news: NewsItem[];
}

const SENTIMENT_CONFIG = {
  positive: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', label: '利好' },
  negative: { color: 'text-red-400', bg: 'bg-red-500/10', label: '利空' },
  neutral: { color: 'text-gray-400', bg: 'bg-gray-500/10', label: '中性' },
};

export function NewsPanel({ news }: Props) {
  if (!news.length) {
    return <div className="text-center text-gray-600 text-xs py-4">暂无新闻数据</div>;
  }

  return (
    <div className="space-y-2">
      {news.slice(0, 10).map((item, i) => {
        const sentiment = SENTIMENT_CONFIG[item.sentiment] || SENTIMENT_CONFIG.neutral;
        return (
          <a
            key={i}
            href={item.url !== '#' ? item.url : undefined}
            target="_blank"
            rel="noopener noreferrer"
            className="block bg-white/3 hover:bg-white/5 rounded-lg p-3 border border-white/5 hover:border-white/10 transition-colors group"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 mb-1">
                  <span className={`text-[9px] font-medium px-1.5 py-0.5 rounded ${sentiment.bg} ${sentiment.color}`}>
                    {sentiment.label}
                  </span>
                  <span className="text-[9px] text-gray-600">{item.source}</span>
                  <span className="text-[9px] text-gray-700">{formatRelativeTime(item.published_at)}</span>
                </div>
                <p className="text-xs text-gray-300 group-hover:text-white transition-colors line-clamp-2">{item.title}</p>
              </div>
              <ExternalLink className="w-3 h-3 text-gray-600 group-hover:text-gray-400 flex-shrink-0 mt-1" />
            </div>
          </a>
        );
      })}
    </div>
  );
}
