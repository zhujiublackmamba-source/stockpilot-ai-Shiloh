"""StockPilot 回测引擎 — 模拟历史策略表现"""
import logging
import numpy as np
import yfinance as yf
from datetime import datetime, timedelta
from typing import List, Optional

logger = logging.getLogger(__name__)


class BacktestEngine:
    def __init__(
        self,
        initial_capital: float = 10000.0,
        entry_threshold: int = 65,
        max_positions: int = 8,
        take_profit_pct: float = 0.12,
        stop_loss_pct: float = 0.05,
        position_size_pct: float = 0.12,
        use_sma200_filter: bool = True,
        use_circuit_breaker: bool = True,
        circuit_breaker_pct: float = 0.02,
        mode: str = "conservative",
    ):
        self.initial_capital = initial_capital
        self.entry_threshold = entry_threshold
        self.max_positions = max_positions
        self.take_profit_pct = take_profit_pct
        self.stop_loss_pct = stop_loss_pct
        self.position_size_pct = position_size_pct
        self.use_sma200_filter = use_sma200_filter
        self.use_circuit_breaker = use_circuit_breaker
        self.circuit_breaker_pct = circuit_breaker_pct
        self.mode = mode
        if mode == "aggressive":
            self.entry_threshold = 50
            self.take_profit_pct = 0.05
            self.stop_loss_pct = 0.03
            self.max_positions = 12

    async def run(self, tickers: List[str], days: int = 365, end_date: Optional[str] = None) -> dict:
        """Run backtest simulation."""
        import asyncio
        loop = asyncio.get_event_loop()
        return await loop.run_in_executor(None, self._run_sync, tickers, days, end_date)

    def _run_sync(self, tickers: List[str], days: int, end_date: Optional[str]) -> dict:
        if end_date:
            end = datetime.strptime(end_date, "%Y-%m-%d")
        else:
            end = datetime.now()
        start = end - timedelta(days=days + 250)

        # Download data
        all_data = {}
        for ticker in tickers:
            try:
                hist = yf.Ticker(ticker).history(start=start.strftime("%Y-%m-%d"), end=end.strftime("%Y-%m-%d"))
                if not hist.empty and len(hist) >= 50:
                    all_data[ticker] = hist
            except Exception:
                pass

        if not all_data:
            return {"error": "没有足够的数据运行回测"}

        backtest_start = end - timedelta(days=days)
        cash = self.initial_capital
        positions = {}  # type: dict
        trades = []  # type: list
        daily_values = []  # type: list
        daily_losses = {}  # type: dict

        sample = list(all_data.values())[0]
        # Make backtest_start tz-aware if the index is tz-aware
        if hasattr(sample.index, 'tz') and sample.index.tz is not None:
            import pytz
            backtest_start = backtest_start.replace(tzinfo=pytz.UTC).astimezone(sample.index.tz)
        trading_days = [d for d in sample.index if d >= backtest_start]

        for day in trading_days:
            day_str = day.strftime("%Y-%m-%d")
            daily_loss = daily_losses.get(day_str, 0)
            breaker_active = self.use_circuit_breaker and abs(daily_loss) >= self.initial_capital * self.circuit_breaker_pct

            # Check exits
            to_sell = []
            for tk, pos in positions.items():
                if tk not in all_data or day not in all_data[tk].index:
                    continue
                price = float(all_data[tk].loc[day, 'Close'])
                pnl_pct = (price - pos["entry"]) / pos["entry"]
                reason = None
                if pnl_pct >= self.take_profit_pct:
                    reason = "止盈"
                elif pnl_pct <= -self.stop_loss_pct:
                    reason = "止损"
                if reason:
                    pnl_dollar = (price - pos["entry"]) * pos["shares"]
                    cash += price * pos["shares"]
                    trades.append({"date": day_str, "ticker": tk, "action": "sell", "price": round(price, 2),
                                   "shares": round(pos["shares"], 4), "pnl_pct": round(pnl_pct * 100, 2),
                                   "pnl_dollar": round(pnl_dollar, 2), "reason": reason})
                    if pnl_dollar < 0:
                        daily_losses[day_str] = daily_losses.get(day_str, 0) + pnl_dollar
                    to_sell.append(tk)
            for tk in to_sell:
                del positions[tk]

            # Check entries
            if not breaker_active and len(positions) < self.max_positions:
                for tk, hist in all_data.items():
                    if tk in positions or len(positions) >= self.max_positions:
                        continue
                    if day not in hist.index:
                        continue
                    idx = hist.index.get_loc(day)
                    if idx < 200:
                        continue
                    closes = hist['Close'].values[:idx + 1]
                    volumes = hist['Volume'].values[:idx + 1]
                    price = float(closes[-1])

                    sma200 = float(closes[-200:].mean())
                    sma50 = float(closes[-50:].mean())
                    vol_ratio = float(volumes[-1]) / float(volumes[-10:].mean()) if len(volumes) >= 10 else 1

                    score = 50
                    if self.use_sma200_filter and price <= sma200:
                        continue
                    if price > sma200:
                        score += 20
                    if sma50 > sma200:
                        score += 15
                    if vol_ratio >= 1.2:
                        score += 10
                    elif vol_ratio < 0.8:
                        score -= 10
                    if len(closes) >= 15:
                        deltas = np.diff(closes[-15:])
                        gains = deltas[deltas > 0]
                        loss = -deltas[deltas < 0]
                        avg_g = gains.mean() if len(gains) else 0
                        avg_l = loss.mean() if len(loss) else 0.001
                        rsi = 100 - 100 / (1 + avg_g / avg_l)
                        if rsi < 30:
                            score += 10
                        elif rsi > 70:
                            score -= 10

                    if score >= self.entry_threshold:
                        amt = min(cash * self.position_size_pct, cash * 0.95)
                        if amt < 50:
                            continue
                        shares = amt / price
                        cash -= amt
                        positions[tk] = {"shares": shares, "entry": price, "date": day_str}
                        trades.append({"date": day_str, "ticker": tk, "action": "buy", "price": round(price, 2),
                                       "shares": round(shares, 4), "score": score, "reason": "评分%d" % score})

            # Daily portfolio value
            pos_val = sum(float(all_data[tk].loc[day, 'Close']) * p["shares"]
                         for tk, p in positions.items() if tk in all_data and day in all_data[tk].index)
            total = cash + pos_val
            daily_values.append({"date": day_str, "total_value": round(total, 2), "cash": round(cash, 2),
                                 "positions_value": round(pos_val, 2), "num_positions": len(positions)})

        if not daily_values:
            return {"error": "没有足够的交易日数据"}

        final = daily_values[-1]["total_value"]
        ret_pct = (final - self.initial_capital) / self.initial_capital * 100
        n_days = len(daily_values)
        annual = ((final / self.initial_capital) ** (252 / max(n_days, 1)) - 1) * 100

        peak = self.initial_capital
        max_dd = 0
        for dv in daily_values:
            peak = max(peak, dv["total_value"])
            dd = (peak - dv["total_value"]) / peak
            max_dd = max(max_dd, dd)

        sells = [t for t in trades if t["action"] == "sell"]
        wins = [t for t in sells if t.get("pnl_dollar", 0) > 0]
        losses = [t for t in sells if t.get("pnl_dollar", 0) < 0]
        wr = len(wins) / len(sells) * 100 if sells else 0
        avg_w = sum(t["pnl_dollar"] for t in wins) / len(wins) if wins else 0
        avg_l = sum(t["pnl_dollar"] for t in losses) / len(losses) if losses else 0
        pf = abs(avg_w / avg_l) if avg_l else 0

        if len(daily_values) >= 2:
            rets = np.diff([d["total_value"] for d in daily_values]) / np.array([d["total_value"] for d in daily_values[:-1]])
            sharpe = float(rets.mean() / rets.std() * np.sqrt(252)) if rets.std() > 0 else 0
        else:
            sharpe = 0

        return {
            "summary": {
                "initial_capital": self.initial_capital,
                "final_value": round(final, 2),
                "total_return_pct": round(ret_pct, 2),
                "annual_return_pct": round(annual, 2),
                "max_drawdown_pct": round(max_dd * 100, 2),
                "sharpe_ratio": round(sharpe, 2),
                "win_rate_pct": round(wr, 1),
                "total_trades": len(sells),
                "winning_trades": len(wins),
                "losing_trades": len(losses),
                "avg_win": round(avg_w, 2),
                "avg_loss": round(avg_l, 2),
                "profit_factor": round(pf, 2),
                "backtest_days": n_days,
                "mode": self.mode,
                "sma200_filter": self.use_sma200_filter,
            },
            "daily_values": daily_values,
            "trades": trades,
            "parameters": {
                "entry_threshold": self.entry_threshold,
                "max_positions": self.max_positions,
                "take_profit_pct": self.take_profit_pct,
                "stop_loss_pct": self.stop_loss_pct,
                "position_size_pct": self.position_size_pct,
            },
        }
