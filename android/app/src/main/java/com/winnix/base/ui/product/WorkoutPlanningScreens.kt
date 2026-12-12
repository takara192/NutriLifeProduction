package com.winnix.base.ui.product

import android.text.InputType
import android.content.Intent
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.LinearLayout
import java.time.format.DateTimeFormatter
import java.util.Locale
import com.winnix.base.ui.product.WorkoutUi.Action.PRIMARY
import android.widget.Spinner
import android.widget.TextView
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.winnix.base.ui.core.ProductActivity
import java.time.LocalDate
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

private val levels = linkedMapOf("BEGINNER" to "Beginner · Mới tập", "MEDIUM" to "Medium · Đã tập một thời gian",
    "ADVANCED" to "Advanced · Tập thường xuyên")
private val goals = linkedMapOf("FAT_LOSS" to "Giảm mỡ", "STRENGTH" to "Tăng sức mạnh", "FLEXIBILITY" to "Dẻo dai")
private val lengths = linkedMapOf("SHORT" to "Ngắn", "FULL" to "Vừa", "LONG" to "Dài")
private val weekdays = linkedMapOf("MON" to "Thứ Hai", "TUE" to "Thứ Ba", "WED" to "Thứ Tư", "THU" to "Thứ Năm",
    "FRI" to "Thứ Sáu", "SAT" to "Thứ Bảy", "SUN" to "Chủ nhật")
private val groups = listOf("WARMUP", "MAIN", "COOLDOWN")
private val number = InputType.TYPE_CLASS_NUMBER
private fun JSONObject.snapshot() = optJSONObject("snapshot") ?: JSONObject()
private fun JSONObject.dates() = optJSONArray("dates")?.strings().orEmpty()
private fun JSONArray.strings() = (0 until length()).map { getString(it) }
private fun unit(row: JSONObject) = if (row.snapshot().optString("measurement") == "SECONDS") "giây" else "lần"
private fun sessionTitle(row: JSONObject) = "Buổi " + row.optInt("sequence") + " · " + row.optString("title")
private fun exerciseLine(item: JSONObject) = item.snapshot().optString("exerciseName") + " · " + item.snapshot().optString("name") +
    " — " + item.optInt("sets") + " hiệp × " + item.optInt("target") + " " + unit(item) + ", nghỉ " + item.optInt("restSeconds") + " giây"

