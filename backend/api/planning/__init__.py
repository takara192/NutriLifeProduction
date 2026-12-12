from fastapi import APIRouter

from . import admin, meal_drafts, recipes, shopping, weekly

router = APIRouter()
for routes in (recipes.router, weekly.router, shopping.router, meal_drafts.router, admin.router):
    router.include_router(routes)
