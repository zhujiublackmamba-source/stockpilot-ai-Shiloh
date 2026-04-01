import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Key, Settings, TrendingUp, List, CheckCircle, Loader2, Pin, Bot } from 'lucide-react';
import { useStore } from '../store/store';

export function SettingsModal() {
  const { t, i18n } = useTranslation(['settings', 'common']);
  const isZh = i18n.language?.startsWith('zh');

  const TABS = [
    { key: 'api', label: isZh ? 'API 密钥' : 'API Keys', icon: Key },
    { key: 'trading', label: isZh ? '交易参数' : 'Trading', icon: TrendingUp },
    { key: 'watchlist', label: isZh ? '监控列表' : 'Watchlist', icon: List },
  ];

  const { showSettings, setShowSettings, tradingParams, setTradingParams } = useStore();
  const [tab, setTab] = useState('api');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // API keys form
  const [apiKeys, setApiKeys] = useState({
    anthropic_api_key: '',
    alpha_vantage_api_key: '',
    news_api_key: '',
    youtube_api_key: '',
    google_api_key: '',
    google_cx: '',
    reddit_client_id: '',
    reddit_client_secret: '',
    groq_api_key: '',
    finnhub_api_key: '',
    gemini_api_key: '',
    fred_api_key: '',
    fmp_api_key: '',
    twelve_data_api_key: '',
  });

  // Trading params form
  const [params, setParams] = useState({ ...tradingParams });

  // Watchlist
  const [watchlist, setWatchlist] = useState<{ ticker: string; is_manual: boolean }[]>([]);
  const [newTicker, setNewTicker] = useState('');
  const [autoUpdateWatchlist, setAutoUpdateWatchlist] = useState(true);

  const fetchWatchlist = () =>
    fetch('/api/stocks/watchlist').then(r => r.json()).then(d => setWatchlist(d.tickers || []));

  useEffect(() => {
    if (!showSettings) return;
    fetchWatchlist();
    fetch('/api/settings/trading-params').then(r => r.json()).then(d => setParams(d));
    fetch('/api/settings/auto-watchlist').then(r => r.json()).then(d => setAutoUpdateWatchlist(d.enabled ?? true)).catch(() => {});
  }, [showSettings]);

  const saveApiKeys = async () => {
    setSaving(true);
    try {
      const filtered = Object.fromEntries(Object.entries(apiKeys).filter(([, v]) => v));
      await fetch('/api/settings/api-keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(filtered),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const saveTradingParams = async () => {
    setSaving(true);
    try {
      await fetch('/api/settings/trading-params', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confidence_threshold: parseFloat(params.confidence_threshold),
          max_position_size: parseFloat(params.max_position_size),
          stop_loss_pct: parseFloat(params.stop_loss_pct),
          risk_level: params.risk_level,
        }),
      });
      setTradingParams(params);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } finally {
      setSaving(false);
    }
  };

  const removeTicker = async (ticker: string, isManual: boolean) => {
    if (isManual) {
      // Manual item: delete outright
      await fetch(`/api/stocks/watchlist/${ticker}`, { method: 'DELETE' });
      setWatchlist(prev => prev.filter(t => t.ticker !== ticker));
    } else {
      // Auto item: clicking X converts it to manually pinned (immune to scanner)
      await fetch(`/api/stocks/watchlist/${ticker}/pin`, { method: 'POST' });
      setWatchlist(prev => prev.map(t => t.ticker === ticker ? { ...t, is_manual: true } : t));
    }
  };

  const addWatchTicker = async () => {
    const t = newTicker.trim().toUpperCase();
    if (!t) return;
    await fetch('/api/stocks/watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticker: t }),
    });
    setWatchlist(prev => [...prev, { ticker: t, is_manual: true }]);
    setNewTicker('');
  };

  const saveAutoWatchlist = async (enabled: boolean) => {
    setAutoUpdateWatchlist(enabled);
    await fetch('/api/settings/auto-watchlist', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
  };

  return (
    <AnimatePresence>
      {showSettings && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={(e) => e.target === e.currentTarget && setShowSettings(false)}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-[#141517] border border-white/10 rounded-2xl w-full max-w-2xl max-h-[80vh] flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between p-5 border-b border-white/5">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Settings className="w-5 h-5 text-blue-400" />
                {isZh ? '系统设置' : 'Settings'}
              </h2>
              <button onClick={() => setShowSettings(false)} className="text-gray-500 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Tab nav */}
            <div className="flex gap-1 px-5 pt-4">
              {TABS.map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${
                    tab === key ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* API Keys */}
              {tab === 'api' && (
                <div className="space-y-3">
                  <p className="text-xs text-gray-500">{isZh ? '填写 API 密钥以启用完整功能。所有密钥保存在本地 .env 文件中。' : 'Enter API keys to enable full features. Keys are saved in the local .env file.'}</p>
                  {[
                    { key: 'anthropic_api_key', label: 'Anthropic API Key', placeholder: 'sk-ant-...', required: true },
                    { key: 'alpha_vantage_api_key', label: 'Alpha Vantage API Key', placeholder: 'alphavantage.co 免费注册' },
                    { key: 'news_api_key', label: 'NewsAPI Key', placeholder: 'newsapi.org 免费注册' },
                    { key: 'youtube_api_key', label: 'YouTube Data API Key', placeholder: 'console.cloud.google.com' },
                    { key: 'google_api_key', label: 'Google Custom Search API Key', placeholder: '' },
                    { key: 'google_cx', label: 'Google Custom Search Engine ID', placeholder: '' },
                    { key: 'reddit_client_id', label: 'Reddit Client ID', placeholder: 'reddit.com/prefs/apps' },
                    { key: 'reddit_client_secret', label: 'Reddit Client Secret', placeholder: '' },
                  ].map(({ key, label, placeholder, required }) => (
                    <div key={key}>
                      <label className="text-xs text-gray-400 mb-1 block">
                        {label} {required && <span className="text-red-400">*</span>}
                      </label>
                      <input
                        type="password"
                        placeholder={placeholder || `输入 ${label}`}
                        value={apiKeys[key as keyof typeof apiKeys]}
                        onChange={(e) => setApiKeys(prev => ({ ...prev, [key]: e.target.value }))}
                        className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"
                      />
                    </div>
                  ))}

                  {/* Groq API Key */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-300 mb-1">
                      Groq API Key
                      <span className={`text-xs px-2 py-0.5 rounded-full ${apiKeys.groq_api_key ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        {apiKeys.groq_api_key ? (isZh ? '✅ 已配置' : '✅ Active') : (isZh ? '❌ 未配置' : '❌ Not Set')}
                      </span>
                      <a href="https://console.groq.com/keys" target="_blank" rel="noopener noreferrer"
                         className="text-xs text-blue-400 hover:text-blue-300 ml-auto">
                        {isZh ? '获取免费Key →' : 'Get Free Key →'}
                      </a>
                    </label>
                    <input type="password" value={apiKeys.groq_api_key}
                      onChange={e => setApiKeys(prev => ({ ...prev, groq_api_key: e.target.value }))}
                      placeholder="gsk_..."
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"/>
                  </div>

                  {/* Finnhub API Key */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-300 mb-1">
                      Finnhub API Key
                      <span className={`text-xs px-2 py-0.5 rounded-full ${apiKeys.finnhub_api_key ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        {apiKeys.finnhub_api_key ? (isZh ? '✅ 已配置' : '✅ Active') : (isZh ? '❌ 未配置' : '❌ Not Set')}
                      </span>
                      <a href="https://finnhub.io/dashboard" target="_blank" rel="noopener noreferrer"
                         className="text-xs text-blue-400 hover:text-blue-300 ml-auto">
                        {isZh ? '获取免费Key →' : 'Get Free Key →'}
                      </a>
                    </label>
                    <input type="password" value={apiKeys.finnhub_api_key}
                      onChange={e => setApiKeys(prev => ({ ...prev, finnhub_api_key: e.target.value }))}
                      placeholder="d_..."
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"/>
                  </div>

                  {/* Gemini API Key */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-300 mb-1">
                      Google Gemini API Key
                      <span className={`text-xs px-2 py-0.5 rounded-full ${apiKeys.gemini_api_key ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        {apiKeys.gemini_api_key ? (isZh ? '✅ 已配置' : '✅ Active') : (isZh ? '❌ 未配置' : '❌ Not Set')}
                      </span>
                      <a href="https://aistudio.google.com/app/apikey" target="_blank" rel="noopener noreferrer"
                         className="text-xs text-blue-400 hover:text-blue-300 ml-auto">
                        {isZh ? '获取免费Key →' : 'Get Free Key →'}
                      </a>
                    </label>
                    <input type="password" value={apiKeys.gemini_api_key}
                      onChange={e => setApiKeys(prev => ({ ...prev, gemini_api_key: e.target.value }))}
                      placeholder="AIza..."
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"/>
                  </div>

                  {/* FRED API Key */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-300 mb-1">
                      FRED API Key
                      <span className={`text-xs px-2 py-0.5 rounded-full ${apiKeys.fred_api_key ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        {apiKeys.fred_api_key ? (isZh ? '✅ 已配置' : '✅ Active') : (isZh ? '❌ 未配置' : '❌ Not Set')}
                      </span>
                      <a href="https://fred.stlouisfed.org/docs/api/api_key.html" target="_blank" rel="noopener noreferrer"
                         className="text-xs text-blue-400 hover:text-blue-300 ml-auto">
                        {isZh ? '获取免费Key →' : 'Get Free Key →'}
                      </a>
                    </label>
                    <input type="password" value={apiKeys.fred_api_key}
                      onChange={e => setApiKeys(prev => ({ ...prev, fred_api_key: e.target.value }))}
                      placeholder="宏观经济数据（美联储利率、CPI、VIX等）"
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"/>
                  </div>

                  {/* FMP API Key */}
                  <div>
                    <label className="flex items-center gap-2 text-sm font-medium text-gray-300 mb-1">
                      Financial Modeling Prep Key
                      <span className={`text-xs px-2 py-0.5 rounded-full ${apiKeys.fmp_api_key ? 'bg-green-900 text-green-300' : 'bg-red-900 text-red-300'}`}>
                        {apiKeys.fmp_api_key ? (isZh ? '✅ 已配置' : '✅ Active') : (isZh ? '❌ 未配置' : '❌ Not Set')}
                      </span>
                      <a href="https://site.financialmodelingprep.com/developer" target="_blank" rel="noopener noreferrer"
                         className="text-xs text-blue-400 hover:text-blue-300 ml-auto">
                        {isZh ? '获取免费Key →' : 'Get Free Key →'}
                      </a>
                    </label>
                    <input type="password" value={apiKeys.fmp_api_key}
                      onChange={e => setApiKeys(prev => ({ ...prev, fmp_api_key: e.target.value }))}
                      placeholder="基本面数据（PE、收入、利润率等）250次/天"
                      className="w-full bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"/>
                  </div>

                  <button
                    onClick={saveApiKeys}
                    disabled={saving}
                    className="w-full py-2.5 bg-blue-500 hover:bg-blue-400 disabled:opacity-50 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <CheckCircle className="w-4 h-4" /> : null}
                    {saved ? (isZh ? '已保存！重启服务生效' : 'Saved! Restart server to apply') : (isZh ? '保存 API 密钥' : 'Save API Keys')}
                  </button>
                </div>
              )}

              {/* Trading params */}
              {tab === 'trading' && (
                <div className="space-y-4">
                  {[
                    { key: 'confidence_threshold', label: 'AI 置信度阈值 (%)', min: 50, max: 99, step: 1, desc: '超过此阈值时触发自动交易' },
                    { key: 'max_position_size', label: '单笔最大金额 ($)', min: 100, max: 50000, step: 100, desc: '每只股票单次最大投入金额' },
                    { key: 'stop_loss_pct', label: '止损百分比 (%)', min: 1, max: 20, step: 0.5, desc: '跌破此幅度自动止损' },
                  ].map(({ key, label, min, max, step, desc }) => (
                    <div key={key}>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-xs text-gray-400">{label}</label>
                        <span className="text-xs text-white font-mono">{params[key as keyof typeof params]}</span>
                      </div>
                      <input
                        type="range"
                        min={min} max={max} step={step}
                        value={parseFloat(params[key as keyof typeof params]) || min}
                        onChange={(e) => setParams(prev => ({ ...prev, [key]: e.target.value }))}
                        className="w-full accent-blue-400"
                      />
                      <p className="text-[10px] text-gray-600 mt-0.5">{desc}</p>
                    </div>
                  ))}

                  <div>
                    <label className="text-xs text-gray-400 mb-2 block">风险等级</label>
                    <div className="flex gap-2">
                      {['conservative', 'balanced', 'aggressive'].map((level) => (
                        <button
                          key={level}
                          onClick={() => setParams(prev => ({ ...prev, risk_level: level }))}
                          className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                            params.risk_level === level
                              ? level === 'conservative' ? 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
                              : level === 'balanced' ? 'bg-yellow-500/20 text-yellow-400 border border-yellow-500/30'
                              : 'bg-red-500/20 text-red-400 border border-red-500/30'
                              : 'bg-white/5 text-gray-500 hover:text-gray-300'
                          }`}
                        >
                          {level === 'conservative' ? (isZh ? '保守' : 'Conservative') : level === 'balanced' ? (isZh ? '平衡' : 'Balanced') : (isZh ? '激进' : 'Aggressive')}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={saveTradingParams}
                    disabled={saving}
                    className="w-full py-2.5 bg-blue-500 hover:bg-blue-400 disabled:opacity-50 rounded-xl text-sm font-semibold text-white flex items-center justify-center gap-2"
                  >
                    {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : saved ? <CheckCircle className="w-4 h-4" /> : null}
                    {saved ? (isZh ? '已保存！' : 'Saved!') : (isZh ? '保存参数' : 'Save Settings')}
                  </button>
                </div>
              )}

              {/* Watchlist */}
              {tab === 'watchlist' && (
                <div className="space-y-3">
                  {/* Auto-update toggle */}
                  <div className="flex items-center justify-between bg-white/3 rounded-xl border border-white/5 px-4 py-3">
                    <div>
                      <div className="text-xs font-medium text-white flex items-center gap-1.5">
                        <Bot className="w-3.5 h-3.5 text-purple-400" />
                        {isZh ? '自动更新监控列表' : 'Auto-update watchlist'}
                      </div>
                      <div className="text-[10px] text-gray-500 mt-0.5">{isZh ? '扫描器每30分钟替换非手动股票' : 'Scanner replaces non-pinned stocks every 30min'}</div>
                    </div>
                    <button
                      onClick={() => saveAutoWatchlist(!autoUpdateWatchlist)}
                      className={`relative w-10 h-5 rounded-full transition-colors ${autoUpdateWatchlist ? 'bg-purple-500' : 'bg-white/10'}`}
                    >
                      <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${autoUpdateWatchlist ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </button>
                  </div>

                  {/* Add ticker */}
                  <div className="flex gap-2">
                    <input
                      value={newTicker}
                      onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
                      onKeyDown={(e) => e.key === 'Enter' && addWatchTicker()}
                      placeholder={isZh ? '输入股票代码手动添加 (如 AAPL)' : 'Enter ticker to add (e.g. AAPL)'}
                      className="flex-1 bg-white/5 border border-white/10 rounded-lg px-3 py-2 text-xs text-white placeholder-gray-600 focus:outline-none focus:border-blue-500/50"
                    />
                    <button onClick={addWatchTicker} className="px-4 py-2 bg-blue-500 hover:bg-blue-400 rounded-lg text-xs text-white font-medium">
                      {isZh ? '添加' : 'Add'}
                    </button>
                  </div>

                  {/* Legend */}
                  <div className="flex gap-3 text-[10px] text-gray-600">
                    <span className="flex items-center gap-1"><Pin className="w-2.5 h-2.5 text-blue-400" /> 📌 手动固定 — 永不被替换</span>
                    <span className="flex items-center gap-1"><Bot className="w-2.5 h-2.5 text-gray-500" /> 🤖 自动选入 — 点X转为手动固定</span>
                  </div>

                  {/* Watchlist items */}
                  <div className="flex flex-wrap gap-2">
                    {watchlist.map(({ ticker, is_manual }) => (
                      <div
                        key={ticker}
                        className={`flex items-center gap-1.5 rounded-lg px-2.5 py-1 border ${
                          is_manual
                            ? 'bg-blue-500/10 border-blue-500/30'
                            : 'bg-white/5 border-white/8'
                        }`}
                      >
                        <span className="text-[9px]">{is_manual ? '📌' : '🤖'}</span>
                        <span className={`text-xs font-mono font-semibold ${is_manual ? 'text-blue-300' : 'text-gray-300'}`}>
                          {ticker}
                        </span>
                        <button
                          onClick={() => removeTicker(ticker, is_manual)}
                          className="text-gray-600 hover:text-red-400 transition-colors"
                          title={is_manual ? '删除' : '点击转为手动固定'}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
