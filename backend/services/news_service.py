import httpx
import asyncio
from datetime import datetime, timedelta
from typing import Optional
from config import settings
import logging

logger = logging.getLogger(__name__)


async def get_finnhub_news(ticker: str) -> list:
    """Fetch real news from Finnhub free API."""
    api_key = settings.finnhub_api_key
    if not api_key or not api_key.strip():
        return []

    to_date = datetime.now()
    from_date = to_date - timedelta(days=7)
    url = "https://finnhub.io/api/v1/company-news"
    params = {
        "symbol": ticker,
        "from": from_date.strftime("%Y-%m-%d"),
        "to": to_date.strftime("%Y-%m-%d"),
        "token": api_key,
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            articles = resp.json()
            return [
                {
                    "title": a.get("headline", ""),
                    "summary": a.get("summary", ""),
                    "url": a.get("url", ""),
                    "datetime": a.get("datetime", 0),
                    "source": a.get("source", "Finnhub"),
                    "sentiment": _quick_sentiment(a.get("headline", "") + " " + a.get("summary", "")),
                    "published_at": datetime.fromtimestamp(a.get("datetime", 0)).isoformat() if a.get("datetime") else "",
                }
                for a in (articles or [])
                if a.get("headline")
            ][:10]
    except Exception as e:
        logger.warning(f"Finnhub news error for {ticker}: {e}")
        return []


async def fetch_news(ticker: str, company_name: str = "") -> list[dict]:
    """Fetch news from NewsAPI and Finnhub, merged and deduplicated."""
    # Run both sources concurrently
    newsapi_task = asyncio.create_task(_fetch_newsapi(ticker, company_name))
    finnhub_task = asyncio.create_task(get_finnhub_news(ticker))
    newsapi_results, finnhub_results = await asyncio.gather(newsapi_task, finnhub_task, return_exceptions=True)

    if isinstance(newsapi_results, Exception):
        newsapi_results = []
    if isinstance(finnhub_results, Exception):
        finnhub_results = []

    # Merge: Finnhub first (usually more financial-specific), then NewsAPI
    combined = list(finnhub_results) + list(newsapi_results)
    # Deduplicate by title similarity
    seen_titles = set()
    deduped = []
    for item in combined:
        title_key = item.get("title", "")[:60].lower()
        if title_key not in seen_titles:
            seen_titles.add(title_key)
            deduped.append(item)
    return deduped[:15]


async def _fetch_newsapi(ticker: str, company_name: str = "") -> list[dict]:
    """Fetch news from NewsAPI."""
    if not settings.news_api_key:
        return _mock_news(ticker)

    query = f"{ticker} {company_name} stock".strip()
    url = "https://newsapi.org/v2/everything"
    params = {
        "q": query,
        "sortBy": "publishedAt",
        "pageSize": 10,
        "language": "en",
        "apiKey": settings.news_api_key,
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()
            articles = data.get("articles", [])
            return [
                {
                    "title": a.get("title", ""),
                    "source": a.get("source", {}).get("name", ""),
                    "url": a.get("url", ""),
                    "published_at": a.get("publishedAt", ""),
                    "description": a.get("description", ""),
                    "sentiment": _quick_sentiment(a.get("title", "") + " " + a.get("description", "")),
                }
                for a in articles if a.get("title")
            ]
    except Exception as e:
        logger.warning(f"NewsAPI error for {ticker}: {e}")
        return _mock_news(ticker)


async def fetch_google_articles(ticker: str) -> list[dict]:
    """Fetch articles via Google Custom Search API"""
    if not settings.google_api_key or not settings.google_cx:
        return []

    query = f"{ticker} stock analysis buy sell 2025"
    url = "https://www.googleapis.com/customsearch/v1"
    params = {
        "key": settings.google_api_key,
        "cx": settings.google_cx,
        "q": query,
        "num": 5,
        "dateRestrict": "w1",
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()
            items = data.get("items", [])
            return [
                {
                    "title": item.get("title", ""),
                    "url": item.get("link", ""),
                    "snippet": item.get("snippet", ""),
                    "source": item.get("displayLink", ""),
                }
                for item in items
            ]
    except Exception as e:
        logger.warning(f"Google Search error for {ticker}: {e}")
        return []


def _quick_sentiment(text: str) -> str:
    text_lower = text.lower()
    positive_words = ["surge", "rally", "gain", "buy", "bullish", "growth", "profit", "beat", "strong", "upgrade"]
    negative_words = ["drop", "fall", "crash", "sell", "bearish", "loss", "miss", "weak", "downgrade", "risk"]
    pos = sum(1 for w in positive_words if w in text_lower)
    neg = sum(1 for w in negative_words if w in text_lower)
    if pos > neg:
        return "positive"
    elif neg > pos:
        return "negative"
    return "neutral"


def _mock_news(ticker: str) -> list[dict]:
    return [
        {
            "title": f"{ticker}: Analysts Watch Key Support Levels",
            "source": "MarketWatch",
            "url": "#",
            "published_at": "2025-03-17T10:00:00Z",
            "description": f"Technical analysts are closely monitoring {ticker} as it approaches key support zones.",
            "sentiment": "neutral",
        },
        {
            "title": f"{ticker} Shows Resilience Amid Market Volatility",
            "source": "Seeking Alpha",
            "url": "#",
            "published_at": "2025-03-17T08:30:00Z",
            "description": f"{ticker} continues to demonstrate strength relative to broader market indices.",
            "sentiment": "positive",
        },
    ]
