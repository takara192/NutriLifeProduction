package com.winnix.base.data.remote.weeklyplan

import kotlinx.serialization.Serializable
import retrofit2.http.GET
import retrofit2.http.Query
import retrofit2.http.Body
import retrofit2.http.PATCH
import retrofit2.http.Path
import retrofit2.http.POST

interface WeeklyPlanApi {
    @GET("api/v1/weekly-plans")
    suspend fun readWeek(@Query("week") localDate: String?): WeeklyPlanDto

    @GET("api/v1/weekly-plans/{id}/shopping-list")
    suspend fun readShoppingList(@Path("id") planId: String): ShoppingListDto

    @POST("api/v1/weekly-plans/{id}/shopping-list/refresh")
    suspend fun refreshShoppingList(@Path("id") planId: String, @Body body: ShoppingRefreshDto): ShoppingListDto

    @PATCH("api/v1/shopping-items/{id}")
    suspend fun updateShoppingItem(@Path("id") itemId: String, @Body body: ShoppingItemUpdateDto): ShoppingItemUpdateResultDto
}

@Serializable
data class WeeklyPlanDto(
    val weekStart: String,
    val plan: PlanDto? = null,
    val items: List<PlannedDishDto>,
    val days: List<PlanDayDto>,
)

@Serializable
data class PlanDto(val id: String = "", val revision: Int)

@Serializable
data class ShoppingListDto(
    val id: String? = null, val planId: String, val sourceRevision: Int? = null,
    val planRevision: Int, val revision: Int, val state: String, val items: List<ShoppingItemDto> = emptyList(),
)

@Serializable
data class ShoppingItemDto(
    val id: String, val name: String, val unit: String, val computedQty: String,
    val overrideQty: String? = null, val previousComputedQty: String? = null,
    val status: String, val contributions: List<ShoppingContributionDto> = emptyList(),
    val archivedSnapshot: ArchivedShoppingSnapshotDto? = null,
)

@Serializable
data class ArchivedShoppingSnapshotDto(
    val status: String, val computedQty: String, val overrideQty: String? = null,
    val purchaseQty: String, val contributions: List<ShoppingContributionDto> = emptyList(),
)

@Serializable
data class ShoppingContributionDto(val recipeTitle: String, val quantity: String, val unit: String)

@Serializable
data class ShoppingRefreshDto(val expectedPlanRevision: Int)

@Serializable
data class ShoppingItemUpdateDto(val expectedListRevision: Int, val status: String)

@Serializable
data class ShoppingItemUpdateResultDto(val id: String, val listRevision: Int)

@Serializable
data class PlannedDishDto(
    val date: String,
    val mealType: String,
    val title: String,
    val portions: String,
    val nutrients: PlanNutrientsDto,
    val logged: Boolean,
)

@Serializable
data class PlanDayDto(
    val date: String,
    val targetKcal: String? = null,
    val actualKcal: String? = null,
    val planned: PlanNutrientsDto,
)

@Serializable
data class PlanNutrientsDto(
    val energyKcal: String? = null,
    val proteinG: String? = null,
    val carbG: String? = null,
    val fatG: String? = null,
)
