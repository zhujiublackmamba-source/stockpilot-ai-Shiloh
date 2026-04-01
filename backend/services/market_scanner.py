"""
Market Scanner — 每30分钟扫描600+候选股，按评分系统筛选 Top50。
评分规则：
  成交量异常（今日量 > 20日均量 × 1.5）: +30
  RSI 30-45（潜在反弹区）: +25
  价格在布林下轨 ±2%: +20
  近24小时新闻热度上升: +15（暂用成交量波动代理）
  52周低点附近 ±5%: +10
"""
import asyncio
import time
import logging
import json
from typing import Optional
from concurrent.futures import ThreadPoolExecutor

logger = logging.getLogger(__name__)

_executor = ThreadPoolExecutor(max_workers=4)

# ── In-memory scan state ──────────────────────────────────────────────────────
_scan_state = {
    "status": "idle",          # idle / scanning / done
    "last_scan_at": None,      # epoch float
    "progress": 0,             # 0-100
    "total_candidates": 0,
    "scanned": 0,
    "top50": [],               # list of scored dicts
    "low_score_streak": {},    # ticker -> consecutive low-score rounds
}

# Tickers with ≥3 consecutive low-score rounds get evicted
_LOW_SCORE_EVICT_ROUNDS = 3
_TOP_N = 50
_BATCH_SIZE = 20
_BATCH_DELAY = 2.0            # seconds between batches


def get_scan_state() -> dict:
    return {
        "status": _scan_state["status"],
        "last_scan_at": _scan_state["last_scan_at"],
        "progress": _scan_state["progress"],
        "total_candidates": _scan_state["total_candidates"],
        "scanned": _scan_state["scanned"],
        "top50_count": len(_scan_state["top50"]),
        "last_updated_ago": (
            int(time.time() - _scan_state["last_scan_at"])
            if _scan_state["last_scan_at"] else None
        ),
    }


def get_top50() -> list:
    return list(_scan_state["top50"])


def _score_stock(ticker: str, hist_data: dict) -> dict:
    """Score a single stock based on technical criteria."""
    score = 0
    reasons = []

    try:
        import numpy as np
        import pandas as pd

        closes = [b["close"] for b in hist_data.get("ohlcv", [])]
        volumes = [b["volume"] for b in hist_data.get("ohlcv", [])]

        if len(closes) < 20:
            return {"ticker": ticker, "score": 0, "reasons": ["insufficient data"]}

        closes_arr = np.array(closes)
        volumes_arr = np.array(volumes)

        current_price = float(hist_data.get("price") or closes[-1])
        current_vol = int(volumes[-1]) if volumes else 0
        avg_vol_20 = float(np.mean(volumes_arr[-20:])) if len(volumes_arr) >= 20 else 0

        tech = hist_data.get("technicals", {})
        rsi = tech.get("rsi")
        bb_lower = tech.get("bb_lower")
        bb_upper = tech.get("bb_upper")
        week52_low = hist_data.get("week52_low")

        # ── Rule 1: Volume anomaly (+30) ─────────────────────────────────────
        if avg_vol_20 > 0 and current_vol > avg_vol_20 * 1.5:
            score += 30
            ratio = current_vol / avg_vol_20
            reasons.append(f"成交量异常 {ratio:.1f}x均量 +30")

        # ── Rule 2: RSI 30-45 oversold reversal zone (+25) ───────────────────
        if rsi is not None and 30 <= rsi <= 45:
            score += 25
            reasons.append(f"RSI反弹区 {rsi:.1f} +25")
        elif rsi is not None and rsi < 30:
            score += 18
            reasons.append(f"RSI超卖 {rsi:.1f} +18")

        # ── Rule 3: Near Bollinger lower band ±2% (+20) ──────────────────────
        if bb_lower is not None and bb_lower > 0:
            deviation = (current_price - bb_lower) / bb_lower
            if -0.02 <= deviation <= 0.02:
                score += 20
                reasons.append(f"布林下轨附近 {deviation*100:+.1f}% +20")

        # ── Rule 4: News/momentum proxy — volume trending up last 5d (+15) ──
        if len(volumes_arr) >= 5:
            recent_avg = float(np.mean(volumes_arr[-5:]))
            older_avg = float(np.mean(volumes_arr[-20:-5])) if len(volumes_arr) >= 20 else recent_avg
            if older_avg > 0 and recent_avg > older_avg * 1.2:
                score += 15
                reasons.append(f"近期热度上升 +15")

        # ── Rule 5: Near 52-week low ±5% (+10) ───────────────────────────────
        if week52_low and week52_low > 0:
            pct_above_low = (current_price - week52_low) / week52_low
            if 0 <= pct_above_low <= 0.05:
                score += 10
                reasons.append(f"52周低点附近 +{pct_above_low*100:.1f}%上方 +10")

        # ── Bonus: MACD bullish crossover ────────────────────────────────────
        macd = tech.get("macd")
        macd_signal = tech.get("macd_signal")
        if macd is not None and macd_signal is not None and macd > macd_signal and macd > 0:
            score += 5
            reasons.append("MACD金叉 +5")

    except Exception as e:
        logger.warning(f"Score error for {ticker}: {e}")

    return {
        "ticker": ticker,
        "score": score,
        "reasons": reasons,
        "price": hist_data.get("price"),
        "change_pct": hist_data.get("change_pct"),
        "volume": hist_data.get("volume"),
        "company_name": hist_data.get("company_name", ticker),
        "technicals": hist_data.get("technicals", {}),
        "scored_at": time.time(),
    }


