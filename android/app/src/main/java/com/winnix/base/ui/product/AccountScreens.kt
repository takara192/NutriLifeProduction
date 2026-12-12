package com.winnix.base.ui.product

import android.text.InputType
import com.winnix.base.ui.core.ProductActivity
import org.json.JSONArray
import org.json.JSONObject

private val emailInput = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS
private val passwordInput = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD

internal fun fields(vararg entries: Pair<String, Any?>) = JSONObject().apply {
    for ((key, value) in entries) put(key, value ?: JSONObject.NULL)
}

internal fun JSONObject?.field(name: String, fallback: String = ""): String =
    if (this == null || isNull(name)) fallback else optString(name, fallback)

internal fun ProductActivity.renderLogin() {
    val pending = model.state.value
    if (pending.verificationChallenge != null) {
        title("Xác thực Gmail")
        val verification = card()
        label(pending.verificationEmail.orEmpty(), verification)
        label("Nhập mã 6 chữ số từ Gmail. Mã có hiệu lực 10 phút; kiểm tra cả thư rác.", verification)
        val code = input(verification, "Mã xác thực", type = InputType.TYPE_CLASS_NUMBER)
        primary("Xác thực Gmail", verification) { model.verifyGmail(code.text.toString()) }
        action("Gửi lại mã (cách nhau ít nhất 60 giây)", verification) { model.resendGmailCode() }
        action("Quay về đăng nhập") { model.cancelGmailVerification() }
        return
    }
    WorkoutUi.heading(content, "NutriMate", 36f).setTextColor(WorkoutUi.green)
    label("Dinh dưỡng và vận động hằng ngày")
    val signIn = card()
    title("Đăng nhập", signIn)
    val email = input(signIn, "Email", type = emailInput)
    val password = input(signIn, "Mật khẩu", type = passwordInput)
    primary("Đăng nhập", signIn) { model.signIn(email.text.toString().trim(), password.text.toString()) }
    action("Đăng nhập bằng Google", signIn) { model.startGoogle() }
    action("Tạo tài khoản", signIn) {
        form("Tạo tài khoản", "Đăng ký") { layout ->
            val address = input(layout, "Gmail (@gmail.com)", email.text.toString(), emailInput)
            val secret = input(layout, "Mật khẩu", type = passwordInput)
            val send = { model.registerGmail(address.text.toString().trim(), secret.text.toString()) }
            send
        }
    }
    val access = card()
    title("Hỗ trợ đăng nhập", access)
    action("Nhận mã xác thực Gmail", access) { model.requestGmailCode(email.text.toString().trim(), password.text.toString()) }
    action("Quên mật khẩu", access) {
        form("Quên mật khẩu", "Gửi email") { layout ->
            val address = input(layout, "Email", email.text.toString(), emailInput)
            ({ model.send("/api/auth/password/reset/request", "POST", fields("email" to address.text.toString()), destination = null) })
        }
    }
    action("Nhập mã đặt lại mật khẩu", access) {
        form("Đặt lại mật khẩu", "Lưu mật khẩu mới") { layout ->
            val code = input(layout, "Mã đặt lại")
            val secret = input(layout, "Mật khẩu mới", type = passwordInput)
            ({ model.send("/api/auth/password/reset/confirm", "POST", fields("token" to code.text.toString().trim(),
                "new_password" to secret.text.toString()), destination = null) })
        }
    }
    action("Khôi phục phiên", access) { model.restore() }
    action("Mở buổi tập đã tải trên máy") { openWorkoutRun() }
}

