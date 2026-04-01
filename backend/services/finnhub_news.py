"""Finnhub 免费新闻 API — 60次/分钟，无需信用卡"""
import logging
from datetime import datetime, timedelta
from typing import Optional

import httpx

from config import settings

logger = logging.getLogger(__name__)


async def get_finnhub_news(ticker: str) -> list:
    """获取 Finnhub 真实新闻。免费 60次/分钟。返回最多5条最新新闻。"""
    key = settings.finnhub_api_key
    if not key or key.strip() in ("", "your_finnhub_key"):
        return []

    today = datetime.now().strftime("%Y-%m-%d")
    week_ago = (datetime.now() - timedelta(days=7)).strftime("%Y-%m-%d")
    url = "https://finnhub.io/api/v1/company-news"
    params = {"symbol": ticker, "from": week_ago, "to": today, "token": key}

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get(url, params=params)
            r.raise_for_status()
            data = r.json()
            if not isinstance(data, list):
                return []
            news = []
            for item in data[:5]:
                sentiment_score = item.get("sentiment", 0) or 0
                news.append({
                    "title": item.get("headline", ""),
                    "summary": item.get("summary", "")[:200],
                    "source": item.get("source", "Finnhub"),
                    "url": item.get("url", ""),
                    "sentiment": "positive" if sentiment_score > 0 else ("negative" if sentiment_score < 0 else "neutral"),
                })
            return news
    except Exception as e:
        logger.debug(f"Finnhub news error for {ticker}: {e}")
        return []


async def get_earnings_calendar(ticker: str) -> Optional[dict]:
    """Get next earnings date from Finnhub"""
    key = settings.finnhub_api_key
    if not key or key.strip() in ("", "your_finnhub_key"):
        return None
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            r = await client.get("https://finnhub.io/api/v1/calendar/earnings",
                                 params={"symbol": ticker, "token": key})
            data = r.json()
            for e in data.get("earningsCalendar", []):
                d = datetime.strptime(e["date"], "%Y-%m-%d").date()
                if d >= datetime.now().date():
                    days_until = (d - datetime.now().date()).days
                    return {
                        "date": e["date"],
                        "days_until": days_until,
                        "eps_estimate": e.get("epsEstimate"),
                        "warning": days_until <= 3,
                    }
    except Exception:
        pass
    return None
