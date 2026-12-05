import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

/** Inline bilingual copy: `L('中文', 'English')` follows the active language. */
export function useL() {
  const { i18n } = useTranslation();
  const isZh = !!i18n.language?.startsWith('zh');
  const L = useCallback((zh: string, en: string) => (isZh ? zh : en), [isZh]);
  return { L, isZh };
}
