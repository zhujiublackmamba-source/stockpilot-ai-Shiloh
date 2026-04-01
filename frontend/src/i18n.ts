import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import enCommon from './locales/en/common.json';
import enTrading from './locales/en/trading.json';
import enAnalysis from './locales/en/analysis.json';
import enSettings from './locales/en/settings.json';
import zhCommon from './locales/zh/common.json';
import zhTrading from './locales/zh/trading.json';
import zhAnalysis from './locales/zh/analysis.json';
import zhSettings from './locales/zh/settings.json';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: { common: enCommon, trading: enTrading, analysis: enAnalysis, settings: enSettings },
      zh: { common: zhCommon, trading: zhTrading, analysis: zhAnalysis, settings: zhSettings },
    },
    fallbackLng: 'zh',
    defaultNS: 'common',
    detection: {
      order: ['localStorage', 'navigator'],
      lookupLocalStorage: 'stockpilot-lang',
      caches: ['localStorage'],
    },
    interpolation: { escapeValue: false },
  });

export default i18n;
