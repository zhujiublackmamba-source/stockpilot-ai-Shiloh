import { useTranslation } from 'react-i18next';

/**
 * Finance color convention:
 * Chinese market: Red = up, Green = down
 * US/International: Green = up, Red = down
 */
export function useFinanceColors() {
  const { i18n } = useTranslation();
  const isChinese = i18n.language?.startsWith('zh');

  const upColor = isChinese ? 'text-red-400' : 'text-emerald-400';
  const downColor = isChinese ? 'text-emerald-400' : 'text-red-400';
  const upBg = isChinese ? 'bg-red-500/20' : 'bg-emerald-500/20';
  const downBg = isChinese ? 'bg-emerald-500/20' : 'bg-red-500/20';
  const upBorder = isChinese ? 'border-red-500/30' : 'border-emerald-500/30';
  const downBorder = isChinese ? 'border-emerald-500/30' : 'border-red-500/30';

  const getColor = (value: number) => (value >= 0 ? upColor : downColor);
  const getBg = (value: number) => (value >= 0 ? upBg : downBg);
  const getBorder = (value: number) => (value >= 0 ? upBorder : downBorder);

  // Raw hex for charts (Recharts etc.)
  const upHex = isChinese ? '#f87171' : '#34d399';
  const downHex = isChinese ? '#34d399' : '#f87171';
  const getHex = (value: number) => (value >= 0 ? upHex : downHex);

  return { upColor, downColor, upBg, downBg, upBorder, downBorder, getColor, getBg, getBorder, upHex, downHex, getHex, isChinese };
}
