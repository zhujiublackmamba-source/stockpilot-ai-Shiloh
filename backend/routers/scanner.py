from fastapi import APIRouter, BackgroundTasks
from services.market_scanner import get_scan_state, get_top50, run_scan
from database import AsyncSessionLocal

router = APIRouter(prefix="/api/scanner", tags=["scanner"])


@router.get("/status")
async def scanner_status():
    state = get_scan_state()
    top50 = get_top50()
    return {
        **state,
        "top50_preview": [
            {
                "rank": i + 1,
                "ticker": s["ticker"],
                "score": s["score"],
                "reasons": s.get("reasons", []),
                "price": s.get("price"),
                "change_pct": s.get("change_pct"),
                "company_name": s.get("company_name", s["ticker"]),
            }
            for i, s in enumerate(top50[:50])
        ],
    }


@router.post("/trigger")
async def trigger_scan(background_tasks: BackgroundTasks):
    """Manually trigger a scan (runs in background)."""
    async def _run():
        async with AsyncSessionLocal() as db:
            await run_scan(db)

    background_tasks.add_task(_run)
    return {"success": True, "message": "扫描已启动，后台运行中..."}
