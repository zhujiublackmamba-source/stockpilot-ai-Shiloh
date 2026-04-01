"""
AI Paper Trading Engine — 机构级策略系统
融合：海龟法则 / Livermore趋势 / Dalio环境分层 / Renaissance均值回归
     Kelly公式 / AQR动量因子 / Taleb黑天鹅保护
"""
import asyncio
import json
import logging
import math
import time
from typing import Optional

import numpy as np

logger = logging.getLogger(__name__)

# ── 全局配置 ──────────────────────────────────────────────────────────────────
INITIAL_CASH = 200.0
MAX_POSITIONS = 8
MAX_POSITION_PCT = 0.20          # 单笔上限20%
MIN_POSITION_USD = 10.0          # 最小$10
RISK_PER_TRADE_PCT = 0.01        # 每笔最多亏总资产1%

ENTRY_SCORE_MIN = 65             # 入场最低分
ENTRY_SCORE_HIGH = 80            # 高置信加码

# ATR倍数（自适应）
ATR_MULT_HIGH_VOL = 1.5          # ATR/price > 3%
ATR_MULT_MID_VOL  = 2.0          # ATR/price 1-3%
ATR_MULT_LOW_VOL  = 2.5          # ATR/price < 1%

# 分层退出阈值
TP_TREND_PARTIAL_PCT = 0.12      # P5: 盈利12% 卖70%
TP_TREND_RSI_MIN     = 70
TP_OVERBOUGHT_RSI    = 78
TP_STRONG_PCT        = 0.20      # P7: 强势止盈20%
SL_TIME_LOSS_DAYS    = 15        # P8: 超时亏损天数
SL_TIME_LOSS_PCT     = -0.01     # P8: 超时亏损-1%
SL_MAX_DAYS          = 21        # P9: 最大持仓天数
SPY_CRASH_PCT        = -0.04     # P3: 大盘暴跌4%
VIX_PANIC            = 40        # P4: VIX恐慌阈值

_paused = False
_trading_mode = "conservative"  # "conservative" | "aggressive"
_advisor_mode = "advisor"  # "advisor" | "auto"  — advisor = AI recommends, user approves; auto = fully automatic

# Advisor recommendations (today's queue)
_advisor_recommendations: list[dict] = []  # [{ticker, action, price, confidence, reason, signal, score, timestamp}]

# Staged entry (分批建仓) — second batch pending orders
_pending_staged: dict = {}  # {ticker: {"amount": float, "trigger_price": float, "created_at": float, "expires_at": float}}
_circuit_breaker_active = False
_circuit_breaker_date: Optional[str] = None  # date string "YYYY-MM-DD"
_daily_starting_capital: Optional[float] = None

# ── Mode parameter profiles ────────────────────────────────────────────────────
MODE_CONFIG = {
    "conservative": {
        "entry_score_min":  65,
        "max_positions":    8,
        "max_position_pct": 0.15,   # 15% of total assets per position
        "tp_partial_pct":   0.12,   # P5: sell 70% at +12%
        "tp_strong_pct":    0.20,   # P7: full sell at +20%
        "sl_fixed":         None,   # use ATR-based stop
        "vix_reduce":       25,     # reduce on VIX > 25
    },
    "aggressive": {
        "entry_score_min":  50,
        "max_positions":    12,
        "max_position_pct": 0.25,   # 25% of total assets
        "tp_partial_pct":   0.05,   # P5: sell 70% at +5%
        "tp_strong_pct":    0.05,   # P7: full sell at +5% (fast in/out)
        "sl_fixed":         0.03,   # fixed -3% stop loss
        "vix_reduce":       None,   # no VIX limit
    },
}

SHORT_TERM_TAX_RATE = 0.24  # 24% short-term capital gains


def _calc_pnl_net(pnl: float) -> float:
    """After-tax PnL: tax only applies to profits."""
    if pnl > 0:
        return round(pnl * (1 - SHORT_TERM_TAX_RATE), 4)
    return round(pnl, 4)


def _calc_true_costs(sale_amount: float, shares: float, holding_days: int, gross_pnl: float) -> dict:
    """Robinhood hidden costs + tax simulation"""
    sec_fee = sale_amount * 0.0000278
    finra_fee = max(shares * 0.000166, 0.01)
    pfof_spread = sale_amount * 0.0005
    total_fees = sec_fee + finra_fee + pfof_spread

    tax_rate = SHORT_TERM_TAX_RATE if holding_days < 365 else 0.15
    tax = gross_pnl * tax_rate if gross_pnl > 0 else 0
    net_pnl = gross_pnl - total_fees - tax

    return {
        "gross_pnl": round(gross_pnl, 4),
        "fees": round(total_fees, 4),
        "tax": round(tax, 4),
        "tax_rate": tax_rate,
        "net_pnl": round(net_pnl, 4),
    }


def get_mode() -> str:
    return _trading_mode


def set_mode(mode: str):
    global _trading_mode
    if mode in MODE_CONFIG:
        _trading_mode = mode


async def load_mode_from_db(db) -> None:
    """Load persisted mode from AppSettings on startup."""
    global _trading_mode
    from sqlalchemy import text
    try:
        r = await db.execute(text("SELECT value FROM app_settings WHERE key='paper_trading_mode'"))
        row = r.fetchone()
        if row and row[0] in MODE_CONFIG:
            _trading_mode = row[0]
    except Exception:
        pass


async def save_mode_to_db(mode: str, db) -> None:
    from sqlalchemy import text
    from datetime import datetime
    existing = await db.execute(text("SELECT id FROM app_settings WHERE key='paper_trading_mode'"))
    if existing.fetchone():
        await db.execute(text("UPDATE app_settings SET value=:v, updated_at=:t WHERE key='paper_trading_mode'"),
                         {"v": mode, "t": datetime.utcnow()})
    else:
        await db.execute(text("INSERT INTO app_settings (key, value, updated_at) VALUES ('paper_trading_mode',:v,:t)"),
                         {"v": mode, "t": datetime.utcnow()})
    await db.commit()


def set_paused(v: bool):
    global _paused
    _paused = v


def is_paused() -> bool:
    return _paused


# ── Advisor mode ─────────────────────────────────────────────────────────────

def get_advisor_mode() -> str:
    return _advisor_mode


def set_advisor_mode(mode: str):
    global _advisor_mode
    if mode in ("advisor", "auto"):
        _advisor_mode = mode


def _clear_stale_recommendations():
    """Remove recommendations from previous days."""
    global _advisor_recommendations
    from datetime import date
    today = date.today().isoformat()
    _advisor_recommendations = [
        r for r in _advisor_recommendations
        if r.get("date") == today
    ]


def add_recommendation(rec: dict):
    """Add an advisor recommendation (called instead of executing trade in advisor mode)."""
    _clear_stale_recommendations()
    # Deduplicate: remove existing rec for same ticker+action
    _advisor_recommendations[:] = [
        r for r in _advisor_recommendations
        if not (r["ticker"] == rec["ticker"] and r["action"] == rec["action"])
    ]
    _advisor_recommendations.append(rec)


def get_recommendations() -> list[dict]:
    """Return today's recommendations sorted by confidence desc."""
    _clear_stale_recommendations()
    return sorted(_advisor_recommendations, key=lambda x: x.get("confidence", 0), reverse=True)


