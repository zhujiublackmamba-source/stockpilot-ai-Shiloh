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


import re
import asyncio

# 1–5 letters, optional class/suffix (BRK.B, BF-B), or an index/FX style symbol (^VIX).
_TICKER_RE = re.compile(r"^\^?[A-Z]{1,6}([.\-][A-Z]{1,2})?$")


def normalize_ticker(raw: str) -> str:
    """Upper-case + validate a user supplied symbol. Returns '' when it is not a symbol."""
    t = (raw or "").strip().upper()
    return t if _TICKER_RE.match(t) else ""


def _require_ticker(raw: str) -> str:
    t = normalize_ticker(raw)
    if not t:
        raise HTTPException(422, f"Invalid ticker symbol: {raw!r}")
    return t


class WatchlistAdd(BaseModel):
    ticker: str
    max_position_size: float = 1000.0


async def _sync_watchlist(db: AsyncSession, refresh: list | None = None) -> list:
    """Push the DB watchlist into the scheduler + aggregator, then notify clients.

    Without this, a ticker added from the UI was stored in the DB but never
    refreshed (the scheduler kept its start-up list), and a removed ticker stayed
    in the list forever.
    """
    import scheduler as sched
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.is_active == True))
    tickers = [i.ticker for i in result.scalars().all()]
    sched.set_watchlist(tickers)
    if refresh:
        asyncio.create_task(sched.refresh_and_broadcast(refresh))
    else:
        await sched.broadcast_summaries()
    return tickers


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
    ticker = _require_ticker(body.ticker)

    # Reject symbols that have no market data instead of silently storing junk.
    if not get_cached(ticker):
        data = await fetch_stock_data(ticker, period="5d")
        if "error" in data:
            raise HTTPException(404, f"No market data found for {ticker}")

    result = await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == ticker))
    existing = result.scalar_one_or_none()
    if existing:
        existing.is_active = True
        existing.is_manual = True   # user explicitly added → pin it
        existing.max_position_size = body.max_position_size
    else:
        db.add(WatchlistItem(ticker=ticker, max_position_size=body.max_position_size, is_manual=True))
    await db.commit()
    await _sync_watchlist(db, refresh=[ticker])
    return {"success": True, "ticker": ticker}


@router.delete("/watchlist/{ticker}")
async def remove_from_watchlist(ticker: str, db: AsyncSession = Depends(get_db)):
    ticker = _require_ticker(ticker)
    result = await db.execute(select(WatchlistItem).where(WatchlistItem.ticker == ticker))
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(404, f"{ticker} not in watchlist")
    item.is_active = False
    item.is_manual = False
    await db.commit()
    await _sync_watchlist(db)
    return {"success": True}


@router.post("/watchlist/{ticker}/pin")
async def pin_watchlist_item(ticker: str, db: AsyncSession = Depends(get_db)):
    """Convert an auto-added item to manually pinned (immune to scanner replacement)."""
    return await _set_pin(ticker, True, db)


@router.delete("/watchlist/{ticker}/pin")
async def unpin_watchlist_item(ticker: str, db: AsyncSession = Depends(get_db)):
    """Hand a pinned item back to the scanner (it may be rotated out on the next scan)."""
    return await _set_pin(ticker, False, db)


async def _set_pin(ticker: str, pinned: bool, db: AsyncSession):
    ticker = _require_ticker(ticker)
    result = await db.execute(select(WatchlistItem).where(
        WatchlistItem.ticker == ticker, WatchlistItem.is_active == True))
    item = result.scalar_one_or_none()
    if not item:
        raise HTTPException(404, f"{ticker} not in watchlist")
    item.is_manual = pinned
    await db.commit()
    return {"success": True, "ticker": ticker, "is_manual": pinned}


@router.get("/{ticker}")
async def get_ticker_detail(
    ticker: str,
    period: str = Query("3mo", pattern="^(1d|5d|1mo|3mo|6mo|1y|2y|5y)$"),
):
    """Get full detail for a single ticker (uses cache or fetches fresh)."""
    ticker = _require_ticker(ticker)
    cached = get_cached(ticker)
    if cached:
        return cached

    # Not in cache — fetch on demand
    data = await refresh_ticker(ticker)
    return data


@router.post("/{ticker}/refresh")
async def force_refresh_ticker(ticker: str):
    ticker = _require_ticker(ticker)
    data = await refresh_ticker(ticker)
    import scheduler as sched
    await sched.broadcast_summaries()   # keep the list in step with the detail view
    return data


@router.get("/{ticker}/ohlcv")
async def get_ohlcv(
    ticker: str,
    period: str = Query("3mo", pattern="^(1d|5d|1mo|3mo|6mo|1y|2y|5y)$"),
    interval: str = Query("1d", pattern="^(1m|2m|5m|15m|30m|60m|90m|1h|1d|5d|1wk|1mo|3mo)$"),
):
    """Get OHLCV candle data for chart."""
    ticker = _require_ticker(ticker)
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
