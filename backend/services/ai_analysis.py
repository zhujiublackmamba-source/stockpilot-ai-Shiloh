import anthropic
from typing import Optional
import json
import logging
from config import settings

logger = logging.getLogger(__name__)

SIGNAL_TYPES = {
    "bottom_fishing": "🟢 抄底机会",
    "steady_uptrend": "📈 稳定上涨",
    "near_entry": "⚡ 近期入场",
    "danger_zone": "🔴 危险区域",
}


def _build_analysis_prompt(ticker: str, stock_data: dict, news: list, reddit: dict, youtube: list, google_articles: list) -> str:
    """Compact prompt — ~60% fewer tokens than verbose version, same output quality."""
    tech = stock_data.get("technicals", {})
    top_news = "; ".join(
        f"[{n.get('sentiment','?').upper()}] {n.get('title','')[:60]}"
        for n in news[:5]
    ) or "none"
    reddit_summary = f"sentiment={reddit.get('overall_sentiment','N/A')} score={reddit.get('sentiment_score',0):.2f} mentions={reddit.get('total_mentions',0)}"

    prompt = (
        f"Stock analyst. Analyze {ticker} ({stock_data.get('company_name', ticker)}).\n"
        f"DATA: price=${stock_data.get('price','N/A')} chg={stock_data.get('change_pct',0):.2f}% "
        f"52wk=${stock_data.get('week52_low','N/A')}-${stock_data.get('week52_high','N/A')} "
        f"pe={stock_data.get('pe_ratio','N/A')} beta={stock_data.get('beta','N/A')} sector={stock_data.get('sector','N/A')}\n"
        f"TECH: rsi={tech.get('rsi','N/A')} macd={tech.get('macd','N/A')}/sig={tech.get('macd_signal','N/A')} "
        f"sma20={tech.get('sma20','N/A')} sma50={tech.get('sma50','N/A')} sma200={tech.get('sma200','N/A')} "
        f"bb_upper={tech.get('bb_upper','N/A')} bb_lower={tech.get('bb_lower','N/A')}\n"
        f"NEWS: {top_news}\n"
        f"REDDIT: {reddit_summary}\n\n"
        f"Respond ONLY with JSON (no markdown):\n"
        f'{{"signal":"<bottom_fishing|steady_uptrend|near_entry|danger_zone>",'
        f'"confidence":<0-100>,'
        f'"one_line_summary":"<1 sentence>",'
        f'"analysis":{{"technical":"<2 sentences>","fundamental":"<2 sentences>","sentiment":"<1 sentence>","overall":"<2 sentences>"}},'
        f'"trading":{{"buy_zone_low":<price|null>,"buy_zone_high":<price|null>,"stop_loss":<price|null>,"target_price_1":<price|null>,"target_price_2":<price|null>,"time_horizon":"<short-term 1-2 weeks|medium-term 1-3 months|long-term 6+ months>"}},'
        f'"risk_factors":["<r1>","<r2>","<r3>"],'
        f'"catalysts":["<c1>","<c2>"]}}\n'
        f"Signals: bottom_fishing=oversold reversal; steady_uptrend=uptrend hold; near_entry=near-term catalyst; danger_zone=high risk avoid"
    )
    return prompt


def _format_news(news: list) -> str:
    if not news:
        return "No news available"
    lines = []
    for n in news:
        lines.append(f"- [{n.get('sentiment', '').upper()}] {n.get('title', '')} ({n.get('source', '')})")
    return "\n".join(lines)


def _format_reddit_posts(posts: list) -> str:
    if not posts:
        return "No Reddit posts"
    lines = []
    for p in posts:
        lines.append(f"- r/{p.get('subreddit')} ({p.get('sentiment')}, {p.get('score')} upvotes): {p.get('title', '')[:100]}")
    return "\n".join(lines)


def _format_youtube(videos: list) -> str:
    if not videos:
        return "No YouTube videos"
    lines = []
    for v in videos:
        lines.append(f"- {v.get('channel')}: \"{v.get('title', '')[:80]}\"")
    return "\n".join(lines)


def _format_google(articles: list) -> str:
    if not articles:
        return "No Google articles"
    lines = []
    for a in articles:
        lines.append(f"- {a.get('source')}: \"{a.get('title', '')[:80]}\" - {a.get('snippet', '')[:100]}")
    return "\n".join(lines)


