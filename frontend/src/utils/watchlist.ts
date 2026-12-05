import { api, ApiError } from './api';
import { toast, useStore } from '../store/store';
import { loadPinned } from '../hooks/useBootstrap';
import i18n from '../i18n';

const zh = () => !!i18n.language?.startsWith('zh');
export const TICKER_RE = /^\^?[A-Z]{1,6}([.-][A-Z]{1,2})?$/;

/** Add (and pin) a ticker. Resolves true on success; all feedback is surfaced as toasts. */
export async function addToWatchlist(raw: string): Promise<boolean> {
  const ticker = raw.trim().toUpperCase();
  if (!TICKER_RE.test(ticker)) {
    toast('error', zh() ? `“${raw}” 不是有效的股票代码` : `"${raw}" is not a valid ticker`);
    return false;
  }
  try {
    await api('/api/stocks/watchlist', { method: 'POST', json: { ticker } });
    toast('success', zh() ? `已加入监控：${ticker}` : `Added ${ticker} to watchlist`, zh() ? '正在获取数据并进行 AI 分析…' : 'Fetching data and running AI analysis…');
    loadPinned();
    return true;
  } catch (e) {
    const notFound = e instanceof ApiError && e.status === 404;
    toast(
      'error',
      zh() ? `无法添加 ${ticker}` : `Could not add ${ticker}`,
      notFound ? (zh() ? '找不到该代码的行情数据' : 'No market data found for this symbol') : (e as Error).message,
    );
    return false;
  }
}

export async function removeFromWatchlist(ticker: string): Promise<boolean> {
  try {
    await api(`/api/stocks/watchlist/${encodeURIComponent(ticker)}`, { method: 'DELETE' });
    toast('info', zh() ? `已移除 ${ticker}` : `Removed ${ticker}`);
    loadPinned();
    return true;
  } catch (e) {
    toast('error', zh() ? `移除 ${ticker} 失败` : `Could not remove ${ticker}`, (e as Error).message);
    return false;
  }
}

export async function togglePin(ticker: string): Promise<void> {
  const { pinned, setPinned } = useStore.getState();
  const next = !pinned[ticker];
  setPinned({ ...pinned, [ticker]: next }); // optimistic
  try {
    await api(`/api/stocks/watchlist/${encodeURIComponent(ticker)}/pin`, { method: next ? 'POST' : 'DELETE' });
    toast(
      'success',
      next ? (zh() ? `已固定 ${ticker}` : `Pinned ${ticker}`) : zh() ? `已取消固定 ${ticker}` : `Unpinned ${ticker}`,
      next ? (zh() ? '扫描器换仓时不会替换它' : 'It will survive scanner rotations') : zh() ? '下次扫描时可能被替换' : 'It may be rotated out on the next scan',
    );
  } catch (e) {
    setPinned(pinned);
    // Not on the watchlist yet → pinning means adding it.
    if (next && e instanceof ApiError && e.status === 404) {
      await addToWatchlist(ticker);
      return;
    }
    toast('error', zh() ? '操作失败' : 'Action failed', (e as Error).message);
  }
}
