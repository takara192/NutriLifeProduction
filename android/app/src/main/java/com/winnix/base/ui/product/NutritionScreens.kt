package com.winnix.base.ui.product

import com.winnix.base.ui.core.ProductActivity
import java.time.LocalDate
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

internal fun ProductActivity.renderToday(state: ProductUiState) {
    label(state.screen.day.toString())
    val summary = state.data.optJSONObject("diary")?.optJSONObject("summary")
    label("Dinh dưỡng · ${summary.field("calories", "—")} kcal · ${summary.field("waterMl", "—")} ml nước")
    val report = state.data.optJSONObject("workout")
    val week = report?.optJSONObject("week")
    label("Vận động tuần này · ${week.field("days", "—")}/${week.field("target", "—")} ngày · Chuỗi ${week.field("streak", "—")} tuần")
    val workout = report?.optJSONObject("today")
    when (workout?.optString("kind")) {
        "IN_PROGRESS" -> action("Tiếp tục buổi đang dở") { openWorkoutRun() }
        "SCHEDULED" -> {
            label(workout.field("title") + " · " + workout.field("items") + " bài · khoảng " + workout.field("minutes") + " phút")
            action("Tập buổi hôm nay") { openWorkoutRun(source = fields("kind" to "PLAN", "planId" to workout.field("planId"), "id" to workout.field("sessionId"))) }
        }
        "REST" -> label("Hôm nay nghỉ")
        "TRAINED" -> label("Đã tập hôm nay")
        "COMPLETED" -> label("Đã hoàn thành kế hoạch")
    }
    state.data.optJSONObject("plans")?.objects("items")?.filter { it.optString("date") == state.screen.day.toString() }
        ?.forEach { label("${it.field("title", "Món trong thực đơn")} · ${it.field("portions")} phần") }
    action("Mở nhật ký ăn uống") { show(ProductPage.NUTRITION) }
    action("Mở lịch tập") { show(ProductPage.WORKOUT) }
}

internal fun ProductActivity.pickDay(screen: ProductScreen, weekly: Boolean = false) {
    label(if (weekly) "Tuần bắt đầu ${productWeek(screen.day)}" else screen.day.toString())
    action(if (weekly) "Chọn tuần" else "Chọn ngày") {
        val date = screen.day
        android.app.DatePickerDialog(this, { _, y, m, d -> model.show(screen.copy(day = LocalDate.of(y, m + 1, d))) },
            date.year, date.monthValue - 1, date.dayOfMonth).show()
    }
}

internal fun ProductActivity.renderNutrition(state: ProductUiState) {
    pickDay(state.screen)
    val summary = state.data.optJSONObject("summary")
    label("${summary.field("calories", "0")} kcal · ${summary.field("waterMl", "0")} ml nước")
    action("Ghi nước uống") {
        form("Nước uống", "Lưu") { layout ->
            val amount = input(layout, "Dung tích (ml)", "250")
            ({ model.send("/api/diary/water-entries", "POST", fields("date" to state.screen.day.toString(), "amountMl" to amount.value().integer())) })
        }
    }
    state.data.objects("waterEntries").forEach { entry ->
        action("${entry.field("amountMl")} ml · xóa") {
            confirm("Xóa lần ghi nước này?") { model.send("/api/diary/water-entries/${entry.getString("id")}", "DELETE") }
        }
    }
    action("Ghi bữa từ danh mục") { model.show(state.screen.copy(page = ProductPage.FOODS)) }
    action("Phân tích ảnh bữa ăn") {
        form("Phân tích ảnh", "Chọn ảnh") { layout ->
            val description = input(layout, "Mô tả thêm (tùy chọn)")
            ({ choosePhoto(description.value()) })
        }
    }
    action("Phân tích từ mô tả") {
        form("Mô tả bữa ăn", "Phân tích") { layout ->
            val description = input(layout, "Tên món và khẩu phần")
            ({ require(description.value().isNotBlank()) { "Hãy nhập mô tả." }; model.analyze(null, description.value()) })
        }
    }
    val analysis = state.result?.optJSONObject("data")
    val draft = analysis?.optJSONObject("draft") ?: analysis?.takeIf { it.has("items") && it.has("analysisId") }
    if (draft != null) analysisDraft(draft, state.screen)
    title("Các bữa đã ghi")
    for (meal in state.data.objects("meals")) {
        label("${meal.field("name", meal.field("mealName", "Bữa ăn"))} · ${meal.field("mealType")}")
        for (item in meal.objects("items")) label("${item.field("name")} · ${item.field("grams")} g · ${item.field("calories")} kcal")
        action("Chỉnh bữa ăn") { mealForm(state.screen, null, meal) }
        action("Xóa bữa ăn") {
            confirm("Xóa bữa ăn này?") { model.send("/api/diary/meals/${meal.getString("id")}", "DELETE") }
        }
    }
}

