from fastapi import APIRouter

from . import admin, admin_legacy, execution, library, planning, progress

router = APIRouter()
for routes in (library.router, planning.router, progress.router, execution.router, admin.router, admin_legacy.router):
    router.include_router(routes)
