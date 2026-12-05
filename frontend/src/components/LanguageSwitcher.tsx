import { useTranslation } from 'react-i18next';

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const isChinese = i18n.language?.startsWith('zh');

  return (
    <button
      onClick={() => i18n.changeLanguage(isChinese ? 'en' : 'zh')}
      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-xs font-bold text-white transition-colors flex-shrink-0"
      title={isChinese ? 'Switch to English' : '切换到中文'}
      aria-label={isChinese ? 'Switch to English' : '切换到中文'}
    >
      {isChinese ? 'EN' : '中'}
    </button>
  );
}