internal fun ProductActivity.renderFoods(state: ProductUiState) {
    val query = input(content, "Tìm thực phẩm", state.screen.item)
    action("Tìm") { model.show(state.screen.copy(item = query.value())) }
    action("Thêm thực phẩm riêng") {
        form("Thực phẩm riêng", "Lưu") { layout ->
            val name = input(layout, "Tên thực phẩm")
            val energy = input(layout, "Kcal / 100 g")
            val protein = input(layout, "Đạm (g / 100 g)")
            val carbs = input(layout, "Carb (g / 100 g)")
            val fat = input(layout, "Chất béo (g / 100 g)")
            ({ model.send("/api/foods/manual", "POST", fields("name" to name.value(), "calories" to energy.value().decimal(),
                "protein" to protein.value().decimal(), "carbs" to carbs.value().decimal(), "fat" to fat.value().decimal())) })
        }
    }
    val foods = state.data.objects("data").take(50)
    if (foods.isEmpty()) label("Chưa tìm thấy thực phẩm.")
    if (foods.isNotEmpty()) action("Ghi bữa gồm nhiều món") {
        val selected = BooleanArray(foods.size)
        androidx.appcompat.app.AlertDialog.Builder(this).setTitle("Chọn các món")
            .setMultiChoiceItems(foods.map { it.field("name") }.toTypedArray(), selected) { _, index, checked ->
                selected[index] = checked
            }
            .setNegativeButton("Hủy", null)
            .setPositiveButton("Tiếp tục") { _, _ ->
                val items = foods.filterIndexed { index, _ -> selected[index] }.take(30)
                    .map { fields("foodId" to it.opt("id"), "name" to it.field("name"), "grams" to 100) }
                if (items.isEmpty()) toast("Hãy chọn ít nhất một món.")
                else mealForm(state.screen, null, fields("name" to "Bữa ăn", "items" to JSONArray(items)))
            }.show()
    }
    foods.forEach { food ->
        action("${food.field("name")} · ${food.field("calories")} kcal / 100 g") { mealForm(state.screen, food, null) }
    }
}

private fun ProductActivity.mealForm(screen: ProductScreen, food: JSONObject?, meal: JSONObject?) {
    form(if (meal == null) "Ghi bữa ăn" else "Chỉnh bữa ăn", "Lưu") { layout ->
        val name = input(layout, "Tên bữa", meal.field("name", meal.field("mealName", food.field("name"))))
        val mealType = input(layout, "Loại bữa (Bữa sáng, Bữa trưa, Bữa tối, Bữa phụ)", meal.field("mealType", "Bữa phụ"))
        val items = meal?.objects("items") ?: listOf(fields("foodId" to food?.opt("id"), "name" to food.field("name"), "grams" to 100))
        val amounts = items.map { input(layout, "${it.field("name")} (g)", it.field("grams")) }
        ({
            val destination = screen.copy(page = ProductPage.NUTRITION, item = "")
            val values = items.mapIndexed { index, item -> fields("foodId" to item.opt("foodId"), "grams" to amounts[index].value().decimal()) }
            val body = fields("mealName" to name.value(), "mealType" to mealType.value(), "date" to screen.day.toString(),
                "items" to JSONArray(values), "source" to meal.field("source", "manual"), "idempotencyKey" to UUID.randomUUID().toString())
            val id = meal.field("id")
            if (id.isNotBlank()) body.put("expectedVersion", meal?.optInt("version"))
            model.send(if (id.isBlank()) "/api/diary/meals" else "/api/diary/meals/$id",
                if (id.isBlank()) "POST" else "PATCH", body, destination)
        })
    }
}

private fun ProductActivity.analysisDraft(draft: JSONObject, screen: ProductScreen) {
    val items = draft.objects("items")
    val path = "/api/meal-analyses/drafts/${draft.getString("id")}"
    title(draft.field("mealName", "Bản nháp phân tích"))
    items.forEach { label("${it.field("name")} · ${it.field("grams")} g") }
    if (draft.field("status") != "confirmed") {
        action("Chỉnh món và khối lượng") {
            form("Chỉnh bản nháp", "Lưu") { layout ->
                val quantities = items.map { input(layout, "${it.field("name")} (g)", it.field("grams")) }
                val references = items.map { item -> input(layout, "Mã thực phẩm cho ${item.field("name")}", item.field("foodId")) }
                ({ model.send(path, "PATCH", fields("items" to JSONArray(items.mapIndexed { index, item ->
                    fields("id" to item.getString("id"), "name" to item.field("name"), "grams" to quantities[index].value().decimal(),
                        "foodId" to references[index].value().ifBlank { null })
                })), showResult = true) })
            }
        }
        action("Xác nhận kết quả phân tích") { model.send("$path/confirm", "POST", showResult = true) }
    } else {
        action("Lưu bữa vào nhật ký") {
            val meal = fields("name" to draft.field("mealName"), "source" to "ai", "items" to draft.optJSONArray("items"))
            mealForm(screen, null, meal)
        }
    }
}