internal fun ProductActivity.renderWorkoutPlanning(state: ProductUiState) {
    val data = state.data
    if (!data.has("today")) return
    val catalog = planningCatalog(data)
    var panel = content
    fun section(caption: String) {
        panel = WorkoutUi.card(content)
        WorkoutUi.heading(panel, caption)
    }
    fun label(value: String) {
        panel.addView(WorkoutUi.text(this, value, color = WorkoutUi.muted), WorkoutUi.item(this))
    }
    fun action(value: String, style: WorkoutUi.Action = WorkoutUi.Action.SECONDARY, click: () -> Unit) =
        workoutAction(panel, value, style, click)

    val draft = state.workoutPlanDraft
    if (draft != null) {
        val preview = draft.getJSONObject("preview")
        section("Đề xuất kế hoạch")
        label(preview.optString("explanation"))
        action("Xem và chỉnh các buổi") { pickPlanSession(preview.objects("sessions"), catalog, true, true) }
        action("Khôi phục theo đề xuất") { model.editWorkoutPlan(fields("type" to "restore")) }
        action("Bắt đầu kế hoạch", PRIMARY) {
            if (preview.optJSONObject("replacing") != null) {
                confirm("Bắt đầu kế hoạch mới từ buổi 1? Kế hoạch hiện tại chuyển vào lịch sử.") { model.startWorkoutPlan() }
            } else model.startWorkoutPlan()
        }
        action("Sửa lựa chọn") { planningSettings(data, draft.getJSONObject("request").getJSONObject("settings")) }
        action("Về lịch tập") { model.cancelWorkoutPreview() }
        return
    }
    val history = state.result
    if (history?.has("sessions") == true) {
        section("Chi tiết kế hoạch")
        label(history.getJSONObject("plan").optString("explanation"))
        action("Xem các buổi") { pickPlanSession(history.objects("sessions"), catalog, false, false) }
        action("Về lịch tập") { model.closeWorkoutPlanHistory() }
        return
    }
    val plan = data.optJSONObject("plan")
    val recommended = state.screen.item.takeIf { it in levels }
    val active = plan?.optString("status") == "ACTIVE"
    fun settings() {
        val profile = data.optJSONObject("profile")
        val preset = recommended?.let { level ->
            profile?.let { JSONObject(it.toString()).put("level", level) }
        }
        planningSettings(data, preset)
    }
    fun showHistory() {
        val plans = data.objects("history")
        choose("Lịch sử kế hoạch", plans.map { it.optString("explanation") + " · " + planStatus(it.optString("status")) }) { index ->
            model.workoutPlanHistory(plans[index].getString("id"))
        }
    }
    WorkoutUi.heading(content, "Lập kế hoạch tập luyện", 30f)
    val planActions = buildList<Pair<String, () -> Unit>> {
        if (active && recommended == null) add("Cài đặt tập luyện" to ::settings)
        add("Set của tôi" to { workoutSets(data, catalog) })
        add("Lịch sử kế hoạch" to ::showHistory)
    }
    WorkoutUi.tabs(content, planActions, -1)
    val today = data.getJSONObject("today")
    section("Buổi hôm nay")
    if (plan != null) {
        val frequency = data.optJSONObject("profile")?.optInt("sessionsPerWeek") ?: 0
        val track = if (plan.optString("track") == "FULL_BODY") "toàn thân" else "luân phiên trên/dưới"
        val total = plan.optInt("total")
        label("Lịch hiện tại $frequency buổi/tuần · $total buổi $track · " + minOf(total, plan.optInt("nextSequence") - 1) + "/$total buổi")
    }
    when (today.optString("kind")) {
        "REST" -> label("Hôm nay nghỉ. Bạn có thể xem buổi kế tiếp để tập sớm.")
        "TRAINED" -> label("Đã tập một buổi kế hoạch hôm nay.")
        "COMPLETED" -> label("Đã hoàn thành kế hoạch.")
        "NONE" -> label("Bạn chưa có kế hoạch tập.")
    }
    if (!active || recommended != null) {
        val caption = recommended?.let { "Xem đề xuất " + levels.getValue(it) } ?: "Lập kế hoạch"
        action(caption, PRIMARY, ::settings)
    }
    today.optJSONObject("next")?.let { next ->
        label(sessionTitle(next))
        if (plan?.optString("status") == "ACTIVE" && today.optString("kind") != "TRAINED") {
            action(if (today.optString("kind") == "REST") "Tập sớm" else "Tập buổi này", PRIMARY) {
                openWorkoutRun(source = fields("kind" to "PLAN", "planId" to plan.getString("id"), "id" to next.getString("id")))
            }
        }
        val items = next.objects("items")
        label(items.size.toString() + " bài")
        action("Xem nội dung buổi theo độ dài đã chọn") {
            MaterialAlertDialogBuilder(this).setTitle(sessionTitle(next))
                .setMessage(items.joinToString("\n\n", transform = ::exerciseLine)).setPositiveButton("Đóng", null).show()
        }
        action(if (today.optString("kind") == "REST") "Xem buổi tập sớm" else "Xem chi tiết buổi") {
            workoutSessionMenu(next, catalog, true, false)
        }
    }
    today.objects("sets").forEach { set ->
        action("Tập thêm · " + set.optString("name")) { openWorkoutRun(source = fields("kind" to "CUSTOM_SET", "id" to set.getString("id"))) }
    }
    section("Lịch tuần")
    val calendar = panel
    val day = LocalDate.parse(data.getString("weekStart"))
    val dateFormat = DateTimeFormatter.ofPattern("dd/MM", Locale.forLanguageTag("vi"))
    label("${day.format(dateFormat)} – ${day.plusDays(6).format(dateFormat)}")
    WorkoutUi.tabs(calendar, listOf(
        "Tuần trước" to { model.show(ProductScreen(ProductPage.WORKOUT, day.minusWeeks(1))) },
        "Tuần này" to { show(ProductPage.WORKOUT) },
        "Tuần sau" to { model.show(ProductScreen(ProductPage.WORKOUT, day.plusWeeks(1))) }
    ), -1)
    data.objects("days").forEach { slot ->
        val date = LocalDate.parse(slot.getString("date"))
        panel = WorkoutUi.card(calendar, if (date.toString() == today.optString("date"))
            WorkoutUi.selected else android.graphics.Color.WHITE, 12)
        val weekday = weekdays.values.elementAt(date.dayOfWeek.value - 1)
        WorkoutUi.heading(panel, "$weekday · ${date.format(dateFormat)}", 15f)
        val completed = slot.objects("completed")
        val sets = slot.objects("sets")
        val planned = slot.optJSONObject("planned")
        if (completed.isEmpty() && planned == null && sets.isEmpty()) label("Không có buổi tập")
        completed.forEach { label(sessionTitle(it) + if (it.optString("status") == "PARTIAL") " · Một phần" else " · Đã xong") }
        planned?.let { action(sessionTitle(it)) { workoutSessionMenu(it, catalog, true, false) } }
        sets.forEach { label("Set · " + it.optString("name")) }
    }
    if (plan != null) {
        section("Quản lý kế hoạch")
        action("Các buổi trong kế hoạch") { pickPlanSession(data.objects("sessions"), catalog, plan.optString("status") == "ACTIVE", false) }
        if (plan.optString("status") == "ACTIVE") action("Khôi phục theo đề xuất") {
            confirm("Khôi phục các buổi chưa tập theo đề xuất ban đầu?") { model.editWorkoutPlan(fields("type" to "restore")) }
        }
    }
}