async def _fetch_batch(tickers: list) -> list:
    """Fetch a batch of tickers and return scored results."""
    from services.stock_data import fetch_stock_data

    tasks = [fetch_stock_data(t, period="3mo", interval="1d") for t in tickers]
    results = await asyncio.gather(*tasks, return_exceptions=True)

    scored = []
    for ticker, result in zip(tickers, results):
        if isinstance(result, Exception) or "error" in (result or {}):
            continue
        scored.append(_score_stock(ticker, result))
    return scored


async def run_scan(db_session=None) -> list:
    """Full scan of all candidates. Returns top50 list."""
    from data.candidates import ALL_CANDIDATES

    _scan_state["status"] = "scanning"
    _scan_state["progress"] = 0
    _scan_state["total_candidates"] = len(ALL_CANDIDATES)
    _scan_state["scanned"] = 0

    logger.info(f"Starting market scan: {len(ALL_CANDIDATES)} candidates")

    all_scores: list[dict] = []
    batches = [ALL_CANDIDATES[i:i + _BATCH_SIZE] for i in range(0, len(ALL_CANDIDATES), _BATCH_SIZE)]

    for i, batch in enumerate(batches):
        try:
            batch_results = await _fetch_batch(batch)
            all_scores.extend(batch_results)
            _scan_state["scanned"] += len(batch)
            _scan_state["progress"] = int(_scan_state["scanned"] / len(ALL_CANDIDATES) * 100)

            if i < len(batches) - 1:
                await asyncio.sleep(_BATCH_DELAY)

        except Exception as e:
            logger.error(f"Batch {i} error: {e}")

    # Sort by score descending
    all_scores.sort(key=lambda x: x["score"], reverse=True)

    # Track low-score streaks
    top50_tickers = {s["ticker"] for s in all_scores[:_TOP_N]}
    for s in all_scores:
        t = s["ticker"]
        if t not in top50_tickers:
            _scan_state["low_score_streak"][t] = _scan_state["low_score_streak"].get(t, 0) + 1
        else:
            _scan_state["low_score_streak"][t] = 0

    # Evict tickers with too many low-score streaks (optional — affects next scan)
    evicted = [t for t, cnt in _scan_state["low_score_streak"].items() if cnt >= _LOW_SCORE_EVICT_ROUNDS]
    if evicted:
        logger.info(f"Evicting {len(evicted)} tickers from next scan consideration: {evicted[:5]}...")

    top50 = all_scores[:_TOP_N]
    _scan_state["top50"] = top50
    _scan_state["status"] = "done"
    _scan_state["last_scan_at"] = time.time()
    _scan_state["progress"] = 100

    logger.info(f"Scan complete. Top scorer: {top50[0]['ticker'] if top50 else 'none'} "
                f"({top50[0]['score'] if top50 else 0} pts)")

    # Persist to SQLite
    if db_session:
        await _persist_scan(top50, db_session)

    return top50


async def _persist_scan(top50: list, db) -> None:
    """Save scan results to DB for persistence across restarts."""
    from sqlalchemy import text
    try:
        await db.execute(text("DELETE FROM scanner_results"))
        for rank, item in enumerate(top50):
            await db.execute(
                text("""INSERT INTO scanner_results
                        (ticker, score, reasons, price, change_pct, company_name, scanned_at, rank)
                        VALUES (:ticker, :score, :reasons, :price, :change_pct, :company_name, :scanned_at, :rank)"""),
                {
                    "ticker": item["ticker"],
                    "score": item["score"],
                    "reasons": json.dumps(item.get("reasons", [])),
                    "price": item.get("price"),
                    "change_pct": item.get("change_pct"),
                    "company_name": item.get("company_name", item["ticker"]),
                    "scanned_at": int(item.get("scored_at", time.time())),
                    "rank": rank + 1,
                }
            )
        await db.commit()
        logger.info(f"Scan results persisted to DB")
    except Exception as e:
        logger.error(f"Persist scan error: {e}")


async def load_from_db(db) -> bool:
    """Load previous scan results from DB on startup."""
    from sqlalchemy import text
    try:
        result = await db.execute(
            text("SELECT ticker, score, reasons, price, change_pct, company_name, scanned_at, rank "
                 "FROM scanner_results ORDER BY rank ASC LIMIT 50")
        )
        rows = result.fetchall()
        if not rows:
            return False

        top50 = []
        for row in rows:
            top50.append({
                "ticker": row[0],
                "score": row[1],
                "reasons": json.loads(row[2]) if row[2] else [],
                "price": row[3],
                "change_pct": row[4],
                "company_name": row[5],
                "scored_at": row[6],
                "rank": row[7],
            })

        _scan_state["top50"] = top50
        _scan_state["last_scan_at"] = top50[0]["scored_at"] if top50 else None
        _scan_state["status"] = "done"
        _scan_state["progress"] = 100
        logger.info(f"Loaded {len(top50)} scan results from DB")
        return True
    except Exception as e:
        logger.warning(f"Load scan from DB failed: {e}")
        return False