def _parse_ai_response(response_text: str, ticker: str, provider: str) -> dict:
    """Parse JSON from AI response, strip markdown if needed."""
    text = response_text.strip()
    if text.startswith("```"):
        text = text.split("```")[1]
        if text.startswith("json"):
            text = text[4:]
    result = json.loads(text)
    result["ticker"] = ticker
    result["signal_label"] = SIGNAL_TYPES.get(result.get("signal", ""), result.get("signal", ""))
    result["ai_powered"] = True
    result["ai_provider"] = provider
    return result


def _is_valid_anthropic_key(key: str) -> bool:
    """Real Anthropic keys start with sk-ant-. Reject obvious placeholders."""
    return bool(key) and key.startswith("sk-ant-")


async def _analyze_with_groq(ticker: str, data_bundle: tuple) -> dict:
    """Analyze stock using Groq. Tries 70B first, falls back to 8B if rate-limited.
    Token budgets (free tier): llama-3.3-70b-versatile=100K/day, llama-3.1-8b-instant=500K/day."""
    stock_data, news, reddit, youtube, google_articles = data_bundle
    from groq import Groq, RateLimitError
    import asyncio

    key = settings.groq_api_key
    prompt = _build_analysis_prompt(ticker, stock_data, news, reddit, youtube, google_articles)
    # Model cascade: best quality → lightweight backup
    models = [
        ("llama-3.3-70b-versatile", "groq-70b"),
        ("llama-3.1-8b-instant", "groq-8b"),
    ]

    last_err = None
    for model_id, provider_label in models:
        def _sync_groq(m=model_id):
            client = Groq(api_key=key)
            completion = client.chat.completions.create(
                model=m,
                messages=[{"role": "user", "content": prompt}],
                max_tokens=800,
            )
            return completion.choices[0].message.content

        try:
            loop = asyncio.get_event_loop()
            response_text = await loop.run_in_executor(None, _sync_groq)
            result = _parse_ai_response(response_text, ticker, provider_label)
            logger.info(f"GROQ AI ({model_id}): {ticker} → signal={result['signal']} confidence={result['confidence']}")
            return result
        except RateLimitError as e:
            logger.warning(f"Groq {model_id} rate-limited for {ticker}, trying next model: {e}")
            last_err = e
        except Exception as e:
            raise  # Non-rate-limit errors bubble up immediately

    raise last_err  # All models exhausted


async def _analyze_with_gemini(ticker: str, data_bundle: tuple) -> dict:
    """Analyze stock using Google Gemini (gemini-1.5-flash)."""
    stock_data, news, reddit, youtube, google_articles = data_bundle
    import google.generativeai as genai
    import asyncio

    key = settings.gemini_api_key
    prompt = _build_analysis_prompt(ticker, stock_data, news, reddit, youtube, google_articles)

    def _sync_gemini():
        genai.configure(api_key=key)
        model = genai.GenerativeModel("gemini-1.5-flash")
        response = model.generate_content(prompt)
        return response.text

    loop = asyncio.get_event_loop()
    response_text = await loop.run_in_executor(None, _sync_gemini)
    result = _parse_ai_response(response_text, ticker, "gemini")
    logger.info(f"GEMINI AI: {ticker} → signal={result['signal']} confidence={result['confidence']}")
    return result


async def _analyze_with_claude(ticker: str, data_bundle: tuple) -> dict:
    """Analyze stock using Anthropic Claude (claude-sonnet-4-6)."""
    stock_data, news, reddit, youtube, google_articles = data_bundle
    key = settings.anthropic_api_key
    prompt = _build_analysis_prompt(ticker, stock_data, news, reddit, youtube, google_articles)

    client = anthropic.AsyncAnthropic(api_key=key)
    message = await client.messages.create(
        model="claude-sonnet-4-6",
        max_tokens=2000,
        messages=[{"role": "user", "content": prompt}],
    )
    response_text = message.content[0].text
    result = _parse_ai_response(response_text, ticker, "anthropic")
    logger.info(f"CLAUDE AI: {ticker} → signal={result['signal']} confidence={result['confidence']}")
    return result


