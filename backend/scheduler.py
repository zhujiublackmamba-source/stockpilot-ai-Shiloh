"""APScheduler background tasks."""
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.interval import IntervalTrigger
from services.data_aggregator import refresh_all_tickers
from services import robinhood_service as rh
import logging
import asyncio
import time as _time

logger = logging.getLogger(__name__)

scheduler = AsyncIOScheduler()
_watchlist: list = []
_ws_broadcast_fn = None


def set_broadcast_fn(fn):
    global _ws_broadcast_fn
    _ws_broadcast_fn = fn


def set_watchlist(tickers: list):
    global _watchlist
    _watchlist = list(dict.fromkeys(tickers))  # de-duplicate, keep order
    from services.data_aggregator import set_active_tickers
    set_active_tickers(_watchlist)


def get_watchlist() -> list:
    return list(_watchlist)


async def broadcast_summaries():
    """Push the current summary list to every connected client."""
    if _ws_broadcast_fn:
        from services.data_aggregator import get_summary_list
        await _ws_broadcast_fn({"type": "summary_update", "data": get_summary_list()})


async def refresh_and_broadcast(tickers: list):
    """Refresh the given tickers, then push fresh summaries (used after watchlist edits)."""
    try:
        await refresh_all_tickers(tickers)
    finally:
        await broadcast_summaries()


# ── Existing 60s watchlist refresh ────────────────────────────────────────────

async def _refresh_job():
    if not _watchlist:
        return
    logger.info(f"Refreshing {len(_watchlist)} tickers...")
    await refresh_all_tickers(_watchlist)

    if _ws_broadcast_fn:
        from services.data_aggregator import get_summary_list
        summaries = get_summary_list()
        await _ws_broadcast_fn({"type": "summary_update", "data": summaries})
        try:
            account = await rh.get_account_info()
            if account.get("connected"):
                await _ws_broadcast_fn({"type": "account_update", "data": account})
        except Exception as e:
            logger.warning(f"Account refresh error: {e}")

    logger.info("Refresh complete.")


# ── Paper trading: position monitor every 5 minutes ──────────────────────────

async def _paper_position_monitor():
    """Check TP/SL on paper positions and take hourly snapshots."""
    from database import AsyncSessionLocal
    from services import paper_trading as pt
    try:
        async with AsyncSessionLocal() as db:
            await pt.update_market_context(db)
            await pt.update_circuit_breaker(db)
            exits = await pt.update_positions_and_check_exits(db)
            for trade in exits:
                if _ws_broadcast_fn:
                    await _ws_broadcast_fn({
                        "type": "paper_trade",
                        "data": trade,
                    })
                    # Push updated account state
                    async with AsyncSessionLocal() as db2:
                        acct = await pt.get_account(db2)
                        await _ws_broadcast_fn({"type": "paper_account_update", "data": acct})
    except Exception as e:
        logger.error(f"Paper position monitor error: {e}")


async def _paper_snapshot_job():
    """Hourly equity snapshot."""
    from database import AsyncSessionLocal
    from services import paper_trading as pt
    try:
        async with AsyncSessionLocal() as db:
            await pt.take_snapshot(db)
            logger.info("Paper equity snapshot saved.")
    except Exception as e:
        logger.error(f"Paper snapshot error: {e}")


# ── Scanner → watchlist sync ──────────────────────────────────────────────────

