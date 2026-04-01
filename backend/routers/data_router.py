"""New data endpoints: indicators, macro, sentiment, fundamentals."""
from fastapi import APIRouter
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["data"])


@router.get("/indicators/{ticker}")
async def get_indicators(ticker: str):
    """Full technical indicators for a ticker."""
    from services.stock_data import fetch_stock_data
    from services.technical_indicators import calculate_all_indicators, signal_summary
    try:
        data = await fetch_stock_data(ticker.upper(), period="1y")
        ohlcv = data.get("ohlcv", [])
        if not ohlcv:
            return {"error": "No OHLCV data available", "ticker": ticker}
        indicators = calculate_all_indicators(ohlcv)
        summary = signal_summary(indicators)
        return {
            "ticker": ticker.upper(),
            "indicators": indicators,
            "signal": summary,
        }
    except Exception as e:
        logger.error(f"Indicators error for {ticker}: {e}")
        return {"error": str(e), "ticker": ticker}


@router.get("/macro")
async def get_macro():
    """FRED macroeconomic data."""
    from services.fred_service import get_macro_data
    return await get_macro_data()


@router.get("/sentiment")
async def get_sentiment():
    """Market-wide sentiment (Fear & Greed, Reddit trending)."""
    from services.sentiment_service import get_market_sentiment
    return await get_market_sentiment()


@router.get("/sentiment/{ticker}")
async def get_ticker_sentiment(ticker: str):
    """Ticker-specific sentiment."""
    from services.sentiment_service import get_ticker_sentiment
    return await get_ticker_sentiment(ticker.upper())


@router.get("/fundamentals/{ticker}")
async def get_fundamentals(ticker: str):
    """Fundamental data for a ticker."""
    from services.fundamentals_service import get_fundamentals
    return await get_fundamentals(ticker.upper())
