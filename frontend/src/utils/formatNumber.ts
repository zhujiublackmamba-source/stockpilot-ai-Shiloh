import { useTranslation } from 'react-i18next';

/**
 * Locale-aware number formatting:
 * Chinese: $1.5亿 / 150万
 * English: $150M / 1.5M
 */
export function useFormatNumber() {
  const { i18n } = useTranslation();
  const isChinese = i18n.language?.startsWith('zh');

  const formatLargeNumber = (value: number | null | undefined): string => {
    if (value == null) return '--';
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';

    if (isChinese) {
      if (abs >= 1e8) return `${sign}${(abs / 1e8).toFixed(2)}亿`;
      if (abs >= 1e4) return `${sign}${(abs / 1e4).toFixed(2)}万`;
      return `${sign}${abs.toFixed(2)}`;
    } else {
      if (abs >= 1e12) return `${sign}$${(abs / 1e12).toFixed(2)}T`;
      if (abs >= 1e9) return `${sign}$${(abs / 1e9).toFixed(2)}B`;
      if (abs >= 1e6) return `${sign}$${(abs / 1e6).toFixed(2)}M`;
      if (abs >= 1e3) return `${sign}$${(abs / 1e3).toFixed(1)}K`;
      return `${sign}$${abs.toFixed(2)}`;
    }
  };

  const formatCurrency = (value: number | null | undefined): string => {
    if (value == null) return '--';
    return new Intl.NumberFormat(isChinese ? 'zh-CN' : 'en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  };

  const formatPercent = (value: number | null | undefined): string => {
    if (value == null) return '--';
    const sign = value > 0 ? '+' : '';
    return `${sign}${value.toFixed(2)}%`;
  };

  const formatVolume = (value: number | null | undefined): string => {
    if (value == null) return '--';
    if (isChinese) {
      if (value >= 1e8) return `${(value / 1e8).toFixed(2)}亿`;
      if (value >= 1e4) return `${(value / 1e4).toFixed(0)}万`;
      return value.toLocaleString('zh-CN');
    } else {
      if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
      if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
      if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
      return value.toLocaleString('en-US');
    }
  };

  return { formatLargeNumber, formatCurrency, formatPercent, formatVolume, isChinese };
}
