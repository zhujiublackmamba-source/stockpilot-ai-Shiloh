from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from services import paper_trading as pt
from pydantic import BaseModel
from typing import Optional

router = APIRouter(prefix="/api/paper", tags=["paper-trading"])


class CapitalAdjustRequest(BaseModel):
    amount: float
    mode: str          # set | add | subtract
    reason: Optional[str] = None


class ModeRequest(BaseModel):
    mode: str          # conservative | aggressive


@router.get("/account")
async def get_account(db: AsyncSession = Depends(get_db)):
    return await pt.get_account(db)


@router.get("/positions")
async def get_positions(db: AsyncSession = Depends(get_db)):
    return {"positions": await pt.get_positions(db)}


@router.get("/trades")
async def get_trades(limit: int = 50, db: AsyncSession = Depends(get_db)):
    return {"trades": await pt.get_trades(db, limit=limit)}


@router.get("/equity")
async def get_equity_curve(db: AsyncSession = Depends(get_db)):
    snapshots = await pt.get_equity_snapshots(db)
    return {"snapshots": snapshots}


@router.post("/reset")
async def reset_account(db: AsyncSession = Depends(get_db)):
    return await pt.reset_account(db)


@router.post("/pause")
async def toggle_pause():
    new_state = not pt.is_paused()
    pt.set_paused(new_state)
    return {"paused": new_state}


@router.post("/capital")
async def adjust_capital(body: CapitalAdjustRequest, db: AsyncSession = Depends(get_db)):
    return await pt.adjust_capital(db, body.amount, body.mode, body.reason or "")


@router.get("/capital/history")
async def get_capital_history(db: AsyncSession = Depends(get_db)):
    return {"history": await pt.get_capital_history(db)}


@router.get("/mode")
async def get_mode():
    return {"mode": pt.get_mode()}


@router.post("/mode")
async def set_mode(body: ModeRequest, db: AsyncSession = Depends(get_db)):
    if body.mode not in ("conservative", "aggressive"):
        from fastapi import HTTPException
        raise HTTPException(400, "mode must be 'conservative' or 'aggressive'")
    pt.set_mode(body.mode)
    await pt.save_mode_to_db(body.mode, db)
    return {"mode": body.mode}


@router.get("/performance")
async def get_performance_summary():
    from database import AsyncSessionLocal
    async with AsyncSessionLocal() as db:
        from sqlalchemy import text
        # All sell trades
        sells_r = await db.execute(text(
            "SELECT ticker, pnl_realized, timestamp FROM paper_trades WHERE action IN ('sell','partial_sell') ORDER BY timestamp"
        ))
        sells = [{"ticker": r[0], "pnl": float(r[1] or 0), "ts": int(r[2] or 0)} for r in sells_r.fetchall()]

        if not sells:
            return {"total_trades": 0, "message": "暂无交易记录"}

        from datetime import datetime
        wins = [s for s in sells if s["pnl"] > 0]
        losses = [s for s in sells if s["pnl"] < 0]

        # By ticker
        by_ticker: dict = {}
        for s in sells:
            tk = s["ticker"]
            if tk not in by_ticker:
                by_ticker[tk] = {"trades": 0, "wins": 0, "total_pnl": 0}
            by_ticker[tk]["trades"] += 1
            by_ticker[tk]["total_pnl"] += s["pnl"]
            if s["pnl"] > 0:
                by_ticker[tk]["wins"] += 1

        for v in by_ticker.values():
            v["win_rate"] = round(v["wins"] / v["trades"] * 100, 1) if v["trades"] else 0
            v["total_pnl"] = round(v["total_pnl"], 2)

        sorted_tickers = sorted(by_ticker.items(), key=lambda x: x[1]["total_pnl"], reverse=True)

        # Monthly PnL
        monthly: dict = {}
        for s in sells:
            if s["ts"]:
                m = datetime.fromtimestamp(s["ts"]).strftime("%Y-%m")
                monthly[m] = round(monthly.get(m, 0) + s["pnl"], 2)

        return {
            "total_trades": len(sells),
            "total_pnl": round(sum(s["pnl"] for s in sells), 2),
            "win_rate": round(len(wins) / len(sells) * 100, 1),
            "avg_win": round(sum(s["pnl"] for s in wins) / len(wins), 2) if wins else 0,
            "avg_loss": round(sum(s["pnl"] for s in losses) / len(losses), 2) if losses else 0,
            "monthly_pnl": [{"month": k, "pnl": v} for k, v in sorted(monthly.items())],
            "best_tickers": [{"ticker": k, **v} for k, v in sorted_tickers[:5]],
            "worst_tickers": [{"ticker": k, **v} for k, v in sorted_tickers[-5:]],
        }


@router.get("/circuit-breaker")
async def get_circuit_breaker():
    """Get circuit breaker status. Active = no new buys, protecting capital."""
    status = pt.get_circuit_breaker_status()
    return {
        **status,
        "message": "Circuit Breaker Active - Protecting Capital" if status["active"] else "Normal trading",
    }
