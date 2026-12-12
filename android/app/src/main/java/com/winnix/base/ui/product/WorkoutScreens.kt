package com.winnix.base.ui.product

import com.winnix.base.ui.core.ProductActivity
import org.json.JSONArray
import org.json.JSONObject

private val goalNames = listOf("Tập đều", "Cải thiện kỹ thuật", "Tăng thể lực")
private val goalCodes = listOf("CONSISTENCY", "TECHNIQUE", "ENDURANCE")
private val trainingStatuses = mapOf("PLANNED" to "Được giao", "ACTIVE" to "Đang tập", "COMPLETED" to "Hoàn thành",
    "PARTIAL" to "Hoàn thành một phần", "ABANDONED" to "Đã dừng", "MISSED" to "Chưa tập", "VOID" to "Đã xóa")

internal fun ProductActivity.renderWorkout(state: ProductUiState) {
    action("Về lịch tập") { show(ProductPage.WORKOUT) }
    action("Thư viện bài tập") { show(ProductPage.WORKOUT_LIBRARY) }
    action("Nhật ký và ghi buổi tập") { openJournal() }
    action("Tập cùng HLV") { openJournal(coach = true) }
    action("Kết nối Health Connect") { openHealth() }
    pickDay(state.screen, weekly = true)
    val data = state.data
    val goal = data.optJSONObject("goal")
    val code = goal.field("goal")
    if (code.isNotBlank()) label("${goalNames.getOrElse(goalCodes.indexOf(code)) { code }} · ${goal.field("minutes")} phút mỗi buổi")
    action(if (goal == null) "Thiết lập mục tiêu tập" else "Chỉnh mục tiêu tập") { trainingGoal(goal) }
    data.optJSONObject("activeSession")?.let { slot ->
        action("Tiếp tục ${slot.field("title", "buổi đang tập")}") { model.openTraining(slot.getString("date"), slot.getString("id")) }
    }
    title("Lịch tập")
    for (slot in data.objects("schedule")) {
        val status = slot.field("status")
        val date = slot.field("date")
        val id = slot.field("id")
        label("${slot.field("scheduledOn", date)} · ${slot.field("title")} · ${trainingStatuses[status] ?: status}")
        if (id.isNotBlank() || status == "PLANNED") action("Mở buổi tập") { model.openTraining(date, id) }
        if (status == "PLANNED" && slot.field("minutes").toIntOrNull()?.let { it > 10 } == true) {
            action("Chọn bản 10 phút") { model.openTraining(date, id, short = true) }
        }
    }
    data.optJSONObject("recommendation")?.field("takeaway")?.takeIf(String::isNotBlank)?.let { takeaway ->
        title("Buổi tiếp theo")
        label(takeaway)
    }
    action("Xem thư viện giáo án") {
        val plans = data.objects("library")
        choose("Giáo án", plans.map { it.field("title") }) { index ->
            val plan = plans[index]
            toast("${plan.field("description")}\n${plan.objects("steps").joinToString("\n") { it.field("title") }}")
        }
    }
}

private fun ProductActivity.trainingGoal(existing: JSONObject?) {
    choose("Mục tiêu tập", goalNames) { goal ->
        choose("Trình độ", listOf("Mới bắt đầu", "Đã quen tập")) { level ->
            form("Lịch tập", "Lưu") { layout ->
                val minutes = input(layout, "Số phút mỗi buổi (10, 15, 20 hoặc 30)", existing.field("minutes", "15"))
                val selected = existing?.optJSONArray("days") ?: JSONArray(listOf(1, 3, 5))
                val days = input(layout, "Ngày tập (thứ Hai là 1, Chủ nhật là 7)",
                    (0 until selected.length()).joinToString(",") { selected.getInt(it).toString() })
                ({ model.send("$TRAINING_PATH/goal", "PUT", fields("goal" to goalCodes[goal], "level" to if (level == 0) "NEW" else "RETURNING",
                    "minutes" to minutes.value().integer(), "days" to JSONArray(days.value().split(',').map { it.trim().integer() }.distinct()))) })
            }
        }
    }
}

