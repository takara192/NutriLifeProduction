from fastapi import APIRouter

from .admin import router as admin_router
from .assistant import router as assistant_router
from .auth import current_user, require_admin, router as auth_router
from .common import owner_uuid
from .email import router as email_router
from .google import router as google_router
from .profile import router as profile_router
from .reminders import router as reminder_router
from .setup import router as setup_router

__all__ = ["current_user", "owner_uuid", "require_admin", "router"]

router = APIRouter()
router.include_router(auth_router)
router.include_router(email_router)
router.include_router(google_router)
router.include_router(profile_router)
router.include_router(assistant_router)
router.include_router(reminder_router)
router.include_router(setup_router)
router.include_router(admin_router)
