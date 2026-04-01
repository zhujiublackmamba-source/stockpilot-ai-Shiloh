import httpx
from typing import Optional
from config import settings
import logging

logger = logging.getLogger(__name__)

SEARCH_QUERIES = [
    "stock analysis today",
    "best stocks to buy this week",
    "stock market breakdown",
]


async def fetch_youtube_videos(ticker: str, company_name: str = "") -> list[dict]:
    """Search YouTube for stock analysis videos"""
    if not settings.youtube_api_key or settings.youtube_api_key.startswith("your_"):
        return []  # No fake data — return empty when API not configured

    query = f"{ticker} {company_name} stock analysis 2025".strip()
    url = "https://www.googleapis.com/youtube/v3/search"
    params = {
        "key": settings.youtube_api_key,
        "q": query,
        "part": "snippet",
        "type": "video",
        "order": "relevance",
        "maxResults": 5,
        "publishedAfter": "2025-01-01T00:00:00Z",
        "relevanceLanguage": "en",
    }

    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(url, params=params)
            resp.raise_for_status()
            data = resp.json()
            items = data.get("items", [])
            return [
                {
                    "video_id": item["id"]["videoId"],
                    "title": item["snippet"]["title"],
                    "channel": item["snippet"]["channelTitle"],
                    "description": item["snippet"]["description"][:200],
                    "published_at": item["snippet"]["publishedAt"],
                    "thumbnail": item["snippet"]["thumbnails"].get("medium", {}).get("url", ""),
                    "url": f"https://www.youtube.com/watch?v={item['id']['videoId']}",
                }
                for item in items
            ]
    except Exception as e:
        logger.warning(f"YouTube API error for {ticker}: {e}")
        return []  # No fake data on error


async def fetch_market_sentiment_videos() -> list[dict]:
    """Fetch general market sentiment videos"""
    if not settings.youtube_api_key:
        return []

    results = []
    for query in SEARCH_QUERIES[:2]:
        try:
            url = "https://www.googleapis.com/youtube/v3/search"
            params = {
                "key": settings.youtube_api_key,
                "q": query,
                "part": "snippet",
                "type": "video",
                "order": "viewCount",
                "maxResults": 3,
                "publishedAfter": "2025-03-01T00:00:00Z",
            }
            async with httpx.AsyncClient(timeout=10) as client:
                resp = await client.get(url, params=params)
                data = resp.json()
                for item in data.get("items", []):
                    results.append({
                        "video_id": item["id"]["videoId"],
                        "title": item["snippet"]["title"],
                        "channel": item["snippet"]["channelTitle"],
                        "thumbnail": item["snippet"]["thumbnails"].get("medium", {}).get("url", ""),
                        "url": f"https://www.youtube.com/watch?v={item['id']['videoId']}",
                        "query": query,
                    })
        except Exception as e:
            logger.warning(f"YouTube market sentiment error: {e}")

    return results[:6]


def _mock_videos(ticker: str) -> list[dict]:
    return [
        {
            "video_id": "dQw4w9WgXcQ",
            "title": f"{ticker} Technical Analysis - Key Levels to Watch",
            "channel": "StockAnalysis Pro",
            "description": f"Deep dive into {ticker}'s chart patterns and potential price targets...",
            "published_at": "2025-03-15T14:00:00Z",
            "thumbnail": f"https://img.youtube.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
            "url": f"https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        },
        {
            "video_id": "oHg5SJYRHA0",
            "title": f"Why {ticker} Could Break Out Soon",
            "channel": "TradingView Analysis",
            "description": f"Examining the bullish case for {ticker} heading into earnings...",
            "published_at": "2025-03-14T18:00:00Z",
            "thumbnail": f"https://img.youtube.com/vi/oHg5SJYRHA0/mqdefault.jpg",
            "url": f"https://www.youtube.com/watch?v=oHg5SJYRHA0",
        },
    ]
