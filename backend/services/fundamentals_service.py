"""
Fundamentals service — company financial data from multiple sources.

Priority: Financial Modeling Prep (if configured) → yfinance → SEC EDGAR.
All data is cached for 24 hours per ticker.
"""

import asyncio
import logging
import time
from typing import Any, Dict, Optional

from config import settings

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Cache (24-hour TTL)
# ---------------------------------------------------------------------------
_cache: Dict[str, Dict[str, Any]] = {}
CACHE_TTL = 86400  # 24 hours


def _is_cache_valid(key: str) -> bool:
    entry = _cache.get(key)
    if entry is None:
        return False
    return (time.time() - entry["ts"]) < CACHE_TTL


def _get_cached(key: str) -> Optional[Dict[str, Any]]:
    entry = _cache.get(key)
    if entry is not None:
        return entry["value"]
    return None


def _set_cache(key: str, value: Dict[str, Any]) -> None:
    _cache[key] = {"value": value, "ts": time.time()}


# ---------------------------------------------------------------------------
# Empty result template
# ---------------------------------------------------------------------------
def _empty_result(source: str = "none") -> Dict[str, Any]:
    return {
        "pe_ratio": None,
        "forward_pe": None,
        "market_cap": None,
        "revenue": None,
        "net_income": None,
        "eps": None,
        "dividend_yield": None,
        "profit_margin": None,
        "debt_to_equity": None,
        "roe": None,
        "free_cash_flow": None,
        "price_to_book": None,
        "price_to_sales": None,
        "sector": None,
        "industry": None,
        "description": None,
        "data_source": source,
    }


def _truncate(text: Optional[str], max_len: int = 200) -> Optional[str]:
    if text is None:
        return None
    return text[:max_len] if len(text) > max_len else text


def _safe_float(val: Any) -> Optional[float]:
    """Convert a value to float, returning None on failure."""
    if val is None:
        return None
    try:
        result = float(val)
        # Guard against inf / nan from upstream APIs
        import math
        if math.isinf(result) or math.isnan(result):
            return None
        return result
    except (ValueError, TypeError):
        return None


# ---------------------------------------------------------------------------
# Source 1: Financial Modeling Prep
# ---------------------------------------------------------------------------
def _fetch_from_fmp_sync(ticker: str) -> Optional[Dict[str, Any]]:
    """Fetch fundamentals from Financial Modeling Prep (blocking)."""
    api_key = settings.fmp_api_key
    if not api_key:
        return None

    import requests

    base = "https://financialmodelingprep.com/api/v3"
    result = _empty_result("fmp")

    try:
        # Company profile
        resp = requests.get(
            f"{base}/profile/{ticker}",
            params={"apikey": api_key},
            timeout=10,
        )
        resp.raise_for_status()
        profiles = resp.json()
        if not profiles:
            logger.warning("FMP returned empty profile for %s", ticker)
            return None

        p = profiles[0]
        result["pe_ratio"] = _safe_float(p.get("pe"))
        result["market_cap"] = _safe_float(p.get("mktCap"))
        result["eps"] = _safe_float(p.get("eps"))
        result["dividend_yield"] = _safe_float(p.get("lastDiv"))
        result["sector"] = p.get("sector")
        result["industry"] = p.get("industry")
        result["description"] = _truncate(p.get("description"))
        result["price_to_book"] = _safe_float(p.get("priceToBook"))
        result["price_to_sales"] = _safe_float(p.get("priceToSalesRatio"))

        # Ratios TTM
        resp2 = requests.get(
            f"{base}/ratios-ttm/{ticker}",
            params={"apikey": api_key},
            timeout=10,
        )
        resp2.raise_for_status()
        ratios_list = resp2.json()
        if ratios_list:
            r = ratios_list[0]
            result["forward_pe"] = _safe_float(r.get("peRatioTTM"))
            result["profit_margin"] = _safe_float(r.get("netProfitMarginTTM"))
            result["debt_to_equity"] = _safe_float(r.get("debtEquityRatioTTM"))
            result["roe"] = _safe_float(r.get("returnOnEquityTTM"))
            result["free_cash_flow"] = _safe_float(r.get("freeCashFlowPerShareTTM"))
            result["revenue"] = _safe_float(r.get("revenuePerShareTTM"))
            result["net_income"] = _safe_float(r.get("netIncomePerShareTTM"))

        return result

    except Exception as exc:
        logger.warning("FMP fetch failed for %s: %s", ticker, exc)
        return None


# ---------------------------------------------------------------------------
# Source 2: yfinance (most reliable fallback)
# ---------------------------------------------------------------------------
def _fetch_from_yfinance_sync(ticker: str) -> Optional[Dict[str, Any]]:
    """Fetch fundamentals from yfinance (blocking)."""
    try:
        import yfinance as yf

        tk = yf.Ticker(ticker)
        info = tk.info
        if not info or info.get("regularMarketPrice") is None:
            logger.warning("yfinance returned empty info for %s", ticker)
            return None

        result = _empty_result("yfinance")
        result["pe_ratio"] = _safe_float(info.get("trailingPE"))
        result["forward_pe"] = _safe_float(info.get("forwardPE"))
        result["market_cap"] = _safe_float(info.get("marketCap"))
        result["revenue"] = _safe_float(info.get("totalRevenue"))
        result["net_income"] = _safe_float(info.get("netIncomeToCommon"))
        result["eps"] = _safe_float(info.get("trailingEps"))
        result["dividend_yield"] = _safe_float(info.get("dividendYield"))
        result["profit_margin"] = _safe_float(info.get("profitMargins"))
        result["debt_to_equity"] = _safe_float(info.get("debtToEquity"))
        result["roe"] = _safe_float(info.get("returnOnEquity"))
        result["free_cash_flow"] = _safe_float(info.get("freeCashflow"))
        result["price_to_book"] = _safe_float(info.get("priceToBook"))
        result["price_to_sales"] = _safe_float(info.get("priceToSalesTrailing12Months"))
        result["sector"] = info.get("sector")
        result["industry"] = info.get("industry")
        result["description"] = _truncate(info.get("longBusinessSummary"))

        return result

    except Exception as exc:
        logger.warning("yfinance fetch failed for %s: %s", ticker, exc)
        return None


