"""
Technical indicators service.

Calculates technical indicators from OHLCV data using numpy and pandas.
Compatible with Python 3.9+.
"""

import logging
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd

logger = logging.getLogger(__name__)


def _ohlcv_to_dataframe(ohlcv: List[Dict]) -> pd.DataFrame:
    """Convert a list of OHLCV dicts to a pandas DataFrame.

    Args:
        ohlcv: List of dicts with keys: time, open, high, low, close, volume.

    Returns:
        DataFrame indexed by time with float columns for OHLC and int for volume.
    """
    df = pd.DataFrame(ohlcv)
    for col in ("open", "high", "low", "close"):
        df[col] = df[col].astype(float)
    df["volume"] = df["volume"].astype(float)
    df.sort_values("time", inplace=True)
    df.reset_index(drop=True, inplace=True)
    return df


# ---------------------------------------------------------------------------
# Individual indicator helpers
# ---------------------------------------------------------------------------

def _sma(series: pd.Series, period: int) -> Optional[pd.Series]:
    if len(series) < period:
        return None
    return series.rolling(window=period).mean()


def _ema(series: pd.Series, period: int) -> Optional[pd.Series]:
    if len(series) < period:
        return None
    return series.ewm(span=period, adjust=False).mean()


def _rsi(close: pd.Series, period: int = 14) -> Optional[pd.Series]:
    if len(close) < period + 1:
        return None
    delta = close.diff()
    gain = delta.where(delta > 0, 0.0)
    loss = (-delta).where(delta < 0, 0.0)
    avg_gain = gain.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    avg_loss = loss.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    rs = avg_gain / avg_loss.replace(0, np.nan)
    rsi = 100.0 - (100.0 / (1.0 + rs))
    return rsi


def _macd(
    close: pd.Series,
    fast: int = 12,
    slow: int = 26,
    signal_period: int = 9,
) -> Optional[Dict[str, float]]:
    if len(close) < slow + signal_period:
        return None
    ema_fast = close.ewm(span=fast, adjust=False).mean()
    ema_slow = close.ewm(span=slow, adjust=False).mean()
    macd_line = ema_fast - ema_slow
    signal_line = macd_line.ewm(span=signal_period, adjust=False).mean()
    histogram = macd_line - signal_line
    return {
        "line": round(macd_line.iloc[-1], 6),
        "signal": round(signal_line.iloc[-1], 6),
        "histogram": round(histogram.iloc[-1], 6),
    }


def _bollinger_bands(
    close: pd.Series,
    period: int = 20,
    std_dev: float = 2.0,
) -> Optional[Dict[str, float]]:
    if len(close) < period:
        return None
    middle = close.rolling(window=period).mean()
    std = close.rolling(window=period).std(ddof=0)
    upper = middle + std_dev * std
    lower = middle - std_dev * std

    current_close = close.iloc[-1]
    upper_val = upper.iloc[-1]
    lower_val = lower.iloc[-1]
    middle_val = middle.iloc[-1]

    band_width = upper_val - lower_val
    if band_width == 0:
        pct_b = 0.5
    else:
        pct_b = (current_close - lower_val) / band_width

    return {
        "upper": round(upper_val, 6),
        "middle": round(middle_val, 6),
        "lower": round(lower_val, 6),
        "percent_b": round(pct_b, 6),
    }


def _atr(
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    period: int = 14,
) -> Optional[float]:
    if len(close) < period + 1:
        return None
    prev_close = close.shift(1)
    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    atr_series = tr.ewm(alpha=1.0 / period, min_periods=period, adjust=False).mean()
    return round(atr_series.iloc[-1], 6)


def _stochastic_rsi(close: pd.Series, period: int = 14) -> Optional[float]:
    rsi_series = _rsi(close, period)
    if rsi_series is None:
        return None
    if len(rsi_series.dropna()) < period:
        return None
    rsi_min = rsi_series.rolling(window=period).min()
    rsi_max = rsi_series.rolling(window=period).max()
    denom = rsi_max - rsi_min
    stoch_rsi = ((rsi_series - rsi_min) / denom.replace(0, np.nan)) * 100.0
    val = stoch_rsi.iloc[-1]
    if pd.isna(val):
        return None
    return round(val, 6)


