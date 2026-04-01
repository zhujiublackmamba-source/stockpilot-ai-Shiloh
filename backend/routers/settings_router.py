from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from database import get_db, AppSettings
from pydantic import BaseModel
from typing import Any, Optional
from datetime import datetime
import logging

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/settings", tags=["settings"])


class SettingUpdate(BaseModel):
    key: str
    value: Any


class ApiKeysUpdate(BaseModel):
    anthropic_api_key: Optional[str] = None
    alpha_vantage_api_key: Optional[str] = None
    news_api_key: Optional[str] = None
    youtube_api_key: Optional[str] = None
    google_api_key: Optional[str] = None
    google_cx: Optional[str] = None
    reddit_client_id: Optional[str] = None
    reddit_client_secret: Optional[str] = None
    groq_api_key: Optional[str] = None
    finnhub_api_key: Optional[str] = None
    gemini_api_key: Optional[str] = None


class TradingParamsUpdate(BaseModel):
    confidence_threshold: Optional[float] = None
    max_position_size: Optional[float] = None
    stop_loss_pct: Optional[float] = None
    risk_level: Optional[str] = None
    auto_trade_enabled: Optional[bool] = None


async def _get_setting(db: AsyncSession, key: str) -> Optional[str]:
    result = await db.execute(select(AppSettings).where(AppSettings.key == key))
    item = result.scalar_one_or_none()
    return item.value if item else None


async def _set_setting(db: AsyncSession, key: str, value: str) -> None:
    result = await db.execute(select(AppSettings).where(AppSettings.key == key))
    item = result.scalar_one_or_none()
    if item:
        item.value = value
        item.updated_at = datetime.utcnow()
    else:
        db.add(AppSettings(key=key, value=value))
    await db.commit()


@router.get("/trading-params")
async def get_trading_params(db: AsyncSession = Depends(get_db)):
    keys = ["confidence_threshold", "max_position_size", "stop_loss_pct", "risk_level", "auto_trade_enabled"]
    defaults = {
        "confidence_threshold": "75",
        "max_position_size": "1000",
        "stop_loss_pct": "5",
        "risk_level": "balanced",
        "auto_trade_enabled": "false",
    }
    result = {}
    for k in keys:
        val = await _get_setting(db, k)
        result[k] = val if val is not None else defaults[k]
    return result


@router.post("/trading-params")
async def update_trading_params(body: TradingParamsUpdate, db: AsyncSession = Depends(get_db)):
    updates = body.model_dump(exclude_none=True)
    for k, v in updates.items():
        await _set_setting(db, k, str(v))
    return {"success": True, "updated": list(updates.keys())}


@router.get("/api-keys")
async def get_api_keys_status(db: AsyncSession = Depends(get_db)):
    """Return which API keys are configured (masked)."""
    from config import settings as app_settings
    return {
        "anthropic": bool(app_settings.anthropic_api_key),
        "alpha_vantage": bool(app_settings.alpha_vantage_api_key),
        "news_api": bool(app_settings.news_api_key),
        "youtube": bool(app_settings.youtube_api_key),
        "google": bool(app_settings.google_api_key),
        "reddit": bool(app_settings.reddit_client_id),
    }


class AutoWatchlistUpdate(BaseModel):
    enabled: bool


@router.get("/auto-watchlist")
async def get_auto_watchlist(db: AsyncSession = Depends(get_db)):
    val = await _get_setting(db, "auto_update_watchlist")
    return {"enabled": val != "false"}  # default True


@router.post("/auto-watchlist")
async def set_auto_watchlist(body: AutoWatchlistUpdate, db: AsyncSession = Depends(get_db)):
    await _set_setting(db, "auto_update_watchlist", "true" if body.enabled else "false")
    # Also update in-memory config flag
    import config as cfg
    cfg.AUTO_UPDATE_WATCHLIST = body.enabled
    return {"success": True, "enabled": body.enabled}


@router.post("/api-keys")
async def update_api_keys(body: ApiKeysUpdate):
    """Update API keys in .env file."""
    import os
    env_path = os.path.join(os.path.dirname(__file__), "../.env")
    updates = body.model_dump(exclude_none=True)

    # Read existing .env
    env_lines = []
    if os.path.exists(env_path):
        with open(env_path, "r") as f:
            env_lines = f.readlines()

    env_dict = {}
    for line in env_lines:
        if "=" in line and not line.startswith("#"):
            k, _, v = line.strip().partition("=")
            env_dict[k.strip()] = v.strip()

    for k, v in updates.items():
        env_dict[k.upper()] = v

    with open(env_path, "w") as f:
        for k, v in env_dict.items():
            f.write(f"{k}={v}\n")

    return {"success": True, "message": "API keys saved. Restart server to apply."}
