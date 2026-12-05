"""
Central data aggregator — fetches all data sources concurrently
and stores results in an in-memory cache for WebSocket broadcast.
"""
import asyncio
import time
import logging
from typing import Optional
from .stock_data import fetch_multiple_stocks, fetch_stock_data
from .news_service import fetch_news, fetch_google_articles
from .youtube_service import fetch_youtube_videos
from .reddit_service import fetch_reddit_sentiment
from .finnhub_news import get_finnhub_news, get_earnings_calendar
from .ai_analysis import analyze_stock

logger = logging.getLogger(__name__)

# In-memory cache: { ticker -> { stock, news, reddit, youtube, analysis, updated_at } }
_cache: dict[str, dict] = {}
_last_full_refresh: float = 0
# Tickers currently on the watchlist. `None` = not initialised yet (list everything).
# Tickers opened on demand (search / deep link) are cached but must not be listed,
# and tickers rotated out by the scanner must disappear from the summary list.
_active: Optional[set] = None
SPARK_POINTS = 30


def set_active_tickers(tickers: list) -> None:
    global _active
    _active = set(tickers)


def evict(ticker: str) -> None:
    _cache.pop(ticker, None)
CACHE_TTL = 300  # seconds (5 min) — Claude API called once per 5 min per ticker


async def refresh_ticker(ticker: str) -> dict:
    """Fetch all data for a single ticker and update cache."""
    try:
        # Fetch stock data first
        stock_data = await fetch_stock_data(ticker, period="1y")
        if "error" in stock_data:
            logger.warning(f"Stock data error for {ticker}: {stock_data['error']}")
            return _cache.get(ticker, {"ticker": ticker, "error": stock_data["error"]})

        company_name = stock_data.get("company_name", "")

        # Fetch all supporting data concurrently
        news_task = asyncio.create_task(fetch_news(ticker, company_name))
        reddit_task = asyncio.create_task(fetch_reddit_sentiment(ticker))
        youtube_task = asyncio.create_task(fetch_youtube_videos(ticker, company_name))
        google_task = asyncio.create_task(fetch_google_articles(ticker))
        finnhub_task = asyncio.create_task(get_finnhub_news(ticker))
        earnings_task = asyncio.create_task(get_earnings_calendar(ticker))

        news, reddit, youtube, google_articles, finnhub_news, earnings_result = await asyncio.gather(
            news_task, reddit_task, youtube_task, google_task, finnhub_task, earnings_task,
            return_exceptions=True
        )

        # Handle exceptions from gather
        news = news if not isinstance(news, Exception) else []
        reddit = reddit if not isinstance(reddit, Exception) else {"overall_sentiment": "neutral", "posts": []}
        youtube = youtube if not isinstance(youtube, Exception) else []
        google_articles = google_articles if not isinstance(google_articles, Exception) else []
        finnhub_news = finnhub_news if not isinstance(finnhub_news, Exception) else []
        earnings_result = earnings_result if not isinstance(earnings_result, Exception) else None

        # Merge Finnhub news into main news list (deduplicate by title)
        existing_titles = {n.get("title", "") for n in news}
        for item in finnhub_news:
            if item.get("title", "") not in existing_titles:
                news.insert(0, item)  # Finnhub news first (most recent)
                existing_titles.add(item["title"])

        # AI Analysis
        analysis = await analyze_stock(ticker, stock_data, news, reddit, youtube, google_articles)

        # Hook: paper trading signal
        try:
            import scheduler as sched
            price = stock_data.get("price", 0)
            signal = analysis.get("signal", "unknown")
            confidence = analysis.get("confidence", 0)
            if price and signal != "unknown":
                asyncio.create_task(sched.process_paper_signal(ticker, price, signal, confidence, stock_data))
        except Exception:
            pass

        result = {
            "ticker": ticker,
            "stock": stock_data,
            "news": news,
            "reddit": reddit,
            "youtube": youtube,
            "google_articles": google_articles,
            "analysis": analysis,
            "earnings": earnings_result,
            "updated_at": time.time(),
        }

        _cache[ticker] = result
        return result

    except Exception as e:
        logger.error(f"Aggregator error for {ticker}: {e}")
        return _cache.get(ticker, {"ticker": ticker, "error": str(e)})


