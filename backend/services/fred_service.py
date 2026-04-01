"""
FRED (Federal Reserve Economic Data) service.

Fetches macroeconomic indicators: Fed Funds Rate, CPI, Treasury yields,
unemployment, VIX, GDP, and M2 money supply. Computes yield curve spread
and a simple market-regime label.
"""

import asyncio
import logging
import time
from typing import Any, Dict, Optional

from fredapi import Fred

from config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Cache
# ---------------------------------------------------------------------------
_cache: Dict[str, Dict[str, Any]] = {}

CACHE_TTL_VIX = 3600        # 1 hour
CACHE_TTL_DEFAULT = 21600   # 6 hours


def _is_cache_valid(key: str, max_age_seconds: int) -> bool:
    entry = _cache.get(key)
    if entry is None:
        return False
    return (time.time() - entry["ts"]) < max_age_seconds


def _get_cached(key: str) -> Optional[Any]:
    entry = _cache.get(key)
    if entry is not None:
        return entry["value"]
    return None


def _set_cache(key: str, value: Any) -> None:
    _cache[key] = {"value": value, "ts": time.time()}


# ---------------------------------------------------------------------------
# FRED series definitions
# ---------------------------------------------------------------------------
SERIES = {
    "fed_rate":       {"series_id": "FEDFUNDS", "name": "Federal Funds Rate"},
    "cpi":            {"series_id": "CPIAUCSL", "name": "Consumer Price Index"},
    "treasury_10y":   {"series_id": "DGS10",   "name": "10-Year Treasury Yield"},
    "treasury_2y":    {"series_id": "DGS2",    "name": "2-Year Treasury Yield"},
    "unemployment":   {"series_id": "UNRATE",  "name": "Unemployment Rate"},
    "vix":            {"series_id": "VIXCLS",  "name": "CBOE Volatility Index"},
    "gdp":            {"series_id": "GDP",     "name": "Gross Domestic Product"},
    "m2":             {"series_id": "M2SL",    "name": "M2 Money Supply"},
}

_UNCONFIGURED_RESPONSE = {
    "status": "unconfigured",
    "message": "FRED API Key\u672a\u914d\u7f6e\uff0c\u8bf7\u5728\u8bbe\u7f6e\u4e2d\u6dfb\u52a0",
}


# ---------------------------------------------------------------------------
# Sync helpers (run inside executor)
# ---------------------------------------------------------------------------

def _fetch_series(fred: Fred, series_id: str) -> Dict[str, Any]:
    """Return latest value, previous value, change, and last-updated date."""
    try:
        data = fred.get_series(series_id)
        data = data.dropna()
        if data.empty:
            return {"value": None, "previous_value": None, "change": None, "last_updated": None}

        latest = float(data.iloc[-1])
        previous = float(data.iloc[-2]) if len(data) >= 2 else None
        change = round(latest - previous, 4) if previous is not None else None
        last_updated = str(data.index[-1].date())

        return {
            "value": round(latest, 4),
            "previous_value": round(previous, 4) if previous is not None else None,
            "change": change,
            "last_updated": last_updated,
        }
    except Exception as exc:
        logger.warning("Failed to fetch FRED series %s: %s", series_id, exc)
        return {"value": None, "previous_value": None, "change": None, "last_updated": None}


def _fetch_all_series_sync() -> Dict[str, Dict[str, Any]]:
    """Fetch every series from FRED (blocking). Called via run_in_executor."""
    fred = Fred(api_key=settings.fred_api_key)
    results: Dict[str, Dict[str, Any]] = {}

    for key, meta in SERIES.items():
        sid = meta["series_id"]
        cache_ttl = CACHE_TTL_VIX if key == "vix" else CACHE_TTL_DEFAULT

        if _is_cache_valid(key, cache_ttl):
            results[key] = _get_cached(key)
            continue

        data = _fetch_series(fred, sid)
        data["series_id"] = sid
        data["name"] = meta["name"]

        if data["value"] is not None:
            _set_cache(key, data)
        else:
            # Fall back to stale cache when the API call failed
            cached = _get_cached(key)
            if cached is not None:
                logger.info("Using stale cache for %s", sid)
                data = cached

        results[key] = data

    return results


# ---------------------------------------------------------------------------
# Calculated fields
# ---------------------------------------------------------------------------

def _compute_yield_spread(data: Dict[str, Dict[str, Any]]) -> Optional[float]:
    t10 = data.get("treasury_10y", {}).get("value")
    t2 = data.get("treasury_2y", {}).get("value")
    if t10 is not None and t2 is not None:
        return round(t10 - t2, 4)
    return None


def _compute_market_regime(spread: Optional[float], data: Dict[str, Dict[str, Any]]) -> str:
    vix_val = data.get("vix", {}).get("value")
    if spread is None or vix_val is None:
        return "unknown"
    if spread > 0.5 and vix_val < 20:
        return "risk_on"
    if spread < 0 or vix_val > 30:
        return "risk_off"
    return "cautious"


# ---------------------------------------------------------------------------
# Public async API
# ---------------------------------------------------------------------------

async def get_macro_data() -> Dict[str, Any]:
    """
    Fetch all macro indicators from FRED and return a dict with individual
    series data plus calculated yield_curve_spread and market_regime.
    """
    api_key = getattr(settings, "fred_api_key", "")
    if not api_key:
        return _UNCONFIGURED_RESPONSE

    try:
        loop = asyncio.get_event_loop()
        data = await loop.run_in_executor(None, _fetch_all_series_sync)
    except Exception as exc:
        logger.error("FRED fetch failed: %s", exc)
        # Attempt to return whatever is in cache
        data = {}
        for key, meta in SERIES.items():
            cached = _get_cached(key)
            if cached is not None:
                data[key] = cached
            else:
                data[key] = {
                    "value": None,
                    "previous_value": None,
                    "change": None,
                    "series_id": meta["series_id"],
                    "name": meta["name"],
                    "last_updated": None,
                }

    spread = _compute_yield_spread(data)
    regime = _compute_market_regime(spread, data)

    return {
        "status": "ok",
        **data,
        "yield_curve_spread": spread,
        "market_regime": regime,
    }