async def advisor_execute(ticker: str, action: str, amount: float, db) -> dict:
    """User confirmed an advisor recommendation — execute the trade now."""
    from sqlalchemy import text

    ticker = ticker.upper()
    # Remove from recommendations
    _advisor_recommendations[:] = [
        r for r in _advisor_recommendations
        if not (r["ticker"] == ticker and r["action"] == action)
    ]

    if action == "buy":
        # Fetch current price
        from .stock_data import fetch_stock_data
        stock_data = await fetch_stock_data(ticker, period="1y")
        price = stock_data.get("price", 0)
        if price <= 0:
            return {"error": f"无法获取 {ticker} 当前价格"}

        # Check cash
        acct = await _get_account_row(db)
        if acct["cash"] < amount:
            return {"error": f"现金不足: ${acct['cash']:.2f} < ${amount:.2f}"}

        shares = round(amount / price, 6)
        if shares <= 0:
            return {"error": "金额太小"}

        # Calculate entry score & stop
        mc = await get_market_context_cached(db)
        market_state = mc.get("state", "NEUTRAL")
        score_result = calculate_entry_score(stock_data, 70, "near_entry", market_state)
        entry_score = score_result["total"]

        ohlcv = stock_data.get("ohlcv", [])
        atr = _calc_atr(ohlcv) or price * 0.02
        cfg = MODE_CONFIG[_trading_mode]
        if cfg.get("sl_fixed"):
            stop_price = round(price * (1 - cfg["sl_fixed"]), 4)
        else:
            atr_mult = _get_atr_multiplier(atr, price)
            stop_price = round(price - atr * atr_mult, 4)

        now_ts = int(time.time())
        cost = round(shares * price, 4)

        await db.execute(
            text("UPDATE paper_account SET cash = cash - :cost WHERE id = 1"),
            {"cost": cost}
        )
        await db.execute(
            text("""INSERT INTO paper_positions
                    (ticker, shares, avg_cost, current_price, opened_at, entry_score,
                     stop_price, trailing_stop, highest_price, partial_sold)
                    VALUES (:t, :sh, :p, :p, :ts, :sc, :sp, :sp, :p, 0)"""),
            {"t": ticker, "sh": shares, "p": price, "ts": now_ts,
             "sc": entry_score, "sp": stop_price}
        )
        await db.execute(
            text("""INSERT INTO paper_trades
                    (ticker, action, shares, price, reason, timestamp, pnl_realized, entry_score)
                    VALUES (:t, 'buy', :sh, :p, :r, :ts, NULL, :sc)"""),
            {"t": ticker, "sh": shares, "p": price,
             "r": f"顾问模式确认买入 ${amount:.0f}", "ts": now_ts, "sc": entry_score}
        )
        await db.commit()
        logger.info(f"[Advisor Execute] BUY {ticker} {shares:.4f}股 @${price:.2f} = ${cost:.2f}")
        return {
            "action": "buy", "ticker": ticker, "shares": shares,
            "price": price, "cost": cost, "entry_score": entry_score,
        }

    elif action == "sell":
        existing = await db.execute(
            text("SELECT id, shares, avg_cost FROM paper_positions WHERE ticker = :t"), {"t": ticker}
        )
        row = existing.fetchone()
        if not row:
            return {"error": f"未持有 {ticker}"}

        from .stock_data import fetch_stock_data
        stock_data = await fetch_stock_data(ticker, period="1d")
        price = stock_data.get("price", 0)
        if price <= 0:
            return {"error": f"无法获取 {ticker} 当前价格"}

        result = await _execute_sell(ticker, None, price, "顾问模式确认卖出", db)
        return result or {"action": "sell", "ticker": ticker, "price": price}

    return {"error": f"未知操作: {action}"}


def get_circuit_breaker_status() -> dict:
    return {
        "active": _circuit_breaker_active,
        "triggered_date": _circuit_breaker_date,
    }


def _check_and_reset_circuit_breaker():
    """Auto-reset circuit breaker on a new day."""
    global _circuit_breaker_active, _circuit_breaker_date, _daily_starting_capital
    from datetime import date
    today = date.today().isoformat()
    if _circuit_breaker_date and _circuit_breaker_date != today:
        _circuit_breaker_active = False
        _circuit_breaker_date = None
        _daily_starting_capital = None
        logger.info("[Paper] Circuit breaker auto-reset for new day.")


async def update_circuit_breaker(db) -> bool:
    """
    Calculate today's realized + unrealized P&L.
    If daily loss exceeds 2%, activate circuit breaker (blocks new buys).
    Returns True if circuit breaker is now active.
    """
    global _circuit_breaker_active, _circuit_breaker_date, _daily_starting_capital
    from sqlalchemy import text
    from datetime import date

    _check_and_reset_circuit_breaker()

    today = date.today().isoformat()
    total = await _recalc_total(db)

    # Record starting capital at beginning of day
    if _daily_starting_capital is None:
        _daily_starting_capital = total
        return _circuit_breaker_active

    if _daily_starting_capital <= 0:
        return _circuit_breaker_active

    daily_pnl_pct = (total - _daily_starting_capital) / _daily_starting_capital * 100

    if daily_pnl_pct < -2.0:
        if not _circuit_breaker_active:
            _circuit_breaker_active = True
            _circuit_breaker_date = today
            logger.warning(
                f"[Paper] CIRCUIT BREAKER ACTIVATED — daily loss {daily_pnl_pct:.2f}% "
                f"(started=${_daily_starting_capital:.2f}, now=${total:.2f})"
            )
    return _circuit_breaker_active


# ══════════════════════════════════════════════════════════════════════════════
# 工具函数
# ══════════════════════════════════════════════════════════════════════════════

def _calc_atr(ohlcv: list, period: int = 14) -> Optional[float]:
    """Average True Range from OHLCV bars."""
    if len(ohlcv) < period + 1:
        return None
    trs = []
    for i in range(1, len(ohlcv)):
        h = ohlcv[i]["high"]
        l = ohlcv[i]["low"]
        prev_c = ohlcv[i - 1]["close"]
        trs.append(max(h - l, abs(h - prev_c), abs(l - prev_c)))
    return float(np.mean(trs[-period:]))


def _calc_z_score(closes: list) -> Optional[float]:
    """Z-score of last price vs 20-day mean."""
    if len(closes) < 20:
        return None
    arr = np.array(closes[-20:], dtype=float)
    mean = float(np.mean(arr))
    std = float(np.std(arr))
    if std == 0:
        return 0.0
    return (closes[-1] - mean) / std


def _calc_sma(closes: list, n: int) -> Optional[float]:
    if len(closes) < n:
        return None
    return float(np.mean(closes[-n:]))


def _calc_rsi(closes: list, period: int = 14) -> Optional[float]:
    arr = np.array(closes, dtype=float)
    if len(arr) < period + 1:
        return None
    deltas = np.diff(arr)
    gains = np.where(deltas > 0, deltas, 0.0)
    losses = np.where(deltas < 0, -deltas, 0.0)
    avg_gain = np.mean(gains[-period:])
    avg_loss = np.mean(losses[-period:])
    if avg_loss == 0:
        return 100.0
    return 100 - (100 / (1 + avg_gain / avg_loss))


def _get_atr_multiplier(atr: float, price: float) -> float:
    ratio = atr / price if price > 0 else 0.02
    if ratio > 0.03:
        return ATR_MULT_HIGH_VOL
    elif ratio > 0.01:
        return ATR_MULT_MID_VOL
    else:
        return ATR_MULT_LOW_VOL


# ══════════════════════════════════════════════════════════════════════════════
# 策略一：七因子入场评分
# ══════════════════════════════════════════════════════════════════════════════