private fun planStatus(status: String) = when (status) {
    "ACTIVE" -> "Đang hiệu lực"
    "COMPLETED" -> "Hoàn thành"
    else -> "Đã thay"
}
private fun ProductActivity.planningSpinner(parent: LinearLayout, label: String, entries: Map<String, String>, value: String): () -> String {
    parent.addView(TextView(this).apply { text = label })
    val keys = entries.keys.toList()
    val spinner = Spinner(this).apply {
        adapter = ArrayAdapter(this@planningSpinner, android.R.layout.simple_spinner_dropdown_item, entries.values.toList())
        setSelection(keys.indexOf(value).coerceAtLeast(0))
    }
    parent.addView(spinner)
    return { keys[spinner.selectedItemPosition.coerceAtLeast(0)] }
}

private fun ProductActivity.planningSettings(data: JSONObject, edited: JSONObject? = null) {
    val profile = edited ?: data.optJSONObject("profile") ?: JSONObject()
    val account = data.optJSONObject("account") ?: JSONObject()
    val accepted = profile.optBoolean("healthAccepted")
    form("Cài đặt tập luyện", "Tiếp tục") { parent ->
        val health = CheckBox(this).apply { text = "Tôi đã đọc lưu ý sức khỏe"; isChecked = accepted }
        if (!accepted) {
            parent.addView(TextView(this).apply { text = "Dừng lại nếu thấy đau. Người có bệnh lý nên hỏi ý kiến bác sĩ trước khi tập." })
            parent.addView(health)
        }
        val level = planningSpinner(parent, "Mốc", levels, profile.optString("level", "BEGINNER"))
        val goal = planningSpinner(parent, "Mục tiêu", goals, profile.optString("goal", "STRENGTH"))
        val length = planningSpinner(parent, "Độ dài buổi", lengths, profile.optString("length", "FULL"))
        val count = input(parent, "Số buổi mỗi tuần", profile.optInt("sessionsPerWeek", 3).toString(), number)
        val dayValues = profile.optJSONArray("trainingDays")?.strings() ?: listOf("MON", "WED", "FRI")
        val controls = weekdays.map { (key, value) ->
            key to CheckBox(this).apply { text = value; isChecked = key in dayValues; parent.addView(this) }
        }
        val time = input(parent, "Giờ nhắc (HH:mm, có thể bỏ qua)", profile.opt("reminderTime")?.takeUnless { it == JSONObject.NULL }?.toString().orEmpty())
        val weight = if (account.isNull("weightKg")) input(parent, "Cân nặng (kg, có thể bỏ qua)",
            profile.opt("weightKg")?.takeUnless { it == JSONObject.NULL }?.toString().orEmpty(), number or InputType.TYPE_NUMBER_FLAG_DECIMAL) else {
            parent.addView(TextView(this).apply { text = "Cân nặng từ tài khoản · " + account.opt("weightKg") + " kg" })
            null
        }
        account.optJSONObject("goal")?.let { goalData ->
            parent.addView(TextView(this).apply { text = "Mục tiêu năng lượng từ tài khoản · " + goalData.optInt("calories_target") + " kcal/ngày" })
        }
        val save = {
            val countValue = count.text.toString().toIntOrNull() ?: 0
            val days = controls.filter { it.second.isChecked }.map { it.first }
            val upper = if (level() == "BEGINNER") 4 else 5
            require(health.isChecked) { "Hãy xác nhận lưu ý sức khỏe." }
            require(countValue in 2..upper && days.size == countValue) { "Chọn số buổi từ 2 đến $upper và số ngày tập tương ứng." }
            val reminder = time.text.toString().trim()
            require(reminder.isEmpty() || Regex("^([01]\\d|2[0-3]):[0-5]\\d$").matches(reminder)) { "Nhập giờ theo HH:mm." }
            val weightText = weight?.text?.toString()?.trim()?.replace(',', '.').orEmpty()
            val weightValue = weightText.toDoubleOrNull()
            require(weightText.isEmpty() || weightValue != null && weightValue > 0 && weightValue <= 700) { "Cân nặng không hợp lệ." }
            val input = fields("level" to level(), "goal" to goal(), "length" to length(), "sessionsPerWeek" to countValue,
                "trainingDays" to JSONArray(days), "healthAccepted" to true)
                .put("reminderTime", reminder.takeIf(String::isNotEmpty) ?: JSONObject.NULL).put("weightKg", weightValue ?: JSONObject.NULL)
            val keys = weekdays.keys.toList()
            if (days.any { keys[(keys.indexOf(it) + 1) % keys.size] in days }) {
                confirm("Bạn đã chọn ngày tập liền nhau. Tiếp tục với lịch này?") { model.workoutPlanningSettings(input) }
            } else model.workoutPlanningSettings(input)
        }
        save
    }
}

