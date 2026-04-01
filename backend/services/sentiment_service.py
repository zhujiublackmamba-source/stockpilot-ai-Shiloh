"""Market sentiment aggregator — CNN Fear & Greed, Reddit trending tickers, news sentiment via Groq."""

import asyncio
import json
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple

from config import settings

logger = logging.getLogger(__name__)

_executor = ThreadPoolExecutor(max_workers=3)

# ---------------------------------------------------------------------------
# Simple dict cache with timestamps (same pattern as fred_service)
# ---------------------------------------------------------------------------
_cache: Dict[str, Tuple[float, object]] = {}

FEAR_GREED_TTL = 3600        # 1 hour
NEWS_SENTIMENT_TTL = 7200    # 2 hours
REDDIT_TRENDING_TTL = 1800   # 30 minutes


def _cache_get(key: str, ttl: float) -> Optional[object]:
    entry = _cache.get(key)
    if entry and (time.time() - entry[0]) < ttl:
        return entry[1]
    return None


def _cache_set(key: str, value: object) -> None:
    _cache[key] = (time.time(), value)


# ---------------------------------------------------------------------------
# 1. CNN Fear & Greed Index
# ---------------------------------------------------------------------------
def _fetch_fear_greed_sync() -> dict:
    """Fetch CNN Fear & Greed Index via direct HTTP (fear-greed lib needs Python 3.10+)."""
    import httpx

    url = "https://production.dataviz.cnn.io/index/fearandgreed/graphdata"
    headers = {"User-Agent": "Mozilla/5.0 StockPilot/1.0"}
    resp = httpx.get(url, headers=headers, timeout=10)
    resp.raise_for_status()
    data = resp.json()
    fg = data.get("fear_and_greed", {})
    score = fg.get("score", 50)
    rating = fg.get("rating", "Neutral")
    return {
        "value": round(score, 1),
        "description": rating,
        "last_update": datetime.now(timezone.utc).isoformat(),
    }


async def get_fear_greed() -> dict:
    cached = _cache_get("fear_greed", FEAR_GREED_TTL)
    if cached is not None:
        return cached  # type: ignore[return-value]

    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(_executor, _fetch_fear_greed_sync)
        _cache_set("fear_greed", result)
        return result
    except Exception as e:
        logger.warning(f"Fear & Greed fetch failed: {e}")
        return {"value": None, "description": "unavailable", "error": str(e)}


# ---------------------------------------------------------------------------
# 2. Reddit Trending Tickers
# ---------------------------------------------------------------------------
# Common words that look like tickers but aren't
_TICKER_BLACKLIST = {
    "I", "A", "AM", "PM", "CEO", "CFO", "CTO", "DD", "EPS", "ETF",
    "FDA", "FOMO", "FUD", "GDP", "IMO", "IPO", "LLC", "LOL", "LMAO",
    "OTC", "PE", "SEC", "USA", "WSB", "YOLO", "THE", "FOR", "AND",
    "ARE", "BUT", "NOT", "YOU", "ALL", "CAN", "HAD", "HER", "WAS",
    "ONE", "OUR", "OUT", "HAS", "HIS", "HOW", "ITS", "MAY", "NEW",
    "NOW", "OLD", "SEE", "WAY", "WHO", "DID", "GET", "LET", "SAY",
    "SHE", "TOO", "USE", "DAD", "MOM", "ANY", "BIG", "TIP", "RUN",
    "RED", "TOP", "LOW", "HIGH", "JUST", "LIKE", "LONG", "GOOD",
    "OVER", "SUCH", "TAKE", "YEAR", "THEM", "SOME", "TIME", "VERY",
    "WHEN", "COME", "BEEN", "HAVE", "MUCH", "THEN", "WILL", "WITH",
    "EACH", "MAKE", "MANY", "ONLY", "ALSO", "BACK", "CALL", "EVEN",
    "HOLD", "KEEP", "LAST", "LOOK", "MADE", "MOVE", "MUST", "NAME",
    "NEXT", "PART", "REAL", "SELL", "SHOW", "SIDE", "STOP", "TURN",
    "WEEK", "BEST", "EVER", "FREE", "HELP", "MOAT", "PLAY", "RISK",
    "SAFE", "SURE", "WELL", "WORK", "EDIT", "PUMP", "DUMP", "FUND",
    "BEAR", "BULL", "CASH", "DEBT", "GAIN", "LOSS", "MOON",
}

BULLISH_KEYWORDS = ["buy", "long", "calls", "moon", "bull", "rocket", "yolo", "diamond"]
BEARISH_KEYWORDS = ["sell", "short", "puts", "bear", "crash", "dump", "tank", "drill"]