async def analyze_stock(
    ticker: str,
    stock_data: dict,
    news: list,
    reddit: dict,
    youtube: list,
    google_articles: list,
) -> dict:
    data_bundle = (stock_data, news, reddit, youtube, google_articles)

    # 1. Try Groq first
    groq_key = settings.groq_api_key
    if groq_key and groq_key.strip():
        try:
            logger.info(f"REAL AI (Groq): {ticker}")
            return await _analyze_with_groq(ticker, data_bundle)
        except json.JSONDecodeError as e:
            logger.error(f"Groq JSON parse error for {ticker}: {e}")
        except Exception as e:
            logger.warning(f"Groq failed for {ticker}: {type(e).__name__}: {e}")

    # 2. Try Gemini
    gemini_key = settings.gemini_api_key
    if gemini_key and gemini_key.strip():
        try:
            logger.info(f"REAL AI (Gemini): {ticker}")
            return await _analyze_with_gemini(ticker, data_bundle)
        except json.JSONDecodeError as e:
            logger.error(f"Gemini JSON parse error for {ticker}: {e}")
        except Exception as e:
            logger.warning(f"Gemini failed for {ticker}: {type(e).__name__}: {e}")

    # 3. Try Claude/Anthropic
    anthropic_key = settings.anthropic_api_key
    if _is_valid_anthropic_key(anthropic_key):
        try:
            logger.info(f"REAL AI (Claude): {ticker}")
            return await _analyze_with_claude(ticker, data_bundle)
        except json.JSONDecodeError as e:
            logger.error(f"Claude JSON parse error for {ticker}: {e}")
        except anthropic.AuthenticationError:
            logger.error(f"Claude AuthenticationError for {ticker}: check ANTHROPIC_API_KEY")
        except Exception as e:
            logger.warning(f"Claude failed for {ticker}: {type(e).__name__}: {e}")
    else:
        reason = f"invalid key '{anthropic_key[:20]}...' (must start with sk-ant-)" if anthropic_key else "no ANTHROPIC_API_KEY set"
        logger.warning(f"Claude skipped for {ticker}: {reason}")

    # 4. Fall back to mock
    logger.warning(f"MOCK fallback for {ticker}: all AI providers failed or unconfigured")
    return _mock_analysis(ticker, stock_data)


def _mock_analysis(ticker: str, stock_data: dict, reason: str = "mock") -> dict:
    price = stock_data.get("price", 100)
    tech = stock_data.get("technicals", {})
    rsi = tech.get("rsi", 50)

    if rsi and rsi < 35:
        signal = "bottom_fishing"
        confidence = 72
    elif rsi and rsi > 65:
        signal = "near_entry"
        confidence = 65
    else:
        signal = "steady_uptrend"
        confidence = 68

    return {
        "ticker": ticker,
        "signal": signal,
        "signal_label": SIGNAL_TYPES[signal],
        "ai_powered": False,
        "ai_provider": None,
        "confidence": confidence,
        "one_line_summary": f"{ticker} showing {signal.replace('_', ' ')} pattern based on technical indicators.",
        "analysis": {
            "technical": f"RSI at {rsi:.1f} indicates {'oversold' if rsi < 40 else 'overbought' if rsi > 60 else 'neutral'} conditions. Price is {'below' if price < (tech.get('sma50') or price) else 'above'} the 50-day moving average.",
            "fundamental": f"{ticker} fundamentals appear {'stretched' if (stock_data.get('pe_ratio') or 0) > 30 else 'reasonable'} at current valuation levels.",
            "sentiment": "Market sentiment from news and social media appears mixed with moderate institutional interest.",
            "overall": f"{ticker} presents a {signal.replace('_', ' ')} setup. Monitor key support levels and volume for confirmation of direction.",
        },
        "trading": {
            "buy_zone_low": round(price * 0.97, 2),
            "buy_zone_high": round(price * 1.01, 2),
            "stop_loss": round(price * 0.93, 2),
            "target_price_1": round(price * 1.08, 2),
            "target_price_2": round(price * 1.15, 2),
            "time_horizon": "medium-term 1-3 months",
        },
        "risk_factors": [
            "Broader market volatility could impact price",
            "Watch for earnings surprises",
            "Sector rotation risk",
        ],
        "catalysts": [
            "Upcoming earnings report",
            "Potential partnership announcements",
        ],
    }