internal fun ProductActivity.renderAccount(state: ProductUiState) {
    val profile = state.data
    val identity = card(fill = WorkoutUi.selected)
    title(profile.field("name", "Hồ sơ chưa có tên"), identity)
    label(state.email.orEmpty(), identity)
    primary("Chỉnh hồ sơ", identity) {
        form("Hồ sơ", "Lưu") { layout ->
            val name = input(layout, "Họ tên", profile.field("name"))
            val birth = input(layout, "Ngày sinh (YYYY-MM-DD)", profile.field("birth_date"))
            val height = input(layout, "Chiều cao (cm)", profile.field("height_cm"))
            val weight = input(layout, "Cân nặng (kg)", profile.field("weight_kg"))
            val activity = input(layout, "Mức vận động (sedentary, light, moderate, high, very_high)", profile.field("activity_level"))
            val preferences = input(layout, "Sở thích (phân cách bằng dấu phẩy)", profile.optJSONArray("dietary_preferences").words())
            val allergies = input(layout, "Dị ứng (phân cách bằng dấu phẩy)", profile.optJSONArray("allergies").words())
            ({ model.send("/api/profile", "PUT", fields("name" to name.value().ifBlank { null },
                "birth_date" to birth.value().ifBlank { null }, "height_cm" to height.value().decimalOrNull(),
                "weight_kg" to weight.value().decimalOrNull(), "activity_level" to activity.value().ifBlank { null },
                "dietary_preferences" to preferences.value().words(), "allergies" to allergies.value().words())) })
        }
    }
    val goals = card()
    title("Mục tiêu dinh dưỡng", goals)
    profile.objects("goals").forEach { goal -> label("${goal.field("effective_date")} · ${goal.field("calories_target")} kcal", goals) }
    primary("Đặt mục tiêu theo ngày", goals) {
        form("Mục tiêu dinh dưỡng", "Lưu") { layout ->
            val date = input(layout, "Ngày áp dụng", productToday().toString())
            val calories = input(layout, "Năng lượng (kcal)")
            val protein = input(layout, "Đạm (g)")
            val carbs = input(layout, "Carb (g)")
            val fat = input(layout, "Chất béo (g)")
            ({ model.send("/api/goals", "POST", fields("effective_date" to date.value(),
                "calories_target" to calories.value().integer(), "protein_g" to protein.value().decimalOrNull(),
                "carbs_g" to carbs.value().decimalOrNull(), "fat_g" to fat.value().decimalOrNull())) })
        }
    }
    action("Gợi ý lịch theo mô tả", goals) {
        form("Gợi ý lịch", "Tạo bản nháp") { layout ->
            val description = input(layout, "Ví dụ: Tôi tập 3 buổi, rảnh thứ Hai, Tư và Sáu lúc 18:00")
            ({ model.send("/api/goals/ai/draft", "POST", fields("text" to description.value()), showResult = true) })
        }
    }
    state.result?.let { suggestion ->
        val schedule = suggestion.optJSONObject("draft")
        if (schedule == null) label(suggestion.field("question", suggestion.field("message")), goals)
        else {
            label("${schedule.field("sessions_per_week")} buổi mỗi tuần", goals)
            label(schedule.optJSONArray("free_days").words() + " · " + schedule.optJSONArray("reminder_times").words(), goals)
            action("Xác nhận mục tiêu và lịch", goals) {
                form("Xác nhận lịch", "Lưu") { layout ->
                    val date = input(layout, "Ngày áp dụng", productToday().toString())
                    val calories = input(layout, "Mục tiêu năng lượng (kcal)")
                    ({ model.send("/api/goals/ai/confirm", "POST", fields("draft_id" to suggestion.getString("draft_id"),
                        "effective_date" to date.value(), "calories_target" to calories.value().integer())) })
                }
            }
        }
    }
    val reminders = card()
    title("Lịch nhắc", reminders)
    profile.objects("reminders").forEach { reminder ->
        val path = "/api/reminders/${reminder.getString("id")}"
        action("${reminder.field("type")} · ${reminder.field("cron_pattern")}", reminders) {
            choose("Quản lý lịch nhắc", listOf("Chỉnh lịch", "Bật hoặc tắt", "Xóa")) { option ->
                when (option) {
                    0 -> reminderForm(reminder)
                    1 -> model.send(path, "PATCH", fields("is_active" to !reminder.optBoolean("is_active")))
                    else -> confirm("Xóa lịch nhắc này?") { model.send(path, "DELETE") }
                }
            }
        }
    }
    action("Tạo lịch nhắc", reminders) { reminderForm(null) }
    action("Hộp thư thông báo", reminders) { show(ProductPage.NOTIFICATIONS) }
    action("Bật thông báo trên thiết bị", reminders) { enablePush() }
    action("Tắt thông báo trên thiết bị", reminders) { model.setPush(false) }
    val security = card()
    title("Bảo mật", security)
    action("Thiết bị đăng nhập", security) { show(ProductPage.SESSIONS) }
    action("Đổi mật khẩu", security) {
        form("Đổi mật khẩu", "Lưu") { layout ->
            val current = input(layout, "Mật khẩu hiện tại", type = passwordInput)
            val next = input(layout, "Mật khẩu mới", type = passwordInput)
            ({ model.send("/api/auth/password/change", "POST", fields("current_password" to current.text.toString(),
                "new_password" to next.text.toString())) })
        }
    }
    action("Đăng xuất", security) { confirm("Đăng xuất khỏi thiết bị này?") { model.signOut() } }
}

private fun ProductActivity.reminderForm(existing: JSONObject?) {
    val types = listOf("meal_log", "workout", "meal_plan")
    choose("Loại lịch nhắc", listOf("Ghi bữa ăn", "Vận động", "Lập thực đơn")) { index ->
        form("Lịch nhắc", "Lưu") { layout ->
            val pattern = input(layout, "Lịch cron (ví dụ 0 18 * * *)", existing.field("cron_pattern", "0 18 * * *"))
            ({ model.send(if (existing == null) "/api/reminders" else "/api/reminders/${existing.getString("id")}",
                if (existing == null) "POST" else "PATCH", fields("type" to types[index], "cron_pattern" to pattern.value())) })
        }
    }
}

internal fun ProductActivity.renderNotifications(state: ProductUiState) {
    val entries = state.data.objects("items")
    if (entries.isEmpty()) label("Chưa có thông báo.")
    for (notice in entries) {
        label("${notice.field("reminder_type", "Lịch nhắc")} · ${notice.field("scheduled_at")}")
        if (notice.isNull("read_at")) action("Đánh dấu đã đọc") {
            model.send("/api/notifications/${notice.getString("id")}/read", "PATCH")
        }
    }
}

internal fun ProductActivity.renderSessions(state: ProductUiState) {
    for (session in state.data.objects("items")) {
        label("${session.field("device", session.field("client"))} · ${session.field("last_seen")}")
        if (!session.optBoolean("current")) action("Thu hồi phiên") {
            confirm("Thu hồi phiên đăng nhập này?") { model.send("/api/auth/sessions/${session.getString("id")}", "DELETE") }
        }
    }
}

internal fun android.widget.EditText.value() = text.toString().trim()
internal fun String.integer(): Int = requireNotNull(toIntOrNull()) { "Hãy nhập số nguyên hợp lệ." }
internal fun String.decimal(): Double = requireNotNull(replace(',', '.').toDoubleOrNull()?.takeIf(Double::isFinite)) { "Hãy nhập số hợp lệ." }
internal fun String.decimalOrNull(): Double? = if (isBlank()) null else decimal()
private fun String.words(): JSONArray = JSONArray(split(',').map(String::trim).filter(String::isNotBlank))
private fun JSONArray?.words(): String = if (this == null) "" else (0 until length()).joinToString(", ") { optString(it) }