async def refresh_all_tickers(tickers: list[str]) -> dict[str, dict]:
    """Refresh all tickers with some concurrency control."""
    semaphore = asyncio.Semaphore(5)

    async def bounded_refresh(t: str):
        async with semaphore:
            return await refresh_ticker(t)

    tasks = [bounded_refresh(t) for t in tickers]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    return {
        ticker: (result if not isinstance(result, Exception) else {"ticker": ticker, "error": str(result)})
        for ticker, result in zip(tickers, results)
    }


def get_cached(ticker: str) -> Optional[dict]:
    entry = _cache.get(ticker)
    if entry and (time.time() - entry.get("updated_at", 0)) < CACHE_TTL:
        return entry
    return None  # expired or missing — caller should refresh


def get_all_cached() -> dict[str, dict]:
    return dict(_cache)


def _calc_above_sma200(stock: dict) -> Optional[bool]:
    price = stock.get("price")
    tech = stock.get("technicals", {})
    sma200 = tech.get("sma200")
    if price is None or sma200 is None:
        return None
    return price > sma200


def _calc_golden_cross(stock: dict) -> Optional[bool]:
    tech = stock.get("technicals", {})
    sma50 = tech.get("sma50")
    sma200 = tech.get("sma200")
    if sma50 is None or sma200 is None:
        return None
    return sma50 > sma200


def _spark(stock: dict) -> list:
    """Last ~30 daily closes for the list sparkline."""
    bars = stock.get("ohlcv") or []
    return [round(b["close"], 2) for b in bars[-SPARK_POINTS:] if b.get("close") is not None]


def _week52_position(stock: dict) -> Optional[float]:
    """Where the price sits in its 52-week range, 0–100."""
    price, hi, lo = stock.get("price"), stock.get("week52_high"), stock.get("week52_low")
    if price is None or hi is None or lo is None or hi <= lo:
        return None
    return round(max(0.0, min(100.0, (price - lo) / (hi - lo) * 100)), 1)


def _volume_ratio(stock: dict) -> Optional[float]:
    vol, avg = stock.get("volume"), stock.get("avg_volume")
    if not vol or not avg:
        return None
    return round(vol / avg, 2)


def get_summary_list() -> list[dict]:
    """Return lightweight summary list for the left panel (watchlist tickers only)."""
    summaries = []
    for ticker, data in _cache.items():
        if _active is not None and ticker not in _active:
            continue
        stock = data.get("stock", {})
        analysis = data.get("analysis", {})
        tech = stock.get("technicals", {})
        summaries.append({
            "ticker": ticker,
            "company_name": stock.get("company_name", ticker),
            "price": stock.get("price"),
            "change": stock.get("change"),
            "change_pct": stock.get("change_pct"),
            "signal": analysis.get("signal", "unknown"),
            "signal_label": analysis.get("signal_label", ""),
            "confidence": analysis.get("confidence", 0),
            "one_line_summary": analysis.get("one_line_summary", ""),
            "updated_at": data.get("updated_at"),
            "ai_powered": analysis.get("ai_powered"),
            "ai_provider": analysis.get("ai_provider"),
            "above_sma200": _calc_above_sma200(stock),
            "golden_cross": _calc_golden_cross(stock),
            "earnings_days": data.get("earnings", {}).get("days_until") if data.get("earnings") else None,
            "sector": stock.get("sector") or "",
            "market_cap": stock.get("market_cap"),
            "rsi": tech.get("rsi"),
            "volume_ratio": _volume_ratio(stock),
            "week52_position": _week52_position(stock),
            "spark": _spark(stock),
        })
    summaries.sort(key=lambda x: x.get("confidence", 0), reverse=True)
    return summaries