private fun planningCatalog(data: JSONObject): List<JSONObject> = data.objects("catalog").flatMap { exercise ->
    exercise.objects("variants").map { variant ->
        JSONObject(variant.toString()).put("exerciseCode", exercise.getString("code")).put("variantCode", variant.getString("code"))
            .put("exerciseName", exercise.getString("name")).put("category", exercise.getString("category"))
    }
}
private fun ProductActivity.chooseVariant(catalog: List<JSONObject>, onPick: (JSONObject) -> Unit) {
    choose("Chọn bài và biến thể", catalog.map { it.optString("exerciseName") + " · " + it.optString("name") }) { onPick(catalog[it]) }
}
private fun ProductActivity.pickPlanSession(rows: List<JSONObject>, catalog: List<JSONObject>, editable: Boolean, draft: Boolean) {
    choose("Buổi trong kế hoạch", rows.map { "Tuần " + it.optInt("week") + " · " + sessionTitle(it) }) {
        workoutSessionMenu(rows[it], catalog, editable, draft)
    }
}
private fun itemFrom(variant: JSONObject) = fields("exerciseCode" to variant.getString("exerciseCode"), "variantCode" to variant.getString("variantCode"),
    "snapshot" to variant, "sets" to 1, "target" to if (variant.optString("measurement") == "REPS") 8 else 20, "restSeconds" to 20)

private fun ProductActivity.workoutSessionMenu(session: JSONObject, catalog: List<JSONObject>, editable: Boolean, draft: Boolean) {
    val test = !session.isNull("testKind")
    val canEdit = editable && !test && session.optString("status") == "PENDING"
    fun showItems(format: String) {
        val entries = session.objects(format)
        val actions = mutableListOf("Xem danh sách bài")
        if (!draft) actions.add("Sao chép thành set")
        if (canEdit) actions.addAll(listOf("Chỉnh một bài", "Thêm bài", "Khôi phục buổi"))
        choose(sessionTitle(session), actions) { selected ->
            when (actions[selected]) {
                "Xem danh sách bài" -> MaterialAlertDialogBuilder(this).setTitle(sessionTitle(session))
                    .setMessage(entries.joinToString("\n\n", transform = ::exerciseLine)).setPositiveButton("Đóng", null).show()
                "Sao chép thành set" -> workoutSetForm(null, session.optString("title"), entries, session.optString("id"), catalog)
                "Chỉnh một bài" -> choose("Chọn bài cần sửa", entries.map(::exerciseLine)) { index ->
                    editPlanItem(session, format, entries, index, catalog)
                }
                "Thêm bài" -> chooseVariant(catalog) { picked ->
                    editItemValues(itemFrom(picked)) { item ->
                        model.editWorkoutPlan(item.put("type", "add").put("sequence", session.getInt("sequence"))
                            .put("format", format).put("itemKey", UUID.randomUUID().toString()))
                    }
                }
                else -> confirm("Khôi phục buổi theo đề xuất ban đầu?") {
                    model.editWorkoutPlan(fields("type" to "restore", "sequence" to session.optInt("sequence")))
                }
            }
        }
    }
    if (test) showItems("full") else choose("Bản tập", listOf("Đầy đủ", "Ngắn")) { showItems(if (it == 0) "full" else "short") }
}

