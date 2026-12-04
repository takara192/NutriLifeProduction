package com.winnix.base.ui.product

import android.widget.ArrayAdapter
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.Spinner
import com.winnix.base.ui.core.ProductActivity
import java.time.LocalDate
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

private val mealCodes = listOf("BREAKFAST", "LUNCH", "DINNER", "SNACK")
private val mealLabels = listOf("Bữa sáng", "Bữa trưa", "Bữa tối", "Bữa phụ")

internal fun ProductActivity.renderPlanning(state: ProductUiState) {
    pickDay(state.screen, weekly = true)
    action("Quản lý công thức") { show(ProductPage.RECIPES) }
    action("Xem thực đơn theo lịch") { openWeeklyNative() }
    val plan = state.data.optJSONObject("plan")
    val week = productWeek(state.screen.day)
    val matches = state.data.objects("items")
    if (plan == null) {
        action("Gợi ý thực đơn tuần") {
            model.send("/api/v1/weekly-plan-previews", "POST", fields("weekStart" to week), showResult = true)
        }
        state.result?.let { preview ->
            val items = preview.objects("items")
            if (items.isEmpty()) label("Chưa có gợi ý phù hợp. Kiểm tra mục tiêu và công thức đã công bố.")
            for (item in items) label("${item.field("date")} · ${item.field("title", "Món gợi ý")} · ${item.field("portions")} phần")
            if (items.isNotEmpty()) action("Lưu thực đơn gợi ý") {
                val normalized = items.map { item -> fields("date" to item.getString("date"), "mealType" to item.getString("mealType"),
                    "recipeVersionId" to item.getString("recipeVersionId"), "portions" to item.getString("portions")) }
                model.send("/api/v1/weekly-plans", "POST", fields("weekStart" to week, "items" to JSONArray(normalized),
                    "sourceToken" to preview.getString("sourceToken"), "requestId" to UUID.randomUUID().toString()))
            }
        }
    } else {
        action("Danh sách mua sắm") { model.show(state.screen.copy(page = ProductPage.SHOPPING, item = plan.getString("id"))) }
    }
    action("Chọn món cho ngày trong tuần") {
        val start = LocalDate.parse(week)
        val days = (0L..6L).map(start::plusDays)
        choose("Ngày trong tuần", days.map(LocalDate::toString)) { day ->
            choose("Bữa", mealLabels) { type -> model.show(ProductScreen(ProductPage.PLAN_RECIPES, days[day], mealCodes[type])) }
        }
    }
    for (item in matches) {
        val code = item.field("mealType")
        label("${item.field("date")} · ${mealLabels.getOrElse(mealCodes.indexOf(code)) { code }}")
        if (plan != null) action("${item.field("title", "Món trong thực đơn")} · ${item.field("portions")} phần") {
            val id = item.getString("id")
            val revision = plan.getInt("revision")
            choose("Món trong thực đơn", listOf("Ghi bữa này", "Đổi khẩu phần", "Bỏ khỏi thực đơn")) { option ->
                when (option) {
                    0 -> model.createPlanDraft(id, revision, state.screen.day)
                    1 -> form("Khẩu phần", "Lưu") { layout ->
                        val portions = input(layout, "Số phần", item.field("portions"))
                        ({ model.send("/api/v1/plan-items/$id", "PATCH", fields("expectedPlanRevision" to revision,
                            "recipeVersionId" to item.getString("recipeVersionId"), "portions" to portions.value())) })
                    }
                    else -> confirm("Bỏ món này khỏi thực đơn?") {
                        model.send("/api/v1/plan-items/$id?expectedPlanRevision=$revision", "DELETE")
                    }
                }
            }
        }
    }
}

