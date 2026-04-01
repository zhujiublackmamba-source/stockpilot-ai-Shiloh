import yfinance as yf
import pandas as pd
import numpy as np
from typing import Optional
import asyncio
from concurrent.futures import ThreadPoolExecutor
import logging

logger = logging.getLogger(__name__)
_executor = ThreadPoolExecutor(max_workers=4)


def _fetch_stock_sync(ticker: str, period: str = "1y", interval: str = "1d") -> dict:
    import time as _time
    try:
        stock = yf.Ticker(ticker)
        hist = stock.history(period=period, interval=interval, auto_adjust=True)

        if hist.empty:
            _time.sleep(2)
            hist = stock.history(period=period, interval=interval, auto_adjust=True)

        if hist.empty:
            return {"error": f"No data for {ticker}", "ticker": ticker}

        info = {}
        try:
            info = stock.info or {}
        except Exception:
            pass

        current_price = float(hist["Close"].iloc[-1])
        prev_close = float(hist["Close"].iloc[-2]) if len(hist) > 1 else current_price
        change = current_price - prev_close
        change_pct = (change / prev_close * 100) if prev_close else 0

        ohlcv = []
        for idx, row in hist.iterrows():
            ohlcv.append({
                "time": int(idx.timestamp()),
                "open": round(float(row["Open"]), 4),
                "high": round(float(row["High"]), 4),
                "low": round(float(row["Low"]), 4),
                "close": round(float(row["Close"]), 4),
                "volume": int(row["Volume"]),
            })

        closes = hist["Close"].values
        volumes = hist["Volume"].values

        sma20 = float(pd.Series(closes).rolling(20).mean().iloc[-1]) if len(closes) >= 20 else None
        sma50 = float(pd.Series(closes).rolling(50).mean().iloc[-1]) if len(closes) >= 50 else None
        sma200 = float(pd.Series(closes).rolling(200).mean().iloc[-1]) if len(closes) >= 200 else None
        rsi = _calc_rsi(closes)
        macd_line, signal_line, histogram = _calc_macd(closes)
        bb_upper, bb_middle, bb_lower = _calc_bollinger(closes)

        week52_high = info.get("fiftyTwoWeekHigh") or float(hist["High"].max())
        week52_low = info.get("fiftyTwoWeekLow") or float(hist["Low"].min())

        return {
            "ticker": ticker,
            "price": round(current_price, 4),
            "change": round(change, 4),
            "change_pct": round(change_pct, 2),
            "volume": int(volumes[-1]) if len(volumes) else 0,
            "avg_volume": int(np.mean(volumes[-20:])) if len(volumes) >= 20 else 0,
            "market_cap": info.get("marketCap"),
            "pe_ratio": info.get("trailingPE"),
            "forward_pe": info.get("forwardPE"),
            "eps": info.get("trailingEps"),
            "dividend_yield": info.get("dividendYield"),
            "beta": info.get("beta"),
            "week52_high": round(float(week52_high), 4),
            "week52_low": round(float(week52_low), 4),
            "company_name": info.get("longName") or ticker,
            "sector": info.get("sector") or "",
            "industry": info.get("industry") or "",
            "ohlcv": ohlcv,
            "technicals": {
                "rsi": round(rsi, 2) if rsi is not None else None,
                "macd": round(macd_line, 4) if macd_line is not None else None,
                "macd_signal": round(signal_line, 4) if signal_line is not None else None,
                "macd_histogram": round(histogram, 4) if histogram is not None else None,
                "sma20": round(sma20, 4) if sma20 else None,
                "sma50": round(sma50, 4) if sma50 else None,
                "sma200": round(sma200, 4) if sma200 else None,
                "bb_upper": round(bb_upper, 4) if bb_upper else None,
                "bb_middle": round(bb_middle, 4) if bb_middle else None,
                "bb_lower": round(bb_lower, 4) if bb_lower else None,
            }
        }
    except Exception as e:
        logger.error(f"Error fetching {ticker}: {e}")
        return {"error": str(e), "ticker": ticker}


def _calc_rsi(closes: np.ndarray, period: int = 14) -> Optional[float]:
    if len(closes) < period + 1:
        return None
    deltas = np.diff(closes)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)
    avg_gain = np.mean(gains[-period:])
    avg_loss = np.mean(losses[-period:])
    if avg_loss == 0:
        return 100.0
    return 100 - (100 / (1 + avg_gain / avg_loss))


def _calc_macd(closes: np.ndarray, fast=12, slow=26, signal=9):
    if len(closes) < slow + signal:
        return None, None, None
    s = pd.Series(closes)
    ema_fast = s.ewm(span=fast, adjust=False).mean()
    ema_slow = s.ewm(span=slow, adjust=False).mean()
    macd = ema_fast - ema_slow
    sig = macd.ewm(span=signal, adjust=False).mean()
    hist = macd - sig
    return float(macd.iloc[-1]), float(sig.iloc[-1]), float(hist.iloc[-1])


def _calc_bollinger(closes: np.ndarray, period: int = 20, std_dev: float = 2.0):
    if len(closes) < period:
        return None, None, None
    s = pd.Series(closes)
    middle = float(s.rolling(period).mean().iloc[-1])
    std = float(s.rolling(period).std().iloc[-1])
    return middle + std_dev * std, middle, middle - std_dev * std


async def fetch_stock_data(ticker: str, period: str = "3mo", interval: str = "1d") -> dict:
    loop = asyncio.get_event_loop()
    return await loop.run_in_executor(_executor, _fetch_stock_sync, ticker, period, interval)


async def fetch_multiple_stocks(tickers: list, period: str = "3mo") -> dict:
    tasks = [fetch_stock_data(t, period) for t in tickers]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    return {
        ticker: (result if not isinstance(result, Exception) else {"error": str(result), "ticker": ticker})
        for ticker, result in zip(tickers, results)
    }