private fun ProductActivity.editPlanItem(session: JSONObject, format: String, entries: List<JSONObject>, index: Int, catalog: List<JSONObject>) {
    val selected = entries[index]
    val category = selected.snapshot().optString("category")
    fun operation(type: String) = fields("type" to type, "sequence" to session.optInt("sequence"), "format" to format, "itemKey" to selected.getString("itemKey"))
    fun scope(value: JSONObject) {
        choose("Phạm vi", listOf("Chỉ buổi này", "Tất cả buổi còn lại có bài này")) {
            model.editWorkoutPlan(value.put("scope", if (it == 0) "ONE" else "REMAINING"))
        }
    }
    val actions = mutableListOf("Chỉnh hiệp, chỉ tiêu và nghỉ", "Đổi bài hoặc biến thể", "Bỏ bài")
    if (entries.getOrNull(index - 1)?.snapshot()?.optString("category") == category) actions.add("Dời lên")
    if (entries.getOrNull(index + 1)?.snapshot()?.optString("category") == category) actions.add("Dời xuống")
    choose(selected.snapshot().optString("name"), actions) {
        when (actions[it]) {
            "Chỉnh hiệp, chỉ tiêu và nghỉ" -> editItemValues(selected) { value ->
                scope(operation("values").put("sets", value.optInt("sets")).put("target", value.optInt("target")).put("restSeconds", value.optInt("restSeconds")))
            }
            "Đổi bài hoặc biến thể" -> chooseVariant(catalog.filter { it.optString("category") == category }) { variant ->
                scope(operation("replace").put("exerciseCode", variant.getString("exerciseCode")).put("variantCode", variant.getString("variantCode")))
            }
            "Bỏ bài" -> scope(operation("remove"))
            else -> model.editWorkoutPlan(operation("move").put("to", index + if (actions[it] == "Dời lên") -1 else 1))
        }
    }
}
internal fun ProductActivity.openWorkoutRun(mode: String = "RUN", source: JSONObject? = null) {
    launchWorkoutRun(Intent(this, WorkoutExecutionActivity::class.java).putExtra("mode", mode).apply {
        if (source != null) putExtra("source", source.toString())
    })
}

private fun ProductActivity.workoutSets(data: JSONObject, catalog: List<JSONObject>) {
    val sets = data.objects("sets")
    choose("Set của tôi", listOf("Tạo set mới") + sets.map { it.optString("name") }) { index ->
        if (index == 0) workoutSetForm(null, "", emptyList(), null, catalog)
        else {
            val set = sets[index - 1]
            choose(set.optString("name"), listOf("Xem bài và ngày đã xếp", "Sửa hoặc xếp ngày", "Tập set này", "Xóa set")) {
                when (it) {
                    0 -> MaterialAlertDialogBuilder(this).setTitle(set.optString("name"))
                        .setMessage(set.objects("items").joinToString("\n\n", transform = ::exerciseLine) + "\n\nNgày tập thêm · " + set.dates().joinToString())
                        .setPositiveButton("Đóng", null).show()
                    1 -> workoutSetForm(set, set.optString("name"), set.objects("items"), null, catalog)
                    2 -> openWorkoutRun(source = fields("kind" to "CUSTOM_SET", "id" to set.getString("id")))
                    else -> confirm("Xóa set này?") {
                        model.send("$WORKOUT_PLANNING_PATH/sets/" + set.getString("id") + "?version=" + set.getInt("version"), "DELETE")
                    }
                }
            }
        }
    }
}