def calculate_entry_score(
    stock_data: dict,
    confidence: float,
    signal: str,
    market_state: str = "NEUTRAL",
) -> dict:
    """
    Returns {"total": int, "factors": {...}, "breakdown": [...]}
    """
    factors = {}
    breakdown = []
    closes = [b["close"] for b in stock_data.get("ohlcv", [])]
    volumes = [b["volume"] for b in stock_data.get("ohlcv", [])]
    tech = stock_data.get("technicals", {})
    price = stock_data.get("price") or (closes[-1] if closes else 0)

    # Factor 1 — Trend (Livermore + AQR momentum): 20pts + SMA200 filter
    sma20 = tech.get("sma20") or _calc_sma(closes, 20)
    sma50 = tech.get("sma50") or _calc_sma(closes, 50)
    sma200 = tech.get("sma200") or _calc_sma(closes, 200)

    # SMA200趋势过滤（最重要）
    above_sma200 = bool(sma200 and price and price > sma200)
    golden_cross = bool(sma50 and sma200 and sma50 > sma200)
    downtrend_cap = False
    sma200_bonus = 0
    if sma200 and price:
        if price > sma200 and golden_cross:
            sma200_bonus = 20
            breakdown.append(f"趋势加分: +20（价格在200日均线上方，金叉格局）")
        elif price > sma200:
            sma200_bonus = 5
            breakdown.append(f"趋势加分: +5（价格在均线上方但均线未金叉）")
        else:
            downtrend_cap = True
            sma200_bonus = 0
            breakdown.append(f"趋势警告: 价格在200日均线下方，评分上限50分，不建议买入")
    factors["sma200_trend"] = sma200_bonus

    if sma20 and sma50 and price > sma20 > sma50:
        f1 = 20
        breakdown.append("趋势:价格>SMA20>SMA50 +20")
    elif sma20 and price > sma20:
        f1 = 10
        breakdown.append("趋势:价格>SMA20 +10")
    else:
        f1 = 0
        breakdown.append("趋势:价格<SMA20 +0")
    factors["trend"] = f1

    # Factor 2 — RSI mean-reversion: 20pts
    rsi = tech.get("rsi") or _calc_rsi(closes)
    if rsi is not None and 30 <= rsi <= 45:
        f2 = 20
        breakdown.append(f"RSI超卖反弹区({rsi:.1f}) +20")
    elif rsi is not None and 45 < rsi <= 55:
        f2 = 10
        breakdown.append(f"RSI中性区({rsi:.1f}) +10")
    elif rsi is not None and rsi < 30:
        f2 = 5
        breakdown.append(f"RSI极度超卖({rsi:.1f}) +5")
    else:
        f2 = 0
        breakdown.append(f"RSI偏高({f'{rsi:.1f}' if rsi is not None else '?'}) +0")
    factors["rsi"] = f2

    # Factor 3 — Volume confirmation (Turtle): 15pts
    avg_vol_10d = float(np.mean(volumes[-10:])) if len(volumes) >= 10 else 0
    avg_vol_20d = float(np.mean(volumes[-20:])) if len(volumes) >= 20 else 0
    avg_vol = avg_vol_10d if avg_vol_10d > 0 else avg_vol_20d
    cur_vol = volumes[-1] if volumes else 0
    vol_ratio = (cur_vol / avg_vol) if avg_vol > 0 else 0
    if avg_vol > 0 and cur_vol > avg_vol * 2.0:
        f3 = 15
        volume_quality = "strong"
        breakdown.append(f"放量突破: +10分 ({vol_ratio:.1f}x均量)")
    elif avg_vol > 0 and cur_vol > avg_vol * 1.2:
        f3 = 10
        volume_quality = "normal"
        breakdown.append(f"成交量放大{vol_ratio:.1f}x +10")
    else:
        f3 = -15  # 成交量不足 -15分
        volume_quality = "weak"
        breakdown.append(f"成交量不足: -15分 ({vol_ratio:.1f}x < 1.2x均量)")
    factors["volume"] = f3

    # Factor 4 — Bollinger position: 15pts
    bb_lower = tech.get("bb_lower")
    bb_middle = tech.get("bb_middle")
    bb_upper = tech.get("bb_upper")
    if bb_lower and bb_middle and price:
        if bb_lower <= price <= bb_middle:
            f4 = 15
            breakdown.append("布林:下轨到中轨 +15")
        elif bb_middle and abs(price - bb_middle) / bb_middle < 0.01:
            f4 = 8
            breakdown.append("布林:中轨附近 +8")
        elif bb_upper and price >= bb_upper * 0.99:
            f4 = 0
            breakdown.append("布林:上轨附近 +0")
        else:
            f4 = 5
            breakdown.append("布林:其他区间 +5")
    else:
        f4 = 5
        breakdown.append("布林:数据不足 +5")
    factors["bollinger"] = f4

    # Factor 5 — MACD momentum: 10pts
    macd = tech.get("macd")
    macd_signal = tech.get("macd_signal")
    macd_hist = tech.get("macd_histogram")
    if macd is not None and macd_signal is not None and macd > macd_signal:
        f5 = 10
        breakdown.append("MACD金叉 +10")
    elif macd_hist is not None and macd_hist > 0:
        f5 = 7
        breakdown.append("MACD柱正值 +7")
    else:
        f5 = 0
        breakdown.append("MACD下行 +0")
    factors["macd"] = f5

    # Factor 6 — AI confidence: 15pts
    if confidence >= 80:
        f6 = 15
        breakdown.append(f"AI置信{confidence:.0f}% +15")
    elif confidence >= 70:
        f6 = 10
        breakdown.append(f"AI置信{confidence:.0f}% +10")
    else:
        f6 = 0
        breakdown.append(f"AI置信{confidence:.0f}% +0")
    factors["ai_confidence"] = f6

    # Factor 7 — Market environment (Dalio): ±10~-20
    env_map = {"BULL": 10, "NEUTRAL": 0, "BEAR": -10, "PANIC": -20}
    f7 = env_map.get(market_state, 0)
    state_cn = {"BULL": "🟢牛市", "NEUTRAL": "⚪震荡", "BEAR": "🔴熊市", "PANIC": "☠恐慌"}
    breakdown.append(f"市场环境:{state_cn.get(market_state,'?')} {f7:+d}")
    factors["market_env"] = f7

    # Renaissance Z-score bonus
    z = _calc_z_score(closes)
    z_bonus = 0
    if z is not None:
        if z < -2.0:
            z_bonus = 15
            breakdown.append(f"Z-score极度超卖({z:.2f}) +15")
        elif z < -1.5:
            z_bonus = 10
            breakdown.append(f"Z-score超卖({z:.2f}) +10")
        elif z > 0:
            z_bonus = -5
            breakdown.append(f"Z-score正值({z:.2f}) -5")
    factors["z_score"] = z_bonus

    total = f1 + f2 + f3 + f4 + f5 + f6 + f7 + z_bonus + sma200_bonus
    total = max(0, min(100, total))

    # 下跌趋势强制上限50分
    if downtrend_cap and total > 50:
        total = 50
        logger.info(f"[Score] 下跌趋势上限生效，评分压至50")

    # Earnings warning: cap score if earnings within 3 days
    earnings = stock_data.get("earnings")
    if earnings and earnings.get("warning"):
        total = min(total, 40)
        breakdown.append(f"财报警告: {earnings['days_until']}天后有财报，评分上限40分")

    return {
        "total": total,
        "factors": factors,
        "breakdown": breakdown,
        "z_score": z,
        "rsi": rsi,
        "market_state": market_state,
        "sma200": round(sma200, 2) if sma200 else None,
        "sma50": round(sma50, 2) if sma50 else None,
        "above_sma200": above_sma200,
        "golden_cross": golden_cross,
        "volume_quality": volume_quality if avg_vol > 0 else "unknown",
    }


# ══════════════════════════════════════════════════════════════════════════════
# 策略二：Kelly + ATR 仓位管理
# ══════════════════════════════════════════════════════════════════════════════