_TICKER_PATTERN = re.compile(r'\$([A-Z]{2,5})\b')
_STANDALONE_PATTERN = re.compile(r'\b([A-Z]{2,5})\b')


def _extract_tickers(text: str) -> List[str]:
    """Extract ticker-like symbols from text."""
    tickers: List[str] = []
    # $AAPL style
    for m in _TICKER_PATTERN.finditer(text):
        sym = m.group(1)
        if sym not in _TICKER_BLACKLIST:
            tickers.append(sym)
    # Standalone uppercase words
    for m in _STANDALONE_PATTERN.finditer(text):
        sym = m.group(1)
        if sym not in _TICKER_BLACKLIST and sym not in tickers:
            tickers.append(sym)
    return tickers


def _sentiment_hint(text: str) -> str:
    text_lower = text.lower()
    bull = sum(1 for kw in BULLISH_KEYWORDS if kw in text_lower)
    bear = sum(1 for kw in BEARISH_KEYWORDS if kw in text_lower)
    if bull > bear:
        return "bullish"
    elif bear > bull:
        return "bearish"
    return "neutral"


def _scan_reddit_trending_sync() -> List[dict]:
    """Scan subreddits for trending tickers. Blocking — run in executor."""
    import praw

    if not settings.reddit_client_id or not settings.reddit_client_secret:
        return []

    reddit = praw.Reddit(
        client_id=settings.reddit_client_id,
        client_secret=settings.reddit_client_secret,
        user_agent=settings.reddit_user_agent,
    )

    ticker_data: Dict[str, Dict[str, int]] = {}  # ticker -> {count, bullish, bearish}
    cutoff = datetime.now(timezone.utc) - timedelta(hours=24)

    for sub_name in ["wallstreetbets", "stocks", "investing"]:
        try:
            subreddit = reddit.subreddit(sub_name)
            for post in subreddit.hot(limit=25):
                created = datetime.fromtimestamp(post.created_utc, tz=timezone.utc)
                if created < cutoff:
                    continue

                full_text = post.title + " " + (post.selftext[:500] if post.selftext else "")
                tickers = _extract_tickers(full_text)
                hint = _sentiment_hint(full_text)

                for t in tickers:
                    if t not in ticker_data:
                        ticker_data[t] = {"count": 0, "bullish": 0, "bearish": 0}
                    ticker_data[t]["count"] += 1
                    if hint == "bullish":
                        ticker_data[t]["bullish"] += 1
                    elif hint == "bearish":
                        ticker_data[t]["bearish"] += 1
        except Exception as e:
            logger.warning(f"Reddit scan r/{sub_name} failed: {e}")

    # Sort by mention count, return top 10
    sorted_tickers = sorted(ticker_data.items(), key=lambda x: x[1]["count"], reverse=True)[:10]
    results: List[dict] = []
    for ticker, data in sorted_tickers:
        bull = data["bullish"]
        bear = data["bearish"]
        if bull > bear:
            hint = "bullish"
        elif bear > bull:
            hint = "bearish"
        else:
            hint = "neutral"
        results.append({
            "ticker": ticker,
            "mentions": data["count"],
            "sentiment_hint": hint,
            "bullish_count": bull,
            "bearish_count": bear,
        })
    return results


async def get_reddit_trending() -> List[dict]:
    cached = _cache_get("reddit_trending", REDDIT_TRENDING_TTL)
    if cached is not None:
        return cached  # type: ignore[return-value]

    if not settings.reddit_client_id or not settings.reddit_client_secret:
        return []

    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(_executor, _scan_reddit_trending_sync)
        _cache_set("reddit_trending", result)
        return result
    except Exception as e:
        logger.warning(f"Reddit trending scan failed: {e}")
        return []


def _get_reddit_mentions_for_ticker_sync(ticker: str) -> dict:
    """Get Reddit mentions for a specific ticker. Blocking — run in executor."""
    import praw

    if not settings.reddit_client_id or not settings.reddit_client_secret:
        return {"ticker": ticker, "mentions": 0, "posts": []}

    reddit = praw.Reddit(
        client_id=settings.reddit_client_id,
        client_secret=settings.reddit_client_secret,
        user_agent=settings.reddit_user_agent,
    )

    posts: List[dict] = []
    for sub_name in ["wallstreetbets", "stocks", "investing"]:
        try:
            subreddit = reddit.subreddit(sub_name)
            for post in subreddit.search(ticker, limit=10, time_filter="week", sort="hot"):
                hint = _sentiment_hint(post.title + " " + (post.selftext[:300] if post.selftext else ""))
                posts.append({
                    "title": post.title,
                    "subreddit": sub_name,
                    "score": post.score,
                    "num_comments": post.num_comments,
                    "sentiment_hint": hint,
                })
        except Exception as e:
            logger.warning(f"Reddit search r/{sub_name} for {ticker}: {e}")

    posts.sort(key=lambda x: x["score"], reverse=True)
    return {"ticker": ticker, "mentions": len(posts), "posts": posts[:10]}