# ---------------------------------------------------------------------------
# Source 3: SEC EDGAR via edgartools (supplemental)
# ---------------------------------------------------------------------------
def _fetch_from_edgar_sync(ticker: str) -> Optional[Dict[str, Any]]:
    """Fetch fundamentals from SEC EDGAR via edgartools (blocking).

    edgartools can be slow and its API changes across versions,
    so everything is wrapped in try/except.
    """
    try:
        from edgar import Company

        company = Company(ticker)
        result = _empty_result("edgar")

        # Try to get company description / basic info
        try:
            result["description"] = _truncate(getattr(company, "description", None))
        except Exception:
            pass

        try:
            result["industry"] = getattr(company, "industry", None)
        except Exception:
            pass

        # Try financials if available
        try:
            financials = company.financials
            if financials is not None:
                # edgartools exposes income statement, balance sheet, etc.
                try:
                    income = financials.income_statement
                    if income is not None:
                        result["revenue"] = _safe_float(getattr(income, "total_revenue", None))
                        result["net_income"] = _safe_float(getattr(income, "net_income", None))
                        result["eps"] = _safe_float(getattr(income, "eps_basic", None))
                except Exception:
                    pass

                try:
                    balance = financials.balance_sheet
                    if balance is not None:
                        total_equity = _safe_float(getattr(balance, "total_equity", None))
                        total_debt = _safe_float(getattr(balance, "total_debt", None))
                        if total_equity and total_debt:
                            result["debt_to_equity"] = round(total_debt / total_equity, 4)
                except Exception:
                    pass
        except Exception:
            pass

        # Only return if we got something useful
        has_data = any(
            v is not None
            for k, v in result.items()
            if k != "data_source"
        )
        return result if has_data else None

    except Exception as exc:
        logger.warning("EDGAR fetch failed for %s: %s", ticker, exc)
        return None


# ---------------------------------------------------------------------------
# Merge helper — fill in missing fields from a supplemental source
# ---------------------------------------------------------------------------
def _merge_results(primary: Dict[str, Any], supplement: Dict[str, Any]) -> Dict[str, Any]:
    """Fill None fields in *primary* with values from *supplement*.

    data_source remains that of the primary.
    """
    merged = dict(primary)
    for key, val in supplement.items():
        if key == "data_source":
            continue
        if merged.get(key) is None and val is not None:
            merged[key] = val
    return merged


# ---------------------------------------------------------------------------
# Sync orchestrator
# ---------------------------------------------------------------------------
def _fetch_fundamentals_sync(ticker: str) -> Dict[str, Any]:
    """Try each source in priority order (blocking). Called via executor."""
    ticker = ticker.upper().strip()

    # 1. Financial Modeling Prep (if configured)
    result = _fetch_from_fmp_sync(ticker)
    if result is not None:
        logger.info("Fundamentals for %s sourced from FMP", ticker)
        # Try to supplement with yfinance for any missing fields
        yf_data = _fetch_from_yfinance_sync(ticker)
        if yf_data:
            result = _merge_results(result, yf_data)
        return result

    # 2. yfinance (always available, very reliable)
    result = _fetch_from_yfinance_sync(ticker)
    if result is not None:
        logger.info("Fundamentals for %s sourced from yfinance", ticker)
        return result

    # 3. EDGAR (last resort)
    result = _fetch_from_edgar_sync(ticker)
    if result is not None:
        logger.info("Fundamentals for %s sourced from EDGAR", ticker)
        return result

    # Nothing worked — return empty
    logger.error("All fundamental data sources failed for %s", ticker)
    return _empty_result("none")


# ---------------------------------------------------------------------------
# Public async API
# ---------------------------------------------------------------------------
async def get_fundamentals(ticker: str) -> Dict[str, Any]:
    """Return fundamental financial data for *ticker*.

    Results are cached for 24 hours.  Never raises — returns partial data
    with None values on failure.
    """
    ticker = ticker.upper().strip()
    cache_key = f"fundamentals:{ticker}"

    if _is_cache_valid(cache_key):
        logger.debug("Cache hit for %s fundamentals", ticker)
        cached = _get_cached(cache_key)
        if cached is not None:
            return cached

    try:
        loop = asyncio.get_event_loop()
        data = await loop.run_in_executor(None, _fetch_fundamentals_sync, ticker)
    except Exception as exc:
        logger.error("Fundamentals fetch failed for %s: %s", ticker, exc)
        # Return stale cache if available
        cached = _get_cached(cache_key)
        if cached is not None:
            logger.info("Returning stale cache for %s", ticker)
            return cached
        return _empty_result("none")

    _set_cache(cache_key, data)
    return data
