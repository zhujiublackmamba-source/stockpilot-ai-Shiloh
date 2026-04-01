"""Backtest API routes"""
from fastapi import APIRouter
from services.backtester import BacktestEngine

router = APIRouter(prefix="/api/backtest", tags=["backtest"])


# Get the current watchlist tickers from the main app
def _get_tickers():
    from services.data_aggregator import get_all_cached
    cached = get_all_cached()
    if cached:
        return list(cached.keys())
    from config import DEFAULT_WATCHLIST
    return DEFAULT_WATCHLIST


@router.get("")
async def run_backtest(days: int = 365, mode: str = "conservative", sma200: bool = True, capital: float = 10000):
    tickers = _get_tickers()
    engine = BacktestEngine(initial_capital=capital, mode=mode, use_sma200_filter=sma200)
    return await engine.run(tickers, days=days)


@router.get("/compare")
async def compare_backtest(days: int = 365, capital: float = 10000):
    tickers = _get_tickers()
    engine_with = BacktestEngine(initial_capital=capital, use_sma200_filter=True)
    engine_without = BacktestEngine(initial_capital=capital, use_sma200_filter=False)
    r_with = await engine_with.run(tickers, days=days)
    r_without = await engine_without.run(tickers, days=days)
    sw = r_with.get("summary", {})
    swo = r_without.get("summary", {})
    return {
        "with_sma200": sw,
        "without_sma200": swo,
        "daily_with": r_with.get("daily_values", []),
        "daily_without": r_without.get("daily_values", []),
        "improvement": {
            "return_diff": round(sw.get("total_return_pct", 0) - swo.get("total_return_pct", 0), 2),
            "win_rate_diff": round(sw.get("win_rate_pct", 0) - swo.get("win_rate_pct", 0), 1),
            "drawdown_diff": round(swo.get("max_drawdown_pct", 0) - sw.get("max_drawdown_pct", 0), 2),
        },
    }