internal fun ProductActivity.renderPlanRecipes(state: ProductUiState) {
    val plan = state.data.optJSONObject("plan")
    action("Về kế hoạch") { model.show(state.screen.copy(page = ProductPage.PLANNING, item = "")) }
    val items = state.data.objects("items")
    if (items.isEmpty()) label("Chưa có công thức đã công bố phù hợp cho bữa này.")
    for (recipe in items) action(recipe.getString("title")) {
        form("Thêm vào thực đơn", "Lưu") { layout ->
            val portions = input(layout, "Số phần", "1")
            ({
                val item = fields("date" to state.screen.day.toString(), "mealType" to state.screen.item,
                    "recipeVersionId" to recipe.getString("recipeVersionId"), "portions" to portions.value())
                val requestId = UUID.randomUUID().toString()
                val destination = state.screen.copy(page = ProductPage.PLANNING, item = "")
                if (plan == null) model.send("/api/v1/weekly-plans", "POST", fields("weekStart" to productWeek(state.screen.day),
                    "requestId" to requestId, "items" to JSONArray(listOf(item))), destination)
                else model.send("/api/v1/weekly-plans/${plan.getString("id")}/items", "POST", item
                    .put("expectedPlanRevision", plan.getInt("revision")).put("requestId", requestId), destination)
            })
        }
    }
}

internal fun ProductActivity.renderPlanDraft(state: ProductUiState) {
    val draft = state.data
    if (!draft.has("id")) return
    title(draft.field("title"))
    label("${draft.field("mealType")} · ${draft.field("date")}")
    val ingredients = draft.optJSONArray("ingredients") ?: JSONArray()
    for (index in 0 until ingredients.length()) label(ingredients.optString(index))
    if (draft.optBoolean("confirmed")) label("Bữa này đã được ghi vào nhật ký.")
    else {
        val portions = input(content, "Số phần", draft.field("portions"))
        action("Xác nhận ghi bữa") { model.send("/api/v1/nutrition-plan-drafts/${draft.getString("id")}/confirm", "POST",
            fields("portions" to portions.value()), ProductScreen(ProductPage.NUTRITION, LocalDate.parse(draft.getString("date")))) }
    }
}

internal fun ProductActivity.renderShopping(state: ProductUiState) {
    val list = state.data
    action("Về thực đơn tuần") { model.show(state.screen.copy(page = ProductPage.PLANNING, item = "")) }
    if (list.has("planRevision")) action("Làm mới từ thực đơn") {
        model.send("/api/v1/weekly-plans/${state.screen.item}/shopping-list/refresh", "POST",
            fields("expectedPlanRevision" to list.getInt("planRevision")))
    }
    val items = list.objects("items")
    if (items.isEmpty()) label("Chưa có nguyên liệu trong danh sách.")
    for (item in items) {
        val status = item.field("status")
        val quantity = item.field("overrideQty", item.field("computedQty"))
        label("${item.field("name")} · $quantity ${item.field("unit")}${if (status == "PURCHASED") " · đã mua" else ""}")
        if (status == "ARCHIVED") continue
        val path = "/api/v1/shopping-items/${item.getString("id")}"
        val revision = list.optInt("revision")
        action(if (status == "PURCHASED") "Đánh dấu chưa mua" else "Đánh dấu đã mua") {
            model.send(path, "PATCH", fields("expectedListRevision" to revision,
                "status" to if (status == "PURCHASED") "PENDING" else "PURCHASED"))
        }
        action("Chỉnh lượng mua") {
            form("Lượng cần mua", "Lưu") { layout ->
                val amount = input(layout, "${item.field("unit")} (để trống để dùng lượng tính sẵn)", item.field("overrideQty"))
                ({ model.send(path, "PATCH", fields("expectedListRevision" to revision, "overrideQty" to amount.value().ifBlank { null })) })
            }
        }
    }
}

internal fun ProductActivity.renderRecipes(state: ProductUiState) {
    val query = input(content, "Tìm công thức", state.screen.item)
    action("Tìm") { show(ProductPage.RECIPES, query.value()) }
    action("Tạo công thức") { recipeForm(null, null, state.data.objects("foods")) }
    for (item in state.data.objects("items")) action("${item.field("title", "Công thức chưa có tên")} · ${item.field("state")}") {
        show(ProductPage.RECIPE, item.getString("id"))
    }
}