def _adx(
    high: pd.Series,
    low: pd.Series,
    close: pd.Series,
    period: int = 14,
) -> Optional[float]:
    if len(close) < 2 * period:
        return None

    prev_high = high.shift(1)
    prev_low = low.shift(1)
    prev_close = close.shift(1)

    plus_dm = high - prev_high
    minus_dm = prev_low - low

    plus_dm = plus_dm.where((plus_dm > minus_dm) & (plus_dm > 0), 0.0)
    minus_dm = minus_dm.where((minus_dm > plus_dm) & (minus_dm > 0), 0.0)

    tr = pd.concat(
        [
            high - low,
            (high - prev_close).abs(),
            (low - prev_close).abs(),
        ],
        axis=1,
    ).max(axis=1)

    alpha = 1.0 / period
    atr_s = tr.ewm(alpha=alpha, min_periods=period, adjust=False).mean()
    plus_di = 100.0 * plus_dm.ewm(alpha=alpha, min_periods=period, adjust=False).mean() / atr_s.replace(0, np.nan)
    minus_di = 100.0 * minus_dm.ewm(alpha=alpha, min_periods=period, adjust=False).mean() / atr_s.replace(0, np.nan)

    dx = 100.0 * (plus_di - minus_di).abs() / (plus_di + minus_di).replace(0, np.nan)
    adx_series = dx.ewm(alpha=alpha, min_periods=period, adjust=False).mean()

    val = adx_series.iloc[-1]
    if pd.isna(val):
        return None
    return round(val, 6)


def _obv(close: pd.Series, volume: pd.Series) -> Optional[float]:
    if len(close) < 2:
        return None
    direction = np.sign(close.diff())
    direction.iloc[0] = 0
    obv_series = (direction * volume).cumsum()
    return round(obv_series.iloc[-1], 2)


# ---------------------------------------------------------------------------
# Main public API
# ---------------------------------------------------------------------------

def calculate_all_indicators(ohlcv: List[Dict]) -> Dict:
    """Calculate all supported technical indicators from OHLCV data.

    Args:
        ohlcv: List of dicts with keys time, open, high, low, close, volume.

    Returns:
        Dict keyed by indicator name. Values are None when there is
        insufficient data to compute the indicator.
    """
    if not ohlcv:
        logger.warning("Empty OHLCV data provided")
        return {}

    try:
        df = _ohlcv_to_dataframe(ohlcv)
    except Exception:
        logger.exception("Failed to convert OHLCV data to DataFrame")
        return {}

    close = df["close"]
    high = df["high"]
    low = df["low"]
    volume = df["volume"]

    indicators: Dict = {}

    # RSI 14
    rsi_series = _rsi(close, 14)
    indicators["rsi14"] = round(rsi_series.iloc[-1], 6) if rsi_series is not None and not pd.isna(rsi_series.iloc[-1]) else None

    # MACD (12, 26, 9)
    indicators["macd"] = _macd(close, 12, 26, 9)

    # Bollinger Bands (20, 2)
    indicators["bollinger_bands"] = _bollinger_bands(close, 20, 2.0)

    # SMAs
    for period in (20, 50, 200):
        sma_s = _sma(close, period)
        key = f"sma{period}"
        if sma_s is not None and not pd.isna(sma_s.iloc[-1]):
            indicators[key] = round(sma_s.iloc[-1], 6)
        else:
            indicators[key] = None

    # EMAs
    for period in (12, 26):
        ema_s = _ema(close, period)
        key = f"ema{period}"
        if ema_s is not None and not pd.isna(ema_s.iloc[-1]):
            indicators[key] = round(ema_s.iloc[-1], 6)
        else:
            indicators[key] = None

    # ATR 14
    indicators["atr14"] = _atr(high, low, close, 14)

    # Stochastic RSI (14)
    indicators["stochastic_rsi14"] = _stochastic_rsi(close, 14)

    # ADX 14
    indicators["adx14"] = _adx(high, low, close, 14)

    # OBV
    indicators["obv"] = _obv(close, volume)

    # Current price for convenience
    indicators["current_price"] = round(close.iloc[-1], 6)

    logger.info("Calculated %d indicators from %d bars", len(indicators), len(df))
    return indicators


