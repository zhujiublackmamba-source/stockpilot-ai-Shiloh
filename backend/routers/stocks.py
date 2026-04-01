from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db, WatchlistItem
from services.data_aggregator import get_cached, get_all_cached, get_summary_list, refresh_ticker
from services.stock_data import fetch_stock_data
from pydantic import BaseModel
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/stocks", tags=["stocks"])


class WatchlistAdd(BaseModel):
    ticker: str
    max_position_size: float = 1000.0


@router.get("/summary")
async def get_summary():
    """Get lightweight summary list for all watched stocks."""
    return {"stocks": get_summary_list()}


@router.get("/watchlist")
async def get_watchlist(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.is_active == True))
    items = result.scalars().all()
    return {"tickers": [
        {"ticker": i.ticker, "max_position_size": i.max_position_size, "is_manual": bool(i.is_manual)}
        for i in items
    ]}


@router.post("/watchlist")
async def add_to_watchlist(body: WatchlistAdd, db: AsyncSession = Depends(get_db)):
    ticker = body.ticker.upper().strip()
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == ticker))
    existing = result.scalar_one_or_none()
    if existing:
        existing.is_active = True
        existing.is_manual = True   # user explicitly added → pin it
        existing.max_position_size = body.max_position_size
    else:
        db.add(WatchlistItem(ticker=ticker, max_position_size=body.max_position_size, is_manual=True))
    await db.commit()
    return {"success": True, "ticker": ticker}


@router.delete("/watchlist/{ticker}")
async def remove_from_watchlist(ticker: str, db: AsyncSession = Depends(get_db)):
    ticker = ticker.upper()
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == ticker))
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(404, f"{ticker} not in watchlist")
    item.is_active = False
    await db.commit()
    return {"success": True}


@router.post("/watchlist/{ticker}/pin")
async def pin_watchlist_item(ticker: str, db: AsyncSession = Depends(get_db)):
    """Convert an auto-added item to manually pinned (immune to scanner replacement)."""
    ticker = ticker.upper()
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == ticker))
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(404, f"{ticker} not in watchlist")
    item.is_manual = True
    await db.commit()
    return {"success": True, "ticker": ticker, "is_manual": True}


@router.get("/{ticker}")
async def get_ticker_detail(
    ticker: str,
    period: str = Query("3mo", regex="^(1d|5d|1mo|3mo|6mo|1y|2y|5y)$"),
):
    """Get full detail for a single ticker (uses cache or fetches fresh)."""
    ticker = ticker.upper()
    cached = get_cached(ticker)
    if cached:
        return cached

    # Not in cache — fetch on demand
    data = await refresh_ticker(ticker)
    return data


@router.post("/{ticker}/refresh")
async def force_refresh_ticker(ticker: str):
    ticker = ticker.upper()
    data = await refresh_ticker(ticker)
    return data


@router.get("/{ticker}/ohlcv")
async def get_ohlcv(
    ticker: str,
    period: str = Query("3mo", regex="^(1d|5d|1mo|3mo|6mo|1y|2y|5y)$"),
    interval: str = Query("1d"),
):
    """Get OHLCV candle data for chart."""
    ticker = ticker.upper()
    data = await fetch_stock_data(ticker, period=period, interval=interval)
    if "error" in data:
        raise HTTPException(400, data["error"])
    return {
        "ticker": ticker,
        "period": period,
        "interval": interval,
        "ohlcv": data.get("ohlcv", []),
        "technicals": data.get("technicals", {}),
    }
