"""StockPilot AI — FastAPI Backend"""
import asyncio
import json
import logging
from contextlib import asynccontextmanager
from typing import Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from config import settings
from database import init_db, AsyncSessionLocal, WatchlistItem
from routers.stocks import router as stocks_router
from routers.trading import router as trading_router
from routers.settings_router import router as settings_router
from routers.scanner import router as scanner_router
from routers.paper import router as paper_router
from routers.backtest import router as backtest_router
from routers.advisor import router as advisor_router
from routers.data_router import router as data_router
import scheduler as sched
from services.data_aggregator import refresh_all_tickers, get_all_cached, get_summary_list

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s",
)
logger = logging.getLogger(__name__)

# ─── WebSocket manager ────────────────────────────────────────────────────────

class ConnectionManager:
    def __init__(self):
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.add(ws)
        logger.info(f"WS connected. Total: {len(self.active)}")

    def disconnect(self, ws: WebSocket):
        self.active.discard(ws)
        logger.info(f"WS disconnected. Total: {len(self.active)}")

    async def broadcast(self, message: dict):
        if not self.active:
            return
        text = json.dumps(message)
        dead = set()
        for ws in list(self.active):
            try:
                await ws.send_text(text)
            except Exception:
                dead.add(ws)
        for ws in dead:
            self.active.discard(ws)


manager = ConnectionManager()


async def broadcast(message: dict):
    await manager.broadcast(message)


# ─── Lifespan ─────────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    await init_db()
    logger.info("Database initialized.")

    # Load watchlist
    async with AsyncSessionLocal() as session:
        result = await session.execute(
            select(WatchlistItem).where(WatchlistItem.is_active == True)
        )
        tickers = [item.ticker for item in result.scalars().all()]

    logger.info(f"Watchlist: {tickers}")

    # Load previous scanner results from DB; if present, pre-populate watchlist
    from services.market_scanner import load_from_db as scanner_load, get_top50
    async with AsyncSessionLocal() as scan_db:
        loaded = await scanner_load(scan_db)

    if loaded:
        top50 = get_top50()
        if top50:
            logger.info(f"Applying cached scanner top{len(top50)} to watchlist on startup")
            await sched._apply_scanner_watchlist(top50)
            # Refresh updated tickers list from DB
            async with AsyncSessionLocal() as session:
                result = await session.execute(
                    select(WatchlistItem).where(WatchlistItem.is_active == True)
                )
                tickers = [item.ticker for item in result.scalars().all()]
    else:
        logger.info("No cached scanner results — initial scan will run in 5s")
        asyncio.get_event_loop().call_later(5, lambda: asyncio.create_task(_initial_scan()))

    # Initial data fetch (non-blocking — run in background)
    asyncio.create_task(refresh_all_tickers(tickers))

    # Start scheduler (tickers may have been updated by scanner sync above)
    sched.set_watchlist(tickers)
    sched.set_broadcast_fn(broadcast)
    sched.start(refresh_interval=settings.refresh_interval)

    yield

    # Shutdown
    sched.stop()
    logger.info("Shutdown complete.")


# ─── App ──────────────────────────────────────────────────────────────────────

app = FastAPI(
    title="StockPilot AI",
    version="2.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(stocks_router)
app.include_router(trading_router)
app.include_router(settings_router)
app.include_router(scanner_router)
app.include_router(paper_router)
app.include_router(backtest_router)
app.include_router(advisor_router)
app.include_router(data_router)

async def _initial_scan():
    from services.market_scanner import run_scan
    from database import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        await run_scan(db)


APP_VERSION = "2.1.0"


@app.get("/api/health")
async def health():
    return {"status": "ok", "version": APP_VERSION}


@app.get("/api/market-status")
async def market_status():
    """Session state incl. exchange holidays, half days and the next open/close."""
    from services.market_calendar import market_status as _status
    try:
        return _status()
    except Exception as e:  # never let the navbar break on a calendar edge case
        logger.error(f"market-status error: {e}")
        return {"status": "unknown", "is_open": False, "current_time_et": ""}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    await manager.connect(websocket)
    try:
        # Send initial state
        summaries = get_summary_list()
        await websocket.send_text(json.dumps({
            "type": "initial_state",
            "data": summaries,
        }))

        # Keep alive — handle pings from client
        while True:
            data = await websocket.receive_text()
            try:
                msg = json.loads(data)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue

            if msg.get("type") == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))

            elif msg.get("type") == "get_detail":
                from routers.stocks import normalize_ticker
                ticker = normalize_ticker(str(msg.get("ticker", "")))
                if not ticker:
                    continue
                from services.data_aggregator import get_cached, refresh_ticker
                cached = get_cached(ticker)
                if not cached:
                    cached = await refresh_ticker(ticker)
                await websocket.send_text(json.dumps({
                    "type": "ticker_detail",
                    "ticker": ticker,
                    "data": cached,
                }))

            elif msg.get("type") == "refresh_watchlist":
                # Re-load watchlist from DB and update scheduler
                async with AsyncSessionLocal() as session:
                    result = await session.execute(
                        select(WatchlistItem).where(WatchlistItem.is_active == True)
                    )
                    tickers = [item.ticker for item in result.scalars().all()]
                sched.set_watchlist(tickers)
                asyncio.create_task(refresh_all_tickers(tickers))

    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        manager.disconnect(websocket)


# ─── Serve frontend static files in production (MUST be last) ─────────────────
from pathlib import Path
from fastapi.staticfiles import StaticFiles
from starlette.responses import FileResponse

_frontend_dist = Path(__file__).parent / "static"
if _frontend_dist.exists() and (_frontend_dist / "index.html").exists():
    logger.info(f"Serving frontend from {_frontend_dist}")
    app.mount("/assets", StaticFiles(directory=str(_frontend_dist / "assets")), name="static-assets")

    @app.get("/")
    async def serve_index():
        # index.html references content-hashed assets, so it must always be revalidated.
        return FileResponse(str(_frontend_dist / "index.html"), headers={"Cache-Control": "no-cache"})

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        """Catch-all: serve static files or index.html for SPA routing."""
        # Unknown API routes must be a real 404, not a 200 HTML page.
        if full_path.startswith(("api/", "ws")):
            from fastapi import HTTPException
            raise HTTPException(404, "Not found")
        root = _frontend_dist.resolve()
        file_path = (root / full_path).resolve()
        # Never serve anything outside the static directory (path traversal).
        if file_path.is_relative_to(root) and file_path.is_file():
            return FileResponse(str(file_path))
        return FileResponse(str(root / "index.html"), headers={"Cache-Control": "no-cache"})