async def get_reddit_mentions(ticker: str) -> dict:
    cache_key = f"reddit_mentions_{ticker}"
    cached = _cache_get(cache_key, REDDIT_TRENDING_TTL)
    if cached is not None:
        return cached  # type: ignore[return-value]

    if not settings.reddit_client_id or not settings.reddit_client_secret:
        return {"ticker": ticker, "mentions": 0, "posts": []}

    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(_executor, _get_reddit_mentions_for_ticker_sync, ticker)
        _cache_set(cache_key, result)
        return result
    except Exception as e:
        logger.warning(f"Reddit mentions for {ticker} failed: {e}")
        return {"ticker": ticker, "mentions": 0, "posts": []}


# ---------------------------------------------------------------------------
# 3. News Sentiment (Finnhub headlines + Groq or keyword fallback)
# ---------------------------------------------------------------------------
def _keyword_sentiment_score(headline: str) -> float:
    """Simple keyword-based sentiment score 1-10."""
    text_lower = headline.lower()
    positive = ["surge", "rally", "gain", "soar", "jump", "rise", "bull", "upgrade",
                "beat", "strong", "growth", "profit", "record", "high", "boost", "buy"]
    negative = ["drop", "fall", "crash", "plunge", "decline", "bear", "downgrade",
                "miss", "weak", "loss", "cut", "sell", "low", "fear", "risk", "warn"]

    pos = sum(1 for w in positive if w in text_lower)
    neg = sum(1 for w in negative if w in text_lower)

    if pos == 0 and neg == 0:
        return 5.0
    score = 5.0 + (pos - neg) * 1.5
    return max(1.0, min(10.0, score))


async def _analyze_headlines_groq(headlines: List[str]) -> List[float]:
    """Use Groq llama-3.1-8b-instant to score headlines. Returns list of 1-10 scores."""
    from groq import Groq

    key = settings.groq_api_key
    if not key or not key.strip():
        return [_keyword_sentiment_score(h) for h in headlines]

    numbered = "\n".join(f"{i+1}. {h}" for i, h in enumerate(headlines[:10]))
    prompt = (
        "Rate each headline 1-10 (1=very bearish, 5=neutral, 10=very bullish). "
        "Return JSON array of scores only.\n\n" + numbered
    )

    def _sync_call() -> List[float]:
        client = Groq(api_key=key)
        completion = client.chat.completions.create(
            model="llama-3.1-8b-instant",
            messages=[{"role": "user", "content": prompt}],
            temperature=0.1,
            max_tokens=200,
        )
        text = completion.choices[0].message.content.strip()
        # Extract JSON array from response
        match = re.search(r'\[[\d\s,\.]+\]', text)
        if match:
            scores = json.loads(match.group())
            return [max(1.0, min(10.0, float(s))) for s in scores]
        return []

    try:
        loop = asyncio.get_event_loop()
        scores = await loop.run_in_executor(_executor, _sync_call)
        if len(scores) == len(headlines[:10]):
            return scores
        # If count mismatch, fall back to keyword
        logger.warning("Groq returned mismatched score count, falling back to keyword sentiment")
        return [_keyword_sentiment_score(h) for h in headlines]
    except Exception as e:
        logger.warning(f"Groq headline analysis failed: {e}")
        return [_keyword_sentiment_score(h) for h in headlines]