private fun ProductActivity.workoutSetForm(existing: JSONObject?, title: String, original: List<JSONObject>,
                                           copied: String?, catalog: List<JSONObject>) {
    form(if (existing == null) "Tạo set tập" else "Chỉnh set tập", "Lưu set") { parent ->
        val name = input(parent, "Tên set", title)
        val items = original.toMutableList()
        val rows = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        parent.addView(rows)
        val dates = input(parent, "Ngày xếp set (YYYY-MM-DD, cách nhau bằng dấu phẩy)", existing?.dates().orEmpty().joinToString(", "))
        fun refresh() {
            rows.removeAllViews()
            fun button(caption: String, click: () -> Unit) {
                rows.addView(Button(this).apply { text = caption; isAllCaps = false; setOnClickListener { click() } })
            }
            items.forEachIndexed { index, item ->
                button(exerciseLine(item)) {
                    val category = item.snapshot().optString("category")
                    val commands = mutableListOf("Đổi bài", "Chỉnh chỉ tiêu", "Bỏ bài")
                    if (items.getOrNull(index - 1)?.snapshot()?.optString("category") == category) commands.add("Dời lên")
                    if (items.getOrNull(index + 1)?.snapshot()?.optString("category") == category) commands.add("Dời xuống")
                    choose("Bài trong set", commands) {
                        when (commands[it]) {
                            "Đổi bài" -> chooseVariant(catalog.filter { row -> row.optString("category") == category }) { picked ->
                                items[index] = itemFrom(picked); refresh()
                            }
                            "Chỉnh chỉ tiêu" -> editItemValues(item) { replacement -> items[index] = replacement; refresh() }
                            "Bỏ bài" -> { items.removeAt(index); refresh() }
                            else -> {
                                val next = index + if (commands[it] == "Dời lên") -1 else 1
                                items[index] = items[next].also { items[next] = items[index] }; refresh()
                            }
                        }
                    }
                }
            }
            button("Thêm bài vào set") {
                chooseVariant(catalog) { option ->
                    if (items.size >= 32) toast("Mỗi set có tối đa 32 bài.")
                    else {
                        items.add(itemFrom(option))
                        items.sortBy { groups.indexOf(it.snapshot().optString("category")) }
                        refresh()
                    }
                }
            }
        }
        refresh()
        val save = {
            require(name.text.toString().isNotBlank()) { "Nhập tên set." }
            require(items.any { it.snapshot().optString("category") == "MAIN" }) { "Set cần ít nhất một bài chính." }
            val dayList = dates.text.toString().split(',').map(String::trim).filter(String::isNotEmpty)
            require(dayList.all { runCatching { LocalDate.parse(it) }.isSuccess }) { "Nhập ngày theo YYYY-MM-DD." }
            val payload = fields("name" to name.text.toString().trim(), "dates" to JSONArray(dayList), "items" to JSONArray(items))
            if (existing != null) {
                model.send("$WORKOUT_PLANNING_PATH/sets/" + existing.getString("id"), "PUT", payload.put("version", existing.getInt("version")))
            } else {
                if (!copied.isNullOrBlank()) payload.put("copiedFrom", copied)
                model.send("$WORKOUT_PLANNING_PATH/sets", "POST", payload)
            }
        }
        save
    }
}

private fun ProductActivity.editItemValues(entry: JSONObject, saveItem: (JSONObject) -> Unit) {
    form("Chỉ tiêu tập", "Áp dụng") { parent ->
        val unit = unit(entry)
        val sets = input(parent, "Số hiệp", entry.optInt("sets").toString(), number)
        val target = input(parent, "Mục tiêu ($unit)", entry.optInt("target").toString(), number)
        val rest = input(parent, "Nghỉ (giây)", entry.optInt("restSeconds").toString(), number)
        val accept = {
            val count = sets.text.toString().toIntOrNull() ?: 0
            val goal = target.text.toString().toIntOrNull() ?: 0
            val pause = rest.text.toString().toIntOrNull() ?: -1
            val interval = if (unit == "giây") 5..300 else 1..100
            require(count in 1..10 && goal in interval && pause in 0..300) { "Chỉ tiêu hoặc thời gian nghỉ chưa hợp lệ." }
            saveItem(JSONObject(entry.toString()).put("sets", count).put("target", goal).put("restSeconds", pause))
        }
        accept
    }
}