def signal_summary(indicators: Dict) -> Dict:
    """Produce a trading signal summary from pre-computed indicators.

    Args:
        indicators: Dict returned by ``calculate_all_indicators``.

    Returns:
        Dict with keys: signal, score, details.
        signal is one of strong_buy, buy, neutral, sell, strong_sell.
        score is 0-100 (0 = extreme sell, 100 = extreme buy).
        details is a list of per-indicator signal dicts.
    """
    if not indicators:
        return {"signal": "neutral", "score": 50, "details": []}

    details: List[Dict] = []
    # Each detail entry contributes a value in [-1, 1]: -1 = sell, 0 = neutral, +1 = buy

    current_price = indicators.get("current_price")

    # --- RSI ---
    rsi = indicators.get("rsi14")
    if rsi is not None:
        if rsi < 30:
            val = 1.0
            label = "oversold"
        elif rsi > 70:
            val = -1.0
            label = "overbought"
        elif rsi < 40:
            val = 0.5
            label = "slightly_oversold"
        elif rsi > 60:
            val = -0.5
            label = "slightly_overbought"
        else:
            val = 0.0
            label = "neutral"
        details.append({"indicator": "rsi14", "value": rsi, "signal": label, "weight": val})

    # --- MACD ---
    macd = indicators.get("macd")
    if macd is not None:
        hist = macd.get("histogram", 0)
        if hist > 0:
            val = 1.0
            label = "bullish"
        elif hist < 0:
            val = -1.0
            label = "bearish"
        else:
            val = 0.0
            label = "neutral"
        details.append({"indicator": "macd", "value": hist, "signal": label, "weight": val})

    # --- Bollinger Bands ---
    bb = indicators.get("bollinger_bands")
    if bb is not None and current_price is not None:
        pct_b = bb.get("percent_b", 0.5)
        if pct_b < 0:
            val = 1.0
            label = "below_lower"
        elif pct_b > 1:
            val = -1.0
            label = "above_upper"
        elif pct_b < 0.2:
            val = 0.5
            label = "near_lower"
        elif pct_b > 0.8:
            val = -0.5
            label = "near_upper"
        else:
            val = 0.0
            label = "within_bands"
        details.append({"indicator": "bollinger_bands", "value": pct_b, "signal": label, "weight": val})

    # --- SMA200 trend ---
    sma200 = indicators.get("sma200")
    if sma200 is not None and current_price is not None:
        if current_price > sma200:
            val = 1.0
            label = "bullish"
        else:
            val = -1.0
            label = "bearish"
        details.append({"indicator": "sma200", "value": sma200, "signal": label, "weight": val})

    # --- ADX ---
    adx = indicators.get("adx14")
    if adx is not None:
        if adx > 40:
            trend_label = "strong_trend"
        elif adx > 25:
            trend_label = "trending"
        else:
            trend_label = "weak_trend"
        # ADX itself is non-directional, so weight = 0 but we note trend strength
        details.append({"indicator": "adx14", "value": adx, "signal": trend_label, "weight": 0.0})

    # --- Stochastic RSI ---
    stoch = indicators.get("stochastic_rsi14")
    if stoch is not None:
        if stoch < 20:
            val = 1.0
            label = "oversold"
        elif stoch > 80:
            val = -1.0
            label = "overbought"
        elif stoch < 30:
            val = 0.5
            label = "slightly_oversold"
        elif stoch > 70:
            val = -0.5
            label = "slightly_overbought"
        else:
            val = 0.0
            label = "neutral"
        details.append({"indicator": "stochastic_rsi14", "value": stoch, "signal": label, "weight": val})

    # --- Compute aggregate score ---
    if not details:
        return {"signal": "neutral", "score": 50, "details": []}

    weighted = [d["weight"] for d in details if d["weight"] != 0.0]
    if weighted:
        avg_weight = sum(weighted) / len(weighted)  # range [-1, 1]
    else:
        avg_weight = 0.0

    # Map [-1, 1] to [0, 100]
    score = int(round((avg_weight + 1.0) * 50.0))
    score = max(0, min(100, score))

    # Determine overall signal
    if score >= 80:
        signal = "strong_buy"
    elif score >= 60:
        signal = "buy"
    elif score >= 40:
        signal = "neutral"
    elif score >= 20:
        signal = "sell"
    else:
        signal = "strong_sell"

    return {"signal": signal, "score": score, "details": details}