async def get_news_sentiment(ticker: str) -> dict:
    """Get sentiment analysis for a ticker's recent news headlines."""
    cache_key = f"news_sentiment_{ticker}"
    cached = _cache_get(cache_key, NEWS_SENTIMENT_TTL)
    if cached is not None:
        return cached  # type: ignore[return-value]

    from services.finnhub_news import get_finnhub_news

    try:
        news = await get_finnhub_news(ticker)
        if not news:
            return {"ticker": ticker, "headlines_analyzed": 0, "avg_score": 5.0,
                    "sentiment": "neutral", "scores": []}

        headlines = [item["title"] for item in news if item.get("title")]
        if not headlines:
            return {"ticker": ticker, "headlines_analyzed": 0, "avg_score": 5.0,
                    "sentiment": "neutral", "scores": []}

        scores = await _analyze_headlines_groq(headlines)
        avg = sum(scores) / len(scores) if scores else 5.0

        if avg >= 7.0:
            sentiment_label = "bullish"
        elif avg <= 3.5:
            sentiment_label = "bearish"
        else:
            sentiment_label = "neutral"

        result = {
            "ticker": ticker,
            "headlines_analyzed": len(headlines),
            "avg_score": round(avg, 2),
            "sentiment": sentiment_label,
            "scores": [
                {"headline": h, "score": round(s, 1)}
                for h, s in zip(headlines, scores)
            ],
        }
        _cache_set(cache_key, result)
        return result
    except Exception as e:
        logger.error(f"News sentiment for {ticker} failed: {e}")
        return {"ticker": ticker, "headlines_analyzed": 0, "avg_score": 5.0,
                "sentiment": "neutral", "error": str(e)}


# ---------------------------------------------------------------------------
# 4. Main endpoint functions
# ---------------------------------------------------------------------------
async def get_market_sentiment() -> dict:
    """Aggregate market sentiment: Fear & Greed + Reddit trending + overall."""
    fear_greed_result: dict = {}
    reddit_trending: List[dict] = []

    # Fetch in parallel
    tasks = [get_fear_greed(), get_reddit_trending()]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    if isinstance(results[0], Exception):
        logger.error(f"Fear & Greed error: {results[0]}")
        fear_greed_result = {"value": None, "description": "unavailable"}
    else:
        fear_greed_result = results[0]

    if isinstance(results[1], Exception):
        logger.error(f"Reddit trending error: {results[1]}")
        reddit_trending = []
    else:
        reddit_trending = results[1]

    # Compute overall sentiment
    signals: List[str] = []
    fg_value = fear_greed_result.get("value")
    if fg_value is not None:
        if fg_value <= 25:
            signals.append("bearish")
        elif fg_value >= 75:
            signals.append("bullish")
        else:
            signals.append("neutral")

    if reddit_trending:
        bull_count = sum(1 for t in reddit_trending if t.get("sentiment_hint") == "bullish")
        bear_count = sum(1 for t in reddit_trending if t.get("sentiment_hint") == "bearish")
        if bull_count > bear_count:
            signals.append("bullish")
        elif bear_count > bull_count:
            signals.append("bearish")
        else:
            signals.append("neutral")

    if not signals:
        overall = "neutral"
    else:
        bull_s = signals.count("bullish")
        bear_s = signals.count("bearish")
        if bull_s > bear_s:
            overall = "bullish"
        elif bear_s > bull_s:
            overall = "bearish"
        else:
            overall = "neutral"

    return {
        "fear_greed": fear_greed_result,
        "reddit_trending": reddit_trending,
        "overall_sentiment": overall,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


async def get_ticker_sentiment(ticker: str) -> dict:
    """Get sentiment for a specific ticker from news + Reddit."""
    news_result: dict = {}
    reddit_result: dict = {}

    tasks = [get_news_sentiment(ticker), get_reddit_mentions(ticker)]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    if isinstance(results[0], Exception):
        logger.error(f"News sentiment error for {ticker}: {results[0]}")
        news_result = {"ticker": ticker, "headlines_analyzed": 0,
                       "avg_score": 5.0, "sentiment": "neutral"}
    else:
        news_result = results[0]

    if isinstance(results[1], Exception):
        logger.error(f"Reddit mentions error for {ticker}: {results[1]}")
        reddit_result = {"ticker": ticker, "mentions": 0, "posts": []}
    else:
        reddit_result = results[1]

    # Combined sentiment
    signals: List[str] = []
    news_sent = news_result.get("sentiment", "neutral")
    if news_sent != "neutral":
        signals.append(news_sent)

    reddit_posts = reddit_result.get("posts", [])
    if reddit_posts:
        bull = sum(1 for p in reddit_posts if p.get("sentiment_hint") == "bullish")
        bear = sum(1 for p in reddit_posts if p.get("sentiment_hint") == "bearish")
        if bull > bear:
            signals.append("bullish")
        elif bear > bull:
            signals.append("bearish")

    if not signals:
        combined = "neutral"
    else:
        combined = "bullish" if signals.count("bullish") > signals.count("bearish") else (
            "bearish" if signals.count("bearish") > signals.count("bullish") else "neutral"
        )

    return {
        "ticker": ticker,
        "news_sentiment": news_result,
        "reddit_mentions": reddit_result,
        "combined_sentiment": combined,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
