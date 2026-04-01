from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc
from database import get_db, TradeRecord
from services import robinhood_service as rh
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/trading", tags=["trading"])


class LoginRequest(BaseModel):
    username: str
    password: str
    mfa_code: Optional[str] = None


class OrderRequest(BaseModel):
    ticker: str
    action: str  # BUY / SELL
    quantity: float
    order_type: str = "market"  # market / limit
    limit_price: Optional[float] = None
    is_auto: bool = False
    confidence: Optional[float] = None
    ai_signal: Optional[str] = None
    notes: Optional[str] = None


@router.post("/login")
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await rh.login(body.username, body.password, body.mfa_code)
    return result


@router.get("/account")
async def get_account():
    info = await rh.get_account_info()
    return info


@router.post("/order")
async def place_order(body: OrderRequest, db: AsyncSession = Depends(get_db)):
    # Place the order
    result = await rh.place_order(
        ticker=body.ticker.upper(),
        quantity=body.quantity,
        action=body.action.upper(),
        order_type=body.order_type,
        limit_price=body.limit_price,
    )

    # Record in DB regardless of success/fail
    record = TradeRecord(
        ticker=body.ticker.upper(),
        action=body.action.upper(),
        quantity=body.quantity,
        price=body.limit_price or 0,
        order_type=body.order_type,
        status="filled" if result.get("success") else "failed",
        order_id=result.get("order_id"),
        is_auto=body.is_auto,
        confidence=body.confidence,
        ai_signal=body.ai_signal,
        notes=body.notes or result.get("error"),
        filled_at=datetime.utcnow() if result.get("success") else None,
    )
    db.add(record)
    await db.commit()

    if not result.get("success"):
        raise HTTPException(400, result.get("error", "Order failed"))

    return result


@router.get("/history")
async def get_trade_history(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db)
):
    result = await db.execute(
        select(TradeRecord)
        .order_by(desc(TradeRecord.created_at))
        .offset(offset)
        .limit(limit)
    )
    records = result.scalars().all()
    return {
        "records": [
            {
                "id": r.id,
                "ticker": r.ticker,
                "action": r.action,
                "quantity": r.quantity,
                "price": r.price,
                "order_type": r.order_type,
                "status": r.status,
                "order_id": r.order_id,
                "is_auto": r.is_auto,
                "confidence": r.confidence,
                "ai_signal": r.ai_signal,
                "notes": r.notes,
                "created_at": r.created_at.isoformat() if r.created_at else None,
            }
            for r in records
        ]
    }


@router.delete("/order/{order_id}")
async def cancel_order(order_id: str):
    result = await rh.cancel_order(order_id)
    return result
