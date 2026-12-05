import { Play } from 'lucide-react';
import type { YouTubeVideo } from '../types';
import { formatRelativeTime } from '../utils/formatters';
import { useL } from '../hooks/useL';

interface Props {
  videos: YouTubeVideo[];
}

export function YouTubePanel({ videos }: Props) {
  const { L } = useL();
  if (!videos.length) {
    return <div className="text-center text-gray-500 text-xs py-6">{L('暂无相关视频 — 在设置中配置 YouTube API 密钥后可用。', 'No videos yet — add a YouTube API key in Settings to enable this.')}</div>;
  }

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
      {videos.slice(0, 6).map((video, i) => (
        <a
          key={i}
          href={video.url}
          target="_blank"
          rel="noopener noreferrer"
          className="group block bg-white/3 hover:bg-white/5 rounded-lg overflow-hidden border border-white/5 hover:border-white/10 transition-colors"
        >
          {/* Thumbnail */}
          <div className="relative aspect-video bg-black/20 overflow-hidden">
            {video.thumbnail ? (
              <img
                src={video.thumbnail}
                alt={video.title}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-gray-800">
                <Play className="w-8 h-8 text-gray-600" />
              </div>
            )}
            <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
              <div className="w-10 h-10 rounded-full bg-red-600/80 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <Play className="w-5 h-5 text-white ml-0.5" fill="white" />
              </div>
            </div>
          </div>

          {/* Info */}
          <div className="p-2">
            <p className="text-xs text-gray-300 group-hover:text-white transition-colors line-clamp-2 leading-relaxed">
              {video.title}
            </p>
            <div className="flex items-center justify-between mt-1.5">
              <span className="text-[9px] text-gray-500 truncate max-w-[80%]">{video.channel}</span>
              <span className="text-[9px] text-gray-600">{formatRelativeTime(video.published_at)}</span>
            </div>
          </div>
        </a>
      ))}
    </div>
  );
}
