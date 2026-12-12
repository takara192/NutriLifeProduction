from fastapi import APIRouter

from .admin import router as admin_router
from .analysis import router as analysis_router
from .catalog import router as catalog_router
from .diary import router as diary_router

router = APIRouter()
router.include_router(analysis_router)
router.include_router(catalog_router)
router.include_router(diary_router)
router.include_router(admin_router)


@router.get("/api/health", tags=["nutrition"])
async def nutrition_health():
    return {"status": "ok"}