async def _apply_scanner_watchlist(top50: list):
    """Replace all is_manual=0 watchlist entries with top20 scanner results."""
    from database import AsyncSessionLocal, WatchlistItem
    from sqlalchemy import select, delete

    new_tickers = [s["ticker"] for s in top50[:20]]
    try:
        async with AsyncSessionLocal() as db:
            # Keep manually pinned items
            manual_result = await db.execute(
                select(WatchlistItem).where(
                    WatchlistItem.is_active == True,
                    WatchlistItem.is_manual == True,
                )
            )
            manual_tickers = {item.ticker for item in manual_result.scalars().all()}

            # Deactivate all auto entries
            auto_result = await db.execute(
                select(WatchlistItem).where(WatchlistItem.is_manual == False)
            )
            for item in auto_result.scalars().all():
                item.is_active = False

            # Insert/reactivate top20 (skip any already manually pinned)
            for ticker in new_tickers:
                if ticker in manual_tickers:
                    continue
                existing = await db.execute(
                    select(WatchlistItem).where(WatchlistItem.ticker == ticker)
                )
                row = existing.scalar_one_or_none()
                if row:
                    row.is_active = True
                    row.is_manual = False
                else:
                    db.add(WatchlistItem(ticker=ticker, is_manual=False))

            await db.commit()

        # Update in-memory watchlist (manual + new auto)
        combined = list(manual_tickers) + [t for t in new_tickers if t not in manual_tickers]
        set_watchlist(combined)

        # Refresh the new set, then push summaries so clients never sit on an empty list
        asyncio.create_task(refresh_and_broadcast(combined))

        if _ws_broadcast_fn:
            await _ws_broadcast_fn({
                "type": "watchlist_updated",
                "data": {
                    "tickers": combined,
                    "auto_tickers": [t for t in new_tickers if t not in manual_tickers],
                    "manual_tickers": list(manual_tickers),
                    "reason": "scanner",
                    "timestamp": int(_time.time()),
                }
            })
        logger.info(f"Watchlist auto-updated: {combined[:5]}... ({len(combined)} total)")
    except Exception as e:
        logger.error(f"_apply_scanner_watchlist error: {e}")


# ── Market scanner: every 30 minutes ─────────────────────────────────────────

async def _scanner_job():
    """Scan 600+ candidates and update Top50 watchlist."""
    from database import AsyncSessionLocal
    from services.market_scanner import run_scan, get_top50
    logger.info("Market scanner starting...")
    try:
        async with AsyncSessionLocal() as db:
            top50 = await run_scan(db)

        if _ws_broadcast_fn and top50:
            await _ws_broadcast_fn({
                "type": "scanner_update",
                "data": {
                    "top50": [{"ticker": s["ticker"], "score": s["score"],
                               "reasons": s["reasons"], "price": s["price"],
                               "change_pct": s["change_pct"]} for s in top50[:20]],
                    "total": len(top50),
                }
            })
        logger.info(f"Scanner done. Top: {top50[0]['ticker'] if top50 else '-'}")

        # Auto-update watchlist with top20 scanner results (check DB setting)
        from config import AUTO_UPDATE_WATCHLIST
        _auto_enabled = AUTO_UPDATE_WATCHLIST
        try:
            from database import AsyncSessionLocal as _ASL
            from sqlalchemy import select as _sel
            from database import AppSettings as _AS
            async with _ASL() as _db:
                _row = await _db.execute(_sel(_AS).where(_AS.key == "auto_update_watchlist"))
                _item = _row.scalar_one_or_none()
                if _item:
                    _auto_enabled = _item.value != "false"
        except Exception:
            pass
        if _auto_enabled and top50:
            await _apply_scanner_watchlist(top50)

    except Exception as e:
        logger.error(f"Scanner job error: {e}")


# ── Paper trading signal hook (called from data_aggregator via AI analysis) ──

async def process_paper_signal(ticker: str, price: float, signal: str, confidence: float, stock_data: dict = None):
    """Called after each AI analysis result."""
    from database import AsyncSessionLocal
    from services import paper_trading as pt
    try:
        async with AsyncSessionLocal() as db:
            trade = await pt.process_ai_signal(ticker, price, signal, confidence, stock_data or {}, db)
            if trade and _ws_broadcast_fn:
                await _ws_broadcast_fn({"type": "paper_trade", "data": trade})
                async with AsyncSessionLocal() as db2:
                    acct = await pt.get_account(db2)
                    await _ws_broadcast_fn({"type": "paper_account_update", "data": acct})
    except Exception as e:
        logger.error(f"Paper signal error for {ticker}: {e}")


def start(refresh_interval: int = 60):
    scheduler.add_job(
        _refresh_job,
        trigger=IntervalTrigger(seconds=refresh_interval),
        id="data_refresh",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        _paper_position_monitor,
        trigger=IntervalTrigger(seconds=300),   # every 5 minutes
        id="paper_monitor",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        _paper_snapshot_job,
        trigger=IntervalTrigger(seconds=3600),  # every hour
        id="paper_snapshot",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.add_job(
        _scanner_job,
        trigger=IntervalTrigger(seconds=1800),  # every 30 minutes
        id="market_scanner",
        replace_existing=True,
        coalesce=True,
        max_instances=1,
    )
    scheduler.start()
    logger.info(f"Scheduler started — watchlist refresh={refresh_interval}s, scanner=1800s, paper_monitor=300s")


def stop():
    if scheduler.running:
        scheduler.shutdown(wait=False)