async def calculate_position_size(
    price: float,
    entry_score: int,
    atr: float,
    total_account_value: float,
    db,
) -> float:
    """Returns dollar amount to invest."""
    from sqlalchemy import text

    # Kelly: calculate from trade history
    wins_r = await db.execute(text("SELECT COUNT(*) FROM paper_trades WHERE pnl_realized > 0"))
    total_r = await db.execute(text("SELECT COUNT(*) FROM paper_trades WHERE pnl_realized IS NOT NULL"))
    avg_win_r = await db.execute(text("SELECT AVG(pnl_realized) FROM paper_trades WHERE pnl_realized > 0"))
    avg_loss_r = await db.execute(text("SELECT AVG(pnl_realized) FROM paper_trades WHERE pnl_realized < 0"))

    wins = wins_r.fetchone()[0]
    total = total_r.fetchone()[0]
    avg_win_row = avg_win_r.fetchone()
    avg_loss_row = avg_loss_r.fetchone()

    avg_win = float(avg_win_row[0] or 0)
    avg_loss = abs(float(avg_loss_row[0] or 1))

    if total >= 5 and avg_loss > 0:
        W = wins / total
        R = avg_win / avg_loss if avg_loss > 0 else 1.0
        kelly = W - (1 - W) / R
        kelly = max(0.02, min(0.25, kelly))    # clamp 2%-25%
    else:
        kelly = 0.10                            # default 10%

    # Adjust by entry score
    score_factor = entry_score / 100.0
    adjusted_kelly = kelly * score_factor

    # ATR-based risk sizing
    atr_multiplier = _get_atr_multiplier(atr, price)
    atr_stop_dist = atr * atr_multiplier
    target_risk = total_account_value * RISK_PER_TRADE_PCT
    if atr_stop_dist > 0 and price > 0:
        shares_by_risk = target_risk / atr_stop_dist
        pos_by_risk = shares_by_risk * price
    else:
        pos_by_risk = total_account_value * adjusted_kelly

    # Final = min of Kelly-adjusted and ATR-risk, capped at 20%
    pos_kelly = total_account_value * adjusted_kelly
    position = min(pos_kelly, pos_by_risk, total_account_value * MAX_POSITION_PCT)
    position = max(position, MIN_POSITION_USD)

    # High-confidence bonus
    if entry_score >= ENTRY_SCORE_HIGH:
        position = min(position * 1.3, total_account_value * MAX_POSITION_PCT)

    return round(position, 2)


# ══════════════════════════════════════════════════════════════════════════════
# 市场环境感知
# ══════════════════════════════════════════════════════════════════════════════

async def update_market_context(db) -> dict:
    """Fetch SPY data and update market_context table."""
    from sqlalchemy import text
    from services.stock_data import fetch_stock_data

    try:
        spy = await fetch_stock_data("SPY", period="1y", interval="1d")
        if "error" in spy:
            raise ValueError(spy["error"])

        price = spy.get("price", 0)
        change_pct = spy.get("change_pct", 0)
        tech = spy.get("technicals", {})
        sma50 = tech.get("sma50")
        sma200 = tech.get("sma200")

        # VIX approximation from SPY volatility if VIX not available
        ohlcv = spy.get("ohlcv", [])
        closes = [b["close"] for b in ohlcv[-30:]]
        vix_proxy = None
        if len(closes) >= 20:
            daily_rets = np.diff(np.log(np.array(closes[-21:])))
            vix_proxy = float(np.std(daily_rets) * math.sqrt(252) * 100)

        # Try to fetch actual VIX
        vix_val = vix_proxy
        try:
            vix_data = await fetch_stock_data("^VIX", period="5d", interval="1d")
            if "error" not in vix_data and vix_data.get("price"):
                vix_val = float(vix_data["price"])
        except Exception:
            pass

        # Market state classification
        if vix_val and vix_val > VIX_PANIC:
            state = "PANIC"
        elif price and sma200 and price < sma200:
            state = "BEAR"
        elif price and sma200 and price > sma200 and sma50 and sma50 > sma200 and vix_val and vix_val < 20:
            state = "BULL"
        else:
            state = "NEUTRAL"

        # Trend strength
        trend_str = 50.0
        if sma200 and sma200 > 0:
            trend_str = float(np.clip((price - sma200) / sma200 * 1000 + 50, 0, 100))

        await db.execute(text("DELETE FROM market_context"))
        await db.execute(
            text("""INSERT INTO market_context
                    (spy_price, spy_sma50, spy_sma200, spy_1d_change, vix,
                     market_state, trend_strength, updated_at)
                    VALUES (:p, :s50, :s200, :ch, :vix, :st, :ts, :now)"""),
            {"p": price, "s50": sma50, "s200": sma200, "ch": change_pct,
             "vix": vix_val, "st": state, "ts": trend_str, "now": int(time.time())}
        )
        await db.commit()
        return {"state": state, "vix": vix_val, "spy_1d_change": change_pct, "trend_strength": trend_str}

    except Exception as e:
        logger.warning(f"Market context update error: {e}")
        # Return cached
        result = await db.execute(
            text("SELECT market_state, vix, spy_1d_change, trend_strength FROM market_context LIMIT 1")
        )
        row = result.fetchone()
        if row:
            return {"state": row[0], "vix": row[1], "spy_1d_change": row[2], "trend_strength": row[3]}
        return {"state": "NEUTRAL", "vix": 20.0, "spy_1d_change": 0.0, "trend_strength": 50.0}


async def get_market_context_cached(db) -> dict:
    from sqlalchemy import text
    result = await db.execute(
        text("SELECT market_state, vix, spy_1d_change, trend_strength, spy_price, updated_at FROM market_context LIMIT 1")
    )
    row = result.fetchone()
    if row:
        return {
            "state": row[0] or "NEUTRAL",
            "vix": row[1],
            "spy_1d_change": row[2],
            "trend_strength": row[3],
            "spy_price": row[4],
            "updated_at": row[5],
        }
    return {"state": "NEUTRAL", "vix": None, "spy_1d_change": 0, "trend_strength": 50, "spy_price": None}


# ══════════════════════════════════════════════════════════════════════════════
# 账户 CRUD
# ══════════════════════════════════════════════════════════════════════════════

async def _get_account_row(db):
    from sqlalchemy import text
    result = await db.execute(text("SELECT id, cash FROM paper_account LIMIT 1"))
    row = result.fetchone()
    if row:
        return {"id": row[0], "cash": float(row[1])}
    # Create fresh
    now = int(time.time())
    await db.execute(
        text("INSERT INTO paper_account (cash, total_value, created_at) VALUES (:c, :tv, :now)"),
        {"c": INITIAL_CASH, "tv": INITIAL_CASH, "now": now}
    )
    await db.commit()
    result2 = await db.execute(text("SELECT id, cash FROM paper_account LIMIT 1"))
    row2 = result2.fetchone()
    return {"id": row2[0], "cash": float(row2[1])}


async def _recalc_total(db) -> float:
    from sqlalchemy import text
    acct = await _get_account_row(db)
    pos_r = await db.execute(text("SELECT SUM(shares * current_price) FROM paper_positions"))
    pos_val = float(pos_r.fetchone()[0] or 0)
    return round(acct["cash"] + pos_val, 4)