internal fun ProductActivity.renderRecipe(state: ProductUiState) {
    val recipe = state.data
    if (!recipe.has("id")) return
    val version = recipe.optJSONObject("draft") ?: recipe.optJSONObject("published")
    title(version.field("title", "Công thức chưa có tên"))
    label("${version.field("servings", "—")} phần · ${recipe.field("state")}")
    version?.objects("ingredients")?.forEach { label("${it.field("displayName", it.optJSONObject("foodSnapshot").field("foodName"))} · ${it.field("amount")} ${it.field("unit")}") }
    label(version.field("instructions"))
    if (recipe.optBoolean("canEdit")) {
        action("Chỉnh công thức") { recipeForm(recipe, version, recipe.objects("foods")) }
        if (recipe.field("state") != "ARCHIVED") action("Lưu trữ công thức") {
            confirm("Lưu trữ công thức này?") { model.send("/api/v1/recipes/${recipe.getString("id")}", "PATCH",
                fields("state" to "ARCHIVED", "expectedRevision" to recipe.getInt("revision")), ProductScreen(ProductPage.RECIPES)) }
        }
    }
}

private data class IngredientEditor(val food: Spinner, val amount: EditText, val unit: EditText)

private fun ProductActivity.recipeForm(recipe: JSONObject?, version: JSONObject?, initialFoods: List<JSONObject>) {
    val existing = version?.objects("ingredients").orEmpty()
    val foods = initialFoods.toMutableList()
    for (item in existing) if (foods.none { it.field("id") == item.field("foodId") }) foods.add(fields(
        "id" to item.field("foodId"), "name" to item.optJSONObject("foodSnapshot").field("foodName", item.field("displayName")),
        "baseUnit" to item.field("unit")))
    choose("Cách lưu công thức", listOf("Lưu nháp", "Công bố")) { mode ->
        form("Công thức", "Lưu") { layout ->
            val name = input(layout, "Tên", version.field("title"))
            val servings = input(layout, "Số phần", version.field("servings", "1"))
            val instructions = input(layout, "Cách làm", version.field("instructions"))
            val selectedTypes = version?.optJSONArray("mealTypes") ?: JSONArray(listOf("BREAKFAST", "LUNCH", "DINNER", "SNACK"))
            val types = input(layout, "Mã loại bữa (phân cách bằng dấu phẩy)", (0 until selectedTypes.length()).joinToString(",") { selectedTypes.getString(it) })
            val rows = mutableListOf<IngredientEditor>()
            fun addIngredient(item: JSONObject?) {
                val group = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                val selection = Spinner(this).apply {
                    adapter = ArrayAdapter(this@recipeForm, android.R.layout.simple_spinner_dropdown_item, listOf("Chọn nguyên liệu") + foods.map { it.field("name") })
                    setSelection(foods.indexOfFirst { it.field("id") == item.field("foodId") } + 1)
                }
                group.addView(selection)
                val row = IngredientEditor(selection, input(group, "Lượng", item.field("amount", "100")),
                    input(group, "Đơn vị", item.field("unit", "g")))
                group.addView(android.widget.Button(this).apply {
                    text = "Bỏ nguyên liệu"
                    setOnClickListener { rows.remove(row); layout.removeView(group) }
                })
                rows.add(row)
                layout.addView(group)
            }
            layout.addView(android.widget.Button(this).apply {
                text = "Thêm nguyên liệu"
                setOnClickListener { if (rows.size < 50) addIngredient(null) }
            })
            if (existing.isEmpty()) addIngredient(null) else existing.forEach(::addIngredient)
            ({
                val ingredients = rows.mapNotNull { row -> foods.getOrNull(row.food.selectedItemPosition - 1)?.let {
                    fields("foodId" to it.getString("id"), "amount" to row.amount.value(), "unit" to row.unit.value())
                } }
                val id = recipe.field("id").ifBlank { null }
                model.saveRecipe(id, recipe?.optInt("revision"), fields("title" to name.value(), "servings" to servings.value(),
                    "instructions" to instructions.value(), "mealTypes" to JSONArray(types.value().split(',').map(String::trim).filter(String::isNotBlank)),
                    "ingredients" to JSONArray(ingredients)), publish = mode == 1)
            })
        }
    }
}
