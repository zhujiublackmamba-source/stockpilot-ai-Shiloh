from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from services import paper_trading as pt
from pydantic import BaseModel
from typing import Optional

router = APIRouter(prefix="/api/advisor", tags=["advisor"])


class ExecuteRequest(BaseModel):
    ticker: str
    action: str      # buy | sell
    amount: float = 500.0


@router.get("/recommendations")
async def get_recommendations():
    """Return today's AI recommendations (buy/sell/hold), sorted by confidence."""
    recs = pt.get_recommendations()
    return {"recommendations": recs, "count": len(recs), "mode": pt.get_advisor_mode()}


@router.post("/execute")
async def execute_recommendation(body: ExecuteRequest, db: AsyncSession = Depends(get_db)):
    """User confirms an advisor recommendation — execute the trade."""
    result = await pt.advisor_execute(body.ticker.upper(), body.action, body.amount, db)
    if "error" in result:
        from fastapi import HTTPException
        raise HTTPException(400, result["error"])
    return result


@router.get("/mode")
async def get_advisor_mode():
    """Get current advisor/auto mode."""
    return {"mode": pt.get_advisor_mode()}


@router.post("/mode")
async def set_advisor_mode(body: dict):
    """Switch between advisor and auto mode."""
    mode = body.get("mode", "")
    if mode not in ("advisor", "auto"):
        from fastapi import HTTPException
        raise HTTPException(400, "mode must be 'advisor' or 'auto'")
    pt.set_advisor_mode(mode)
    return {"mode": mode}