async def get_account(db) -> dict:
    from sqlalchemy import text

    acct = await _get_account_row(db)
    pos_r = await db.execute(text("SELECT SUM(shares * current_price) FROM paper_positions"))
    pos_val = float(pos_r.fetchone()[0] or 0)
    total = round(acct["cash"] + pos_val, 2)

    # PnL vs. initial (adjusted for capital events)
    init_r = await db.execute(text("SELECT MIN(total_value) FROM paper_equity_snapshots WHERE is_capital_event=1"))
    init_row = init_r.fetchone()
    baseline = float(init_row[0]) if init_row and init_row[0] else INITIAL_CASH

    # Total invested (all injections - withdrawals)
    cap_r = await db.execute(text("SELECT COALESCE(SUM(delta),0) FROM capital_adjustments"))
    total_injected = float(cap_r.fetchone()[0] or 0)
    true_baseline = INITIAL_CASH + total_injected

    pnl = total - true_baseline
    pnl_pct = (pnl / true_baseline * 100) if true_baseline > 0 else 0

    # Win rate
    wins_r = await db.execute(text("SELECT COUNT(*) FROM paper_trades WHERE pnl_realized > 0"))
    total_r = await db.execute(text("SELECT COUNT(*) FROM paper_trades WHERE pnl_realized IS NOT NULL"))
    avg_win_r = await db.execute(text("SELECT AVG(pnl_realized) FROM paper_trades WHERE pnl_realized > 0"))
    avg_loss_r = await db.execute(text("SELECT AVG(ABS(pnl_realized)) FROM paper_trades WHERE pnl_realized < 0"))

    wins = wins_r.fetchone()[0]
    total_trades = total_r.fetchone()[0]
    avg_win = float((avg_win_r.fetchone()[0] or 0))
    avg_loss = float((avg_loss_r.fetchone()[0] or 0))
    losses = total_trades - wins
    win_rate = (wins / total_trades * 100) if total_trades else 0
    r_ratio = (avg_win / avg_loss) if avg_loss > 0 else 0

    # Kelly
    kelly = 0.10
    if total_trades >= 5 and avg_loss > 0:
        W = wins / total_trades
        R = r_ratio if r_ratio > 0 else 1
        kelly = max(0.02, min(0.25, W - (1 - W) / R))

    # Sharpe (last 30 snapshots)
    snap_r = await db.execute(
        text("SELECT total_value FROM paper_equity_snapshots WHERE is_capital_event=0 ORDER BY timestamp DESC LIMIT 30")
    )
    snap_vals = [float(r[0]) for r in snap_r.fetchall()]
    sharpe = None
    if len(snap_vals) >= 5:
        rets = np.diff(np.array(snap_vals[::-1]))
        if np.std(rets) > 0:
            sharpe = round(float(np.mean(rets) / np.std(rets) * math.sqrt(252)), 2)

    # Max drawdown
    max_dd = None
    all_snaps_r = await db.execute(
        text("SELECT total_value FROM paper_equity_snapshots ORDER BY timestamp ASC")
    )
    all_vals = [float(r[0]) for r in all_snaps_r.fetchall()]
    if len(all_vals) >= 2:
        arr = np.array(all_vals)
        peak = np.maximum.accumulate(arr)
        dd = (arr - peak) / peak
        max_dd = round(float(np.min(dd)) * 100, 2)

    mc = await get_market_context_cached(db)

    # 今日已实现亏损（用于熔断显示）
    import time as _time
    from datetime import datetime
    today_start = int(datetime.now().replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    loss_r = await db.execute(
        text("SELECT COALESCE(SUM(pnl_realized),0) FROM paper_trades WHERE timestamp >= :ts AND pnl_realized < 0"),
        {"ts": today_start},
    )
    today_realized_loss = float(loss_r.fetchone()[0] or 0)
    capital_base = true_baseline
    cb_threshold = round(capital_base * 0.02, 2)

    return {
        "cash": round(acct["cash"], 2),
        "position_value": round(pos_val, 2),
        "total_value": total,
        "true_baseline": round(true_baseline, 2),
        "pnl": round(pnl, 2),
        "pnl_pct": round(pnl_pct, 2),
        "initial_cash": INITIAL_CASH,
        "win_rate": round(win_rate, 1),
        "total_trades": total_trades,
        "wins": wins,
        "losses": losses,
        "avg_win_pct": round(avg_win, 2),
        "avg_loss_pct": round(avg_loss, 2),
        "r_ratio": round(r_ratio, 2),
        "kelly_pct": round(kelly * 100, 1),
        "sharpe": sharpe,
        "max_drawdown": max_dd,
        "is_paused": _paused,
        "trading_mode": _trading_mode,
        "market_state": mc.get("state", "NEUTRAL"),
        "vix": mc.get("vix"),
        "spy_1d_change": mc.get("spy_1d_change"),
        "circuit_breaker_active": _circuit_breaker_active,
        "today_realized_loss": round(today_realized_loss, 2),
        "circuit_breaker_threshold": cb_threshold,
    }


async def get_positions(db) -> list:
    from sqlalchemy import text
    result = await db.execute(
        text("""SELECT id, ticker, shares, avg_cost, current_price, opened_at,
                       entry_score, atr, stop_price, trailing_stop, highest_price,
                       entry_factors, partial_sold
                FROM paper_positions ORDER BY opened_at DESC""")
    )
    rows = result.fetchall()
    positions = []
    for row in rows:
        shares = float(row[2])
        avg_cost = float(row[3])
        current_price = float(row[4])
        pnl = (current_price - avg_cost) * shares
        pnl_pct = ((current_price - avg_cost) / avg_cost * 100) if avg_cost else 0
        days_held = int((time.time() - int(row[5])) / 86400) if row[5] else 0
        dist_to_stop = None
        if row[8]:  # stop_price
            dist_to_stop = round((current_price - float(row[8])) / current_price * 100, 2)

        positions.append({
            "id": row[0],
            "ticker": row[1],
            "shares": round(shares, 6),
            "avg_cost": round(avg_cost, 4),
            "current_price": round(current_price, 4),
            "market_value": round(current_price * shares, 2),
            "pnl": round(pnl, 2),
            "pnl_pct": round(pnl_pct, 2),
            "opened_at": row[5],
            "days_held": days_held,
            "entry_score": row[6],
            "atr": row[7],
            "stop_price": round(float(row[8]), 4) if row[8] else None,
            "trailing_stop": round(float(row[9]), 4) if row[9] else None,
            "highest_price": round(float(row[10]), 4) if row[10] else None,
            "entry_factors": json.loads(row[11]) if row[11] else None,
            "partial_sold": bool(row[12]),
            "dist_to_stop_pct": dist_to_stop,
        })
    return positions


async def get_trades(db, limit: int = 50) -> list:
    from sqlalchemy import text
    result = await db.execute(
        text("""SELECT id, ticker, action, shares, price, reason, timestamp,
                       pnl_realized, entry_score, pnl_net
                FROM paper_trades ORDER BY timestamp DESC LIMIT :limit"""),
        {"limit": limit}
    )
    return [
        {
            "id": row[0], "ticker": row[1], "action": row[2],
            "shares": round(float(row[3]), 6), "price": round(float(row[4]), 4),
            "reason": row[5], "timestamp": row[6],
            "pnl_realized": round(float(row[7]), 2) if row[7] is not None else None,
            "entry_score": row[8],
            "pnl_net": round(float(row[9]), 2) if row[9] is not None else None,
        }
        for row in result.fetchall()
    ]


async def get_equity_snapshots(db, limit: int = 300) -> list:
    from sqlalchemy import text
    result = await db.execute(
        text("""SELECT timestamp, total_value, is_capital_event, event_note
                FROM paper_equity_snapshots ORDER BY timestamp ASC LIMIT :limit"""),
        {"limit": limit}
    )
    return [
        {"timestamp": row[0], "value": round(float(row[1]), 2),
         "is_capital_event": bool(row[2]), "event_note": row[3]}
        for row in result.fetchall()
    ]


# ══════════════════════════════════════════════════════════════════════════════
# 策略三：入场 + Kelly/ATR 仓位
# ══════════════════════════════════════════════════════════════════════════════

async def try_buy(
    ticker: str,
    price: float,
    signal: str,
    confidence: float,
    stock_data: dict,
    db,
) -> Optional[dict]:
    if _paused or price <= 0:
        return None
    if signal == "danger_zone":
        return None

    # Circuit breaker check
    _check_and_reset_circuit_breaker()
    if _circuit_breaker_active:
        logger.info(f"[Paper] CIRCUIT BREAKER active — blocking buy {ticker}")
        return None

    from sqlalchemy import text

    # Market context
    mc = await get_market_context_cached(db)
    market_state = mc.get("state", "NEUTRAL")

    # Panic guard: if PANIC, block all buys
    if market_state == "PANIC":
        logger.info(f"[Paper] PANIC market — blocking buy {ticker}")
        return None

    # Mode config
    cfg = MODE_CONFIG[_trading_mode]

    # Seven-factor score
    score_result = calculate_entry_score(stock_data, confidence, signal, market_state)
    entry_score = score_result["total"]

    if entry_score < cfg["entry_score_min"]:
        logger.debug(f"[Paper] {ticker} entry score {entry_score} < {cfg['entry_score_min']} ({_trading_mode}), skip")
        return None

    # Check existing positions
    pos_count_r = await db.execute(text("SELECT COUNT(*) FROM paper_positions"))
    if pos_count_r.fetchone()[0] >= cfg["max_positions"]:
        return None

    existing = await db.execute(text("SELECT id FROM paper_positions WHERE ticker = :t"), {"t": ticker})
    if existing.fetchone():
        return None

    acct = await _get_account_row(db)
    total_val = await _recalc_total(db)

    # ATR + stop price (mode-aware)
    ohlcv = stock_data.get("ohlcv", [])
    atr = _calc_atr(ohlcv) or price * 0.02
    atr_mult = _get_atr_multiplier(atr, price)
    if cfg["sl_fixed"]:
        stop_price = round(price * (1 - cfg["sl_fixed"]), 4)  # aggressive: -3% fixed
    else:
        stop_price = round(price - atr * atr_mult, 4)         # conservative: ATR-based
    trailing_stop = stop_price

    # Position size (capped by mode's max_position_pct)
    full_position_usd = await calculate_position_size(price, entry_score, atr, total_val, db)
    full_position_usd = min(full_position_usd, acct["cash"] * 0.98, total_val * cfg["max_position_pct"])

    if full_position_usd < MIN_POSITION_USD:
        return None

    # Staged entry: first buy uses 50% of planned position
    position_usd = round(full_position_usd * 0.50, 2)
    remaining_amount = round(full_position_usd - position_usd, 2)

    if position_usd < MIN_POSITION_USD:
        # If 50% is too small, use full amount without staging
        position_usd = full_position_usd
        remaining_amount = 0.0

    shares = round(position_usd / price, 6)
    actual_cost = round(shares * price, 4)
    new_cash = round(acct["cash"] - actual_cost, 4)

    await db.execute(
        text("UPDATE paper_account SET cash = :c WHERE id = :id"),
        {"c": new_cash, "id": acct["id"]}
    )
    now = int(time.time())
    await db.execute(
        text("""INSERT INTO paper_positions
                (ticker, shares, avg_cost, current_price, opened_at,
                 entry_score, atr, atr_multiplier, stop_price, trailing_stop,
                 highest_price, entry_factors, partial_sold)
                VALUES (:t, :sh, :ac, :cp, :now,
                        :es, :atr, :am, :sp, :ts,
                        :hp, :ef, 0)"""),
        {
            "t": ticker, "sh": shares, "ac": price, "cp": price, "now": now,
            "es": entry_score, "atr": atr, "am": atr_mult, "sp": stop_price, "ts": trailing_stop,
            "hp": price,
            "ef": json.dumps({"factors": score_result["factors"], "breakdown": score_result["breakdown"]}),
        }
    )
    reason = f"{signal} 评分{entry_score}分 置信{confidence:.0f}%"
    await db.execute(
        text("""INSERT INTO paper_trades (ticker, action, shares, price, reason, timestamp, pnl_realized, entry_score)
                VALUES (:t, 'buy', :sh, :p, :r, :now, NULL, :es)"""),
        {"t": ticker, "sh": shares, "p": price, "r": reason, "now": now, "es": entry_score}
    )
    await db.commit()

    logger.info(f"[Paper] BUY {ticker} {shares:.4f}@${price} score={entry_score} ATRstop=${stop_price:.2f}")

    # Staged entry: store pending second batch if there's a remaining amount
    if remaining_amount >= MIN_POSITION_USD:
        trigger_price = price * 1.01  # trigger at +1%
        _pending_staged[ticker] = {
            "amount": remaining_amount,
            "trigger_price": trigger_price,
            "created_at": time.time(),
            "expires_at": time.time() + 86400 * 3,
        }
        logger.info(f"[分批建仓] {ticker} 第一批${position_usd:.2f}, 第二批${remaining_amount:.2f} 等待触发@${trigger_price:.2f}")

    return {
        "ticker": ticker, "action": "buy", "shares": shares, "price": price,
        "reason": reason, "timestamp": now, "entry_score": entry_score,
        "stop_price": stop_price, "atr": atr,
    }


async def _execute_sell(ticker: str, shares: float, price: float, reason: str, db) -> Optional[dict]:
    """Core sell helper. Does NOT fetch position — caller must validate."""
    from sqlalchemy import text

    pos_r = await db.execute(
        text("SELECT id, avg_cost, entry_score FROM paper_positions WHERE ticker = :t"),
        {"t": ticker}
    )
    pos = pos_r.fetchone()
    if not pos:
        return None

    pos_id, avg_cost, entry_score = pos[0], float(pos[1]), pos[2]
    pnl = round((price - avg_cost) * shares, 4)
    proceeds = round(shares * price, 4)

    acct = await _get_account_row(db)
    await db.execute(
        text("UPDATE paper_account SET cash = :c WHERE id = :id"),
        {"c": round(acct["cash"] + proceeds, 4), "id": acct["id"]}
    )
    await db.execute(text("DELETE FROM paper_positions WHERE id = :id"), {"id": pos_id})
    now = int(time.time())
    pnl_net = _calc_pnl_net(pnl)
    await db.execute(
        text("""INSERT INTO paper_trades (ticker, action, shares, price, reason, timestamp, pnl_realized, entry_score, pnl_net)
                VALUES (:t, 'sell', :sh, :p, :r, :now, :pnl, :es, :pnl_net)"""),
        {"t": ticker, "sh": shares, "p": price, "r": reason, "now": now, "pnl": pnl, "es": entry_score, "pnl_net": pnl_net}
    )
    await db.commit()
    pnl_pct = (pnl / (avg_cost * shares) * 100) if avg_cost * shares > 0 else 0
    logger.info(f"[Paper] SELL {ticker} {shares:.4f}@${price} PnL=${pnl:.2f}({pnl_pct:+.1f}%) net=${pnl_net:.2f} reason={reason}")
    return {
        "ticker": ticker, "action": "sell", "shares": shares, "price": price,
        "reason": reason, "pnl": pnl, "pnl_net": pnl_net, "pnl_pct": round(pnl_pct, 2), "timestamp": now,
    }


async def _execute_partial_sell(ticker: str, sell_pct: float, price: float, reason: str, db) -> Optional[dict]:
    """Sell a percentage of position (e.g., P5 sell 70%)."""
    from sqlalchemy import text

    pos_r = await db.execute(
        text("SELECT id, shares, avg_cost, entry_score FROM paper_positions WHERE ticker = :t"),
        {"t": ticker}
    )
    pos = pos_r.fetchone()
    if not pos:
        return None

    pos_id, total_shares, avg_cost, entry_score = pos[0], float(pos[1]), float(pos[2]), pos[3]
    sell_shares = round(total_shares * sell_pct, 6)
    remain_shares = round(total_shares - sell_shares, 6)
    pnl = round((price - avg_cost) * sell_shares, 4)
    proceeds = round(sell_shares * price, 4)

    acct = await _get_account_row(db)
    await db.execute(
        text("UPDATE paper_account SET cash = :c WHERE id = :id"),
        {"c": round(acct["cash"] + proceeds, 4), "id": acct["id"]}
    )

    if remain_shares < 0.0001:
        await db.execute(text("DELETE FROM paper_positions WHERE id = :id"), {"id": pos_id})
    else:
        await db.execute(
            text("UPDATE paper_positions SET shares = :sh, partial_sold = 1 WHERE id = :id"),
            {"sh": remain_shares, "id": pos_id}
        )

    now = int(time.time())
    pnl_net = _calc_pnl_net(pnl)
    await db.execute(
        text("""INSERT INTO paper_trades (ticker, action, shares, price, reason, timestamp, pnl_realized, entry_score, pnl_net)
                VALUES (:t, 'partial_sell', :sh, :p, :r, :now, :pnl, :es, :pnl_net)"""),
        {"t": ticker, "sh": sell_shares, "p": price, "r": reason, "now": now, "pnl": pnl, "es": entry_score, "pnl_net": pnl_net}
    )
    await db.commit()
    pnl_pct = (pnl / (avg_cost * sell_shares) * 100) if avg_cost * sell_shares > 0 else 0
    logger.info(f"[Paper] PARTIAL_SELL {ticker} {sell_shares:.4f}@${price} remain={remain_shares:.4f} net=${pnl_net:.2f}")
    return {
        "ticker": ticker, "action": "partial_sell", "shares": sell_shares, "price": price,
        "reason": reason, "pnl": pnl, "pnl_net": pnl_net, "pnl_pct": round(pnl_pct, 2), "timestamp": now,
        "remain_shares": remain_shares,
    }


# ══════════════════════════════════════════════════════════════════════════════
# 策略四：十级分层退出 + 移动止损更新
# ══════════════════════════════════════════════════════════════════════════════

async def update_positions_and_check_exits(db) -> list:
    from sqlalchemy import text
    from services.stock_data import fetch_stock_data

    result = await db.execute(
        text("""SELECT ticker, avg_cost, atr, atr_multiplier, stop_price,
                       trailing_stop, highest_price, opened_at, partial_sold
                FROM paper_positions""")
    )
    positions = result.fetchall()
    if not positions:
        return []

    mc = await get_market_context_cached(db)
    spy_1d = mc.get("spy_1d_change", 0) or 0
    vix = mc.get("vix") or 20

    cfg = MODE_CONFIG[_trading_mode]
    executed = []

    for row in positions:
        (ticker, avg_cost, atr, atr_mult, stop_price,
         trailing_stop, highest_price, opened_at, partial_sold) = row
        avg_cost = float(avg_cost)
        atr = float(atr) if atr else avg_cost * 0.02
        atr_mult = float(atr_mult) if atr_mult else 2.0
        stop_price = float(stop_price) if stop_price else avg_cost * 0.95
        trailing_stop = float(trailing_stop) if trailing_stop else stop_price
        highest_price = float(highest_price) if highest_price else avg_cost
        days_held = int((time.time() - int(opened_at)) / 86400) if opened_at else 0

        try:
            data = await fetch_stock_data(ticker, period="1mo", interval="1d")
            if "error" in data:
                continue
            price = float(data.get("price", 0))
            if price <= 0:
                continue

            # Update price + trailing stop
            if price > highest_price:
                highest_price = price
                new_trail = price - atr * atr_mult
                trailing_stop = max(trailing_stop, new_trail)

            await db.execute(
                text("""UPDATE paper_positions SET
                        current_price = :cp, highest_price = :hp, trailing_stop = :ts
                        WHERE ticker = :t"""),
                {"cp": price, "hp": highest_price, "ts": trailing_stop, "t": ticker}
            )

            tech = data.get("technicals", {})
            rsi = tech.get("rsi")
            macd = tech.get("macd")
            macd_sig = tech.get("macd_signal")
            macd_hist = tech.get("macd_histogram")
            pnl_pct = (price - avg_cost) / avg_cost

            # ── P1: ATR Stop Loss ───────────────────────────────────────────
            if price <= stop_price:
                trade = await _execute_sell(ticker, None, price, "ATR止损", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P2: Trailing Stop (only when in profit > 2%) ─────────────────
            if price <= trailing_stop and pnl_pct > 0.02:
                trade = await _execute_sell(ticker, None, price, f"移动止损锁利润 {pnl_pct*100:+.1f}%", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P3: Black Swan — SPY crash > 4% ──────────────────────────────
            if spy_1d <= SPY_CRASH_PCT * 100 and pnl_pct > -0.10:
                pos_r = await db.execute(text("SELECT shares FROM paper_positions WHERE ticker=:t"), {"t": ticker})
                pos_row = pos_r.fetchone()
                if pos_row:
                    trade = await _execute_partial_sell(ticker, 0.5, price, f"大盘暴跌保护 SPY{spy_1d:.1f}%", db)
                    if trade:
                        executed.append(trade)
                continue

            # ── P4: VIX Panic — full liquidation ─────────────────────────────
            if vix and vix > VIX_PANIC:
                trade = await _execute_sell(ticker, None, price, f"VIX恐慌清仓 VIX={vix:.1f}", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P5: Trend profit — sell 70%, keep 30% (mode-aware threshold) ──
            if (pnl_pct >= cfg["tp_partial_pct"]
                    and rsi is not None and rsi > TP_TREND_RSI_MIN
                    and macd is not None and macd_sig is not None and macd < macd_sig
                    and not partial_sold):
                trade = await _execute_partial_sell(ticker, 0.70, price,
                    f"趋势止盈保留30% 盈利{pnl_pct*100:.1f}%", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P6: Overbought reversal ───────────────────────────────────────
            if (rsi is not None and rsi > TP_OVERBOUGHT_RSI
                    and macd is not None and macd_sig is not None and macd < macd_sig):
                trade = await _execute_sell(ticker, None, price,
                    f"技术反转 RSI={rsi:.1f}+MACD死叉", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P7: Strong profit take (mode-aware threshold) ─────────────────
            if pnl_pct >= cfg["tp_strong_pct"]:
                trade = await _execute_sell(ticker, None, price, f"强势止盈{pnl_pct*100:.1f}%", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P8: Time stop with loss ───────────────────────────────────────
            if days_held >= SL_TIME_LOSS_DAYS and pnl_pct < SL_TIME_LOSS_PCT:
                trade = await _execute_sell(ticker, None, price,
                    f"超时亏损清仓 持{days_held}天 {pnl_pct*100:.1f}%", db)
                if trade:
                    executed.append(trade)
                continue

            # ── P9: Max holding period ────────────────────────────────────────
            if days_held >= SL_MAX_DAYS:
                trade = await _execute_sell(ticker, None, price,
                    f"超时强制清仓 持{days_held}天", db)
                if trade:
                    executed.append(trade)
                continue

        except Exception as e:
            logger.warning(f"Position check error {ticker}: {e}")

    # Check pending staged buys (分批建仓第二批)
    expired_staged = []
    for tk, order in _pending_staged.items():
        if time.time() > order["expires_at"]:
            expired_staged.append(tk)
            logger.info(f"[分批建仓] {tk} 第二批已过期，取消")
            continue
        try:
            staged_data = await fetch_stock_data(tk, period="5d", interval="1d")
            if "error" in staged_data:
                continue
            current_price = float(staged_data.get("price", 0))
            if current_price and current_price >= order["trigger_price"]:
                # Execute second batch buy
                acct = await _get_account_row(db)
                buy_amount = min(order["amount"], acct["cash"] * 0.98)
                if buy_amount >= MIN_POSITION_USD and current_price > 0:
                    buy_shares = round(buy_amount / current_price, 6)
                    actual_cost = round(buy_shares * current_price, 4)
                    new_cash = round(acct["cash"] - actual_cost, 4)
                    # Update cash
                    await db.execute(
                        text("UPDATE paper_account SET cash = :c WHERE id = :id"),
                        {"c": new_cash, "id": acct["id"]}
                    )
                    # Update existing position (add shares, recalc avg cost)
                    pos_r = await db.execute(
                        text("SELECT id, shares, avg_cost FROM paper_positions WHERE ticker = :t"),
                        {"t": tk}
                    )
                    pos_row = pos_r.fetchone()
                    if pos_row:
                        old_shares = float(pos_row[1])
                        old_avg = float(pos_row[2])
                        new_shares = round(old_shares + buy_shares, 6)
                        new_avg = round((old_avg * old_shares + current_price * buy_shares) / new_shares, 4)
                        await db.execute(
                            text("UPDATE paper_positions SET shares = :sh, avg_cost = :ac, current_price = :cp WHERE id = :id"),
                            {"sh": new_shares, "ac": new_avg, "cp": current_price, "id": pos_row[0]}
                        )
                    # Record trade
                    now_ts = int(time.time())
                    await db.execute(
                        text("""INSERT INTO paper_trades (ticker, action, shares, price, reason, timestamp, pnl_realized, entry_score)
                                VALUES (:t, 'buy', :sh, :p, :r, :now, NULL, NULL)"""),
                        {"t": tk, "sh": buy_shares, "p": current_price,
                         "r": f"分批建仓第二批 @${current_price:.2f}", "now": now_ts}
                    )
                    logger.info(f"[分批建仓] {tk} 第二批触发 @ ${current_price:.2f}, {buy_shares:.4f}股, ${actual_cost:.2f}")
                expired_staged.append(tk)
        except Exception as e:
            logger.warning(f"[分批建仓] {tk} 检查失败: {e}")
    for tk in expired_staged:
        _pending_staged.pop(tk, None)

    await db.commit()
    return executed


async def process_ai_signal(
    ticker: str,
    price: float,
    signal: str,
    confidence: float,
    stock_data: dict,
    db,
) -> Optional[dict]:
    """Entry point called after each AI analysis."""
    if _paused or price <= 0:
        return None

    from datetime import date
    from sqlalchemy import text

    # P10: signal deterioration — sell existing positions
    if signal == "danger_zone":
        existing = await db.execute(
            text("SELECT id FROM paper_positions WHERE ticker = :t"), {"t": ticker}
        )
        if existing.fetchone():
            if _advisor_mode == "advisor":
                add_recommendation({
                    "ticker": ticker,
                    "action": "sell",
                    "price": price,
                    "confidence": confidence,
                    "reason": "AI信号恶化:危险区域，建议卖出止损",
                    "signal": signal,
                    "score": 0,
                    "date": date.today().isoformat(),
                    "timestamp": int(time.time()),
                })
                logger.info(f"[Advisor] 推荐卖出 {ticker} — 危险区域信号")
                return None
            return await _execute_sell(ticker, None, price, "AI信号恶化:危险区域", db)
        return None

    if signal in ("bottom_fishing", "steady_uptrend", "near_entry"):
        # In advisor mode: record recommendation instead of executing
        if _advisor_mode == "advisor":
            # Calculate entry score for the recommendation
            mc = await get_market_context_cached(db)
            market_state = mc.get("state", "NEUTRAL")
            score_result = calculate_entry_score(stock_data, confidence, signal, market_state)
            entry_score = score_result["total"]
            cfg = MODE_CONFIG[_trading_mode]

            # Build reason string
            signal_labels = {
                "bottom_fishing": "抄底机会",
                "steady_uptrend": "稳定上涨",
                "near_entry": "近期入场",
            }
            reason_parts = [f"信号:{signal_labels.get(signal, signal)}"]
            if score_result.get("above_sma200"):
                reason_parts.append("趋势向上")
            if score_result.get("golden_cross"):
                reason_parts.append("金叉")
            if score_result.get("volume_quality") == "high":
                reason_parts.append("放量")
            reason = " · ".join(reason_parts)

            if entry_score < cfg["entry_score_min"]:
                reason += f" (评分{entry_score}<{cfg['entry_score_min']}，不建议)"
                # Still record as hold recommendation
                add_recommendation({
                    "ticker": ticker,
                    "action": "hold",
                    "price": price,
                    "confidence": confidence,
                    "reason": reason,
                    "signal": signal,
                    "score": entry_score,
                    "date": date.today().isoformat(),
                    "timestamp": int(time.time()),
                })
            else:
                add_recommendation({
                    "ticker": ticker,
                    "action": "buy",
                    "price": price,
                    "confidence": confidence,
                    "reason": reason,
                    "signal": signal,
                    "score": entry_score,
                    "date": date.today().isoformat(),
                    "timestamp": int(time.time()),
                })
                logger.info(f"[Advisor] 推荐买入 {ticker} — 评分{entry_score}, 置信度{confidence}%")
            return None

        return await try_buy(ticker, price, signal, confidence, stock_data, db)

    return None


# ══════════════════════════════════════════════════════════════════════════════
# 资产快照 + 本金调整
# ══════════════════════════════════════════════════════════════════════════════

async def take_snapshot(db, is_capital_event: bool = False, event_note: str = None) -> None:
    from sqlalchemy import text
    try:
        total = await _recalc_total(db)
        await db.execute(
            text("""INSERT INTO paper_equity_snapshots (timestamp, total_value, is_capital_event, event_note)
                    VALUES (:ts, :tv, :ice, :note)"""),
            {"ts": int(time.time()), "tv": total,
             "ice": 1 if is_capital_event else 0, "note": event_note}
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Snapshot error: {e}")


async def adjust_capital(db, amount: float, mode: str, reason: str = "") -> dict:
    """
    mode='set': set total available cash to `amount`
    mode='add': add `amount` to cash
    mode='subtract': remove `amount` from cash (may need partial liquidation)
    """
    from sqlalchemy import text

    acct = await _get_account_row(db)
    old_cash = acct["cash"]
    old_total = await _recalc_total(db)

    if mode == "set":
        delta = amount - old_total
        new_cash = old_cash + delta
    elif mode == "add":
        delta = amount
        new_cash = old_cash + delta
    elif mode == "subtract":
        delta = -abs(amount)
        new_cash = old_cash + delta
    else:
        return {"success": False, "error": f"Unknown mode: {mode}"}

    # If new_cash < 0: liquidate positions proportionally
    if new_cash < 0:
        need = abs(new_cash)
        pos_r = await db.execute(
            text("SELECT ticker, shares, current_price FROM paper_positions ORDER BY shares*current_price DESC")
        )
        positions = pos_r.fetchall()
        liquidated = 0.0
        for pticker, pshares, pcurrent in positions:
            if liquidated >= need:
                break
            pval = float(pshares) * float(pcurrent)
            to_sell = min(pval, need - liquidated)
            sell_shares = round(to_sell / float(pcurrent), 6)
            trade = await _execute_partial_sell(
                pticker, sell_shares / float(pshares),
                float(pcurrent), f"本金调整强制减仓", db
            )
            if trade:
                liquidated += to_sell
        # Recalc after liquidations
        acct2 = await _get_account_row(db)
        new_cash = max(0, acct2["cash"] + delta)

    new_cash = max(0, round(new_cash, 4))
    await db.execute(
        text("UPDATE paper_account SET cash = :c WHERE id = :id"),
        {"c": new_cash, "id": acct["id"]}
    )

    new_total = await _recalc_total(db)

    # Record adjustment
    ts = int(time.time())
    await db.execute(
        text("""INSERT INTO capital_adjustments (old_total, new_amount, delta, mode, reason, timestamp)
                VALUES (:ot, :na, :d, :m, :r, :ts)"""),
        {"ot": old_total, "na": new_total, "d": delta, "m": mode, "r": reason, "ts": ts}
    )
    await db.commit()

    note = f"{'注入' if delta > 0 else '提取'} ${abs(delta):.2f}" + (f" ({reason})" if reason else "")
    await take_snapshot(db, is_capital_event=True, event_note=note)

    return {
        "success": True,
        "old_total": round(old_total, 2),
        "new_total": round(new_total, 2),
        "delta": round(delta, 2),
        "cash": new_cash,
        "note": note,
    }


async def get_capital_history(db) -> list:
    from sqlalchemy import text
    result = await db.execute(
        text("SELECT id, old_total, new_amount, delta, mode, reason, timestamp "
             "FROM capital_adjustments ORDER BY timestamp DESC")
    )
    return [
        {
            "id": row[0], "old_total": round(float(row[1]), 2),
            "new_amount": round(float(row[2]), 2), "delta": round(float(row[3]), 2),
            "mode": row[4], "reason": row[5], "timestamp": row[6],
        }
        for row in result.fetchall()
    ]


async def reset_account(db) -> dict:
    from sqlalchemy import text
    for tbl in ["paper_positions", "paper_trades", "paper_equity_snapshots",
                "paper_account", "capital_adjustments"]:
        await db.execute(text(f"DELETE FROM {tbl}"))
    await db.commit()

    now = int(time.time())
    await db.execute(
        text("INSERT INTO paper_account (cash, total_value, created_at) VALUES (:c, :tv, :now)"),
        {"c": INITIAL_CASH, "tv": INITIAL_CASH, "now": now}
    )
    await db.execute(
        text("""INSERT INTO paper_equity_snapshots (timestamp, total_value, is_capital_event, event_note)
                VALUES (:ts, :tv, 1, '初始资金 $200')"""),
        {"ts": now, "tv": INITIAL_CASH}
    )
    await db.commit()
    return {"success": True, "message": f"账户已重置，虚拟资金 ${INITIAL_CASH}"}