internal fun ProductActivity.renderTraining(state: ProductUiState) {
    val data = state.data
    val plan = data.optJSONObject("plan") ?: return
    val id = state.screen.item
    val path = "$TRAINING_PATH/sessions/$id"
    val status = data.field("status")
    val revision = data.optInt("revision")
    title(plan.field("title"))
    label("${data.field("scheduledOn")} · ${trainingStatuses[status] ?: status}")
    label(plan.field("description"))
    if (status == "PLANNED") {
        action("Bắt đầu buổi tập") { model.send("$path/start", "POST", fields("revision" to revision)) }
        action("Dời lịch") {
            form("Dời buổi tập trong tuần", "Lưu") { layout ->
                val date = input(layout, "Ngày tập", data.field("scheduledOn"))
                ({ model.send("$path/schedule", "PUT", fields("revision" to revision, "date" to date.value())) })
            }
        }
    }
    val steps = plan.objects("steps")
    val results = data.objects("results")
    val next = steps.getOrNull(results.size)
    if (status == "ACTIVE") {
        if (next != null) {
            val camera = next.field("mode") == "CAMERA"
            val unit = if (camera) "lần" else "giây"
            val target = next.field(if (camera) "targetReps" else "targetSeconds")
            val restUntil = data.optLong("restUntil")
            label("Bước ${results.size + 1}/${steps.size} · ${next.field("title")} · $target $unit")
            label(next.field("instruction"))
            action(if (camera) "Mở camera" else "Mở đồng hồ") {
                if (restUntil > System.currentTimeMillis()) toast("Đang nghỉ giữa hiệp. Vui lòng đợi rồi thử lại.")
                else model.prepareCapture(id)
            }
            action("Ghi kết quả bằng tay") {
                form("Kết quả bước tập", "Ghi") { layout ->
                    val count = if (camera) input(layout, "Số lần", target) else null
                    val duration = input(layout, "Thời gian tập (giây)", if (camera) "" else target)
                    ({
                        val payload = fields("mode" to "MANUAL", "seconds" to duration.value().integer())
                        count?.let { payload.put("reps", it.value().integer()) }
                        model.send("$path/steps/${results.size}", "PUT", payload)
                    })
                }
            }
            action("Bỏ qua bước") { confirm("Bỏ qua bước này?") {
                model.send("$path/steps/${results.size}", "PUT", fields("mode" to "SKIPPED"))
            } }
        }
        action("Kết thúc và lưu buổi tập") { confirm("Lưu kết quả đã ghi của buổi tập?") {
            model.send("$path/finish", "POST", fields("revision" to revision))
        } }
    }
    data.optJSONObject("summary")?.let { summary ->
        title("Tổng kết buổi tập")
        label("${summary.field("achievedSteps")} / ${summary.field("totalSteps")} bước đạt mục tiêu")
        label(summary.field("takeaway"))
        summary.optJSONObject("energy")?.field("activeKcal")?.takeIf(String::isNotBlank)?.let { label("$it kcal vận động") }
        data.field("workoutId").takeIf(String::isNotBlank)?.let { workoutId ->
            action("Xem buổi tập trong nhật ký") { openJournal(workoutId = workoutId) }
        }
    }
    title("Các bước")
    steps.forEachIndexed { index, step ->
        val recorded = results.getOrNull(index)
        val display = recorded?.let { if (it.field("mode") == "SKIPPED") "Đã bỏ qua"
            else it.field("reps").takeIf(String::isNotBlank)?.plus(" lần") ?: it.field("seconds").plus(" giây") }
        label("${index + 1}. ${step.field("title")}${display?.let { " · $it" }.orEmpty()}")
    }
}

internal fun ProductActivity.renderProgress(state: ProductUiState) {
    val data = state.data
    pickDay(state.screen, weekly = true)
    val movement = card(fill = WorkoutUi.selected)
    title("Vận động trong tuần", movement)
    title("${data.field("workoutCount", "0")} buổi", movement)
    val seconds = data.optLong("recordedDurationSeconds")
    label(if (seconds >= 60) "${seconds / 60} phút ${seconds % 60} giây vận động" else "$seconds giây vận động", movement)
    for (day in data.objects("days")) label("${day.field("date")} · ${day.field("workoutCount")} buổi", movement)
    action("Tra lịch sử một bài", movement) {
        val exercises = data.objects("exercises")
        choose("Bài tập", exercises.map { it.field("name") }) { option ->
            model.show(state.screen.copy(page = ProductPage.EXERCISE, item = exercises[option].getString("id")))
        }
    }
    action("Nhật ký và báo cáo theo nguồn", movement) { openJournal() }
    val nutrition = card()
    title("Dinh dưỡng trong tuần", nutrition)
    for (day in data.objects("nutrition")) label("${day.field("date")} · ${day.field("meals")} bữa · ${day.field("calories", "—")} kcal", nutrition)
    val assistant = card()
    title("Trợ lý tiến độ", assistant)
    action("Đặt câu hỏi", assistant) {
        form("Trợ lý tiến độ", "Hỏi") { layout ->
            val question = input(layout, "Ví dụ: Tuần này tôi tập bao nhiêu buổi?")
            ({ model.send("/api/workout/progress/questions", "POST", fields("question" to question.value(),
                "weekStart" to productWeek(state.screen.day)), showResult = true) })
        }
    }
    state.result?.optJSONObject("data")?.let { answer ->
        label(answer.field("answer", answer.field("message", answer.field("text"))), assistant)
        for (evidence in answer.objects("evidence")) action(evidence.field("title", evidence.field("startedAt", "Xem buổi tập")), assistant) {
            openJournal(workoutId = evidence.getString("id"))
        }
    }
}

internal fun ProductActivity.renderExerciseHistory(state: ProductUiState) {
    val result = state.data
    action("Về tiến độ tuần") { model.show(state.screen.copy(page = ProductPage.PROGRESS, item = "")) }
    val exercise = result.optJSONObject("exercise")
    val totals = result.optJSONObject("totals")
    if (exercise == null || totals == null) return
    title(exercise.field("name"))
    label("${totals.field("confirmedSets")} hiệp · ${totals.field("confirmedReps")} lần · ${totals.field("recordedSeconds")} giây")
    for (workout in result.objects("workouts")) action(workout.field("title", workout.field("startedAt", "Xem buổi tập"))) {
        openJournal(workoutId = workout.getString("id"))
    }
}
