package com.winnix.base.ui.product

import android.content.Context
import android.net.Uri
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.winnix.base.data.product.ProductRepository
import com.winnix.base.data.product.ProductRequestError
import com.winnix.base.data.push.PushEnrollment
import com.winnix.base.data.workout.WorkoutRepository
import com.winnix.base.data.workout.WorkoutSessionManager
import com.winnix.base.domain.motion.ActivityTimerEvidence
import com.winnix.base.domain.motion.ActivityTimerResult
import com.winnix.base.domain.motion.MotionAnalysis
import com.winnix.base.domain.motion.MotionCaptureResult
import com.winnix.base.domain.workout.TrainingCaptureStep
import com.winnix.base.data.motion.ActivityTimerStore
import com.winnix.base.data.motion.MotionCaptureStore
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import java.time.LocalDate
import java.time.ZoneId
import javax.inject.Inject
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import org.json.JSONArray
import org.json.JSONObject

internal const val TRAINING_PATH = "/api/workout/training"
internal const val WORKOUT_PLANNING_PATH = "/api/workout/planning"
internal fun productToday(): LocalDate = LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"))
internal fun productWeek(day: LocalDate): String = day.minusDays(day.dayOfWeek.value.toLong() - 1).toString()

enum class ProductPage(val label: String) {
    TODAY("Hôm nay"), NUTRITION("Dinh dưỡng"), PLANNING("Kế hoạch"), WORKOUT("Vận động"), PROGRESS("Tiến độ"),
    ACCOUNT("Tài khoản"), NOTIFICATIONS("Thông báo"), RECIPES("Công thức"), FOODS("Thực phẩm"),
    TRAINING("Buổi tập"), SHOPPING("Danh sách mua sắm"), SESSIONS("Thiết bị đăng nhập"),
    RECIPE("Chi tiết công thức"), PLAN_RECIPES("Chọn món"), PLAN_DRAFT("Xác nhận bữa từ thực đơn"),
    EXERCISE("Lịch sử bài tập"), WORKOUT_LIBRARY("Thư viện bài tập"), WORKOUT_EXERCISE("Chi tiết bài tập"),
    WORKOUT_GUIDED("Buổi tập có hướng dẫn")
}

data class ProductScreen(val page: ProductPage, val day: LocalDate = productToday(), val item: String = "")

data class GuidedCapture(val trainingId: String, val step: TrainingCaptureStep, val scope: String)

data class ProductUiState(
    val email: String? = null,
    val verificationEmail: String? = null,
    val verificationChallenge: String? = null,
    val screen: ProductScreen = ProductScreen(ProductPage.TODAY),
    val data: JSONObject = JSONObject(),
    val loaded: Boolean = false,
    val result: JSONObject? = null,
    val browser: Uri? = null,
    val capture: GuidedCapture? = null,
    val busy: Boolean = true,
    val message: String? = null,
    val workoutPlanDraft: JSONObject? = null,
)

@HiltViewModel
class ProductViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val repository: ProductRepository,
    private val workout: WorkoutRepository,
    private val workoutSession: WorkoutSessionManager,
    private val motionStore: MotionCaptureStore,
    private val timerStore: ActivityTimerStore,
) : ViewModel() {
    private val mutable = MutableStateFlow(ProductUiState())
    val state = mutable.asStateFlow()
    private var active: Job? = null
    private var loadingScreen = false

    init { restore() }

    fun restore() = perform(replace = true) {
        repository.restore()?.let { account ->
            mutable.update { it.copy(email = account.getString("email")) }
            load(state.value.screen)
        }
    }

    fun signIn(email: String, password: String) = perform {
        val account = repository.signIn(email, password)
        mutable.update { it.copy(email = account.getString("email")) }
        load(state.value.screen)
    }

    fun registerGmail(email: String, password: String) = perform {
        val result = repository.json("/api/auth/register", "POST", fields("email" to email.trim(), "password" to password, "client" to "mobile"))
        mutable.update { it.copy(verificationEmail = email.trim(), verificationChallenge = result.getString("challenge_id"), message = result.optString("message")) }
    }

    fun requestGmailCode(email: String, password: String) = perform {
        val result = repository.json("/api/auth/email/request", "POST", fields("email" to email.trim(), "password" to password))
        mutable.update { it.copy(verificationEmail = email.trim(), verificationChallenge = result.getString("challenge_id"), message = result.optString("message")) }
    }

    fun verifyGmail(code: String) = perform {
        val current = state.value
        repository.json("/api/auth/email/verify", "POST", fields("email" to current.verificationEmail, "challenge_id" to current.verificationChallenge, "code" to code.trim()))
        mutable.update { it.copy(verificationEmail = null, verificationChallenge = null, message = "Gmail đã xác thực. Bạn có thể đăng nhập.") }
    }

    fun resendGmailCode() = perform {
        val current = state.value
        val result = repository.json("/api/auth/email/resend", "POST", fields("email" to current.verificationEmail, "challenge_id" to current.verificationChallenge))
        mutable.update { it.copy(message = result.optString("message")) }
    }

    fun cancelGmailVerification() { mutable.update { it.copy(verificationEmail = null, verificationChallenge = null, message = null) } }

    fun startGoogle() = perform {
        val url = repository.startGoogle()
        mutable.update { it.copy(browser = url) }
    }

    fun receiveBrowser() { mutable.update { it.copy(browser = null) } }

    fun finishGoogle(code: String?) = perform(replace = true) {
        if (code.isNullOrBlank()) error("Đăng nhập Google đã bị hủy hoặc không thành công.")
        val account = repository.finishGoogle(code)
        mutable.update { it.copy(email = account.getString("email")) }
        load(state.value.screen)
    }

    fun signOut() = perform {
        try {
            repository.json("/api/auth/logout", "POST")
        } catch (failure: ProductRequestError) {
            if (failure.status != 401) throw failure
        }
        repository.clearSession()
        mutable.value = ProductUiState(busy = false)
    }

    fun show(screen: ProductScreen) {
        if (state.value.email == null) {
            mutable.update { it.copy(screen = screen) }
            return
        }
        perform(replace = true, screenLoad = true) { load(screen) }
    }

    fun send(
        path: String,
        method: String,
        payload: JSONObject? = null,
        destination: ProductScreen? = state.value.screen,
        showResult: Boolean = false,
    ) = perform {
        val result = repository.json(path, method, payload)
        if (destination != null) load(destination)
        mutable.update { it.copy(result = if (showResult) result else null, message = if (showResult) null else
            result.optString("message").ifBlank { "Đã cập nhật." }) }
    }

    fun analyze(uri: Uri?, description: String) = perform {
        val result = if (uri == null) repository.json("/api/meal-analyses", "POST", JSONObject().put("description", description))
            else repository.analyzeMeal(uri, description)
        mutable.update { it.copy(result = result) }
    }

    fun setPush(enabled: Boolean) = perform {
        withContext(Dispatchers.IO) { PushEnrollment.change(context, enabled) }
        mutable.update { it.copy(message = if (enabled) "Đã bật thông báo." else "Đã tắt thông báo.") }
    }

    fun saveRecipe(id: String?, revision: Int?, fields: JSONObject, publish: Boolean) = perform {
        if (publish) {
            val preview = repository.json("/api/v1/recipe-previews", "POST", fields)
            fields.put("sourceToken", preview.getString("sourceToken"))
        }
        fields.put("state", if (publish) "ACTIVE" else "DRAFT")
        if (id == null) fields.put("requestId", java.util.UUID.randomUUID().toString())
        else fields.put("expectedRevision", revision)
        repository.json(if (id == null) "/api/v1/recipes" else "/api/v1/recipes/$id",
            if (id == null) "POST" else "PATCH", fields)
        load(ProductScreen(ProductPage.RECIPES))
        mutable.update { it.copy(message = "Đã lưu công thức.") }
    }

    fun createPlanDraft(planItem: String, revision: Int, day: LocalDate) = perform {
        val result = repository.json("/api/v1/plan-items/$planItem/meal-draft", "POST", fields(
            "expectedPlanRevision" to revision, "requestId" to java.util.UUID.randomUUID().toString()))
        load(ProductScreen(ProductPage.PLAN_DRAFT, day, result.getString("draftId")))
    }

    fun openTraining(day: String, id: String, short: Boolean = false) = perform {
        val trainingId = if (id.isNotBlank() && !short) id else repository.json("$TRAINING_PATH/sessions", "POST",
            JSONObject().put("date", day).put("short", short)).getJSONObject("data").getString("id")
        load(ProductScreen(ProductPage.TRAINING, item = trainingId))
    }

    fun workoutPlanningSettings(settings: JSONObject) = perform {
        val current = state.value.data
        val profile = current.optJSONObject("profile")
        val activePlan = current.optJSONObject("plan")
        fun split(value: JSONObject) = value.optInt("sessionsPerWeek") >= 4
        if (profile != null && activePlan?.optString("status") == "ACTIVE" &&
            profile.optString("level") == settings.optString("level") && profile.optString("goal") == settings.optString("goal") &&
            split(profile) == split(settings)) {
            repository.json("$WORKOUT_PLANNING_PATH/profile", "PUT", fields("settings" to settings, "version" to profile.getInt("version")))
            load(state.value.screen)
        } else {
            val request = fields("settings" to settings, "edits" to JSONArray())
            val proposed = repository.json("$WORKOUT_PLANNING_PATH/preview", "POST", request).getJSONObject("data")
            val draft = fields("request" to request, "preview" to proposed, "requestId" to java.util.UUID.randomUUID().toString())
            mutable.update { it.copy(workoutPlanDraft = draft) }
        }
    }

    fun editWorkoutPlan(edit: JSONObject) = perform {
        val draft = state.value.workoutPlanDraft
        if (draft == null) {
            val plan = state.value.data.getJSONObject("plan")
            repository.json("$WORKOUT_PLANNING_PATH/plans/${plan.getString("id")}", "PATCH",
                fields("version" to plan.getInt("version"), "edits" to JSONArray().put(edit)))
            load(state.value.screen)
        } else {
            val request = JSONObject(draft.getJSONObject("request").toString())
                .put("program", draft.getJSONObject("preview").getJSONObject("program"))
            request.getJSONArray("edits").put(edit)
            val proposed = repository.json("$WORKOUT_PLANNING_PATH/preview", "POST", request).getJSONObject("data")
            mutable.update { it.copy(workoutPlanDraft = fields("request" to request, "preview" to proposed,
                "requestId" to java.util.UUID.randomUUID().toString())) }
        }
    }

    fun cancelWorkoutPreview() { mutable.update { it.copy(workoutPlanDraft = null) } }

    fun startWorkoutPlan() = perform {
        val draft = state.value.workoutPlanDraft ?: return@perform
        val view = draft.getJSONObject("preview")
        val payload = JSONObject(draft.getJSONObject("request").toString())
            .put("program", view.getJSONObject("program"))
            .put("replacing", view.optJSONObject("replacing") ?: JSONObject.NULL)
            .put("profileVersion", view.opt("profileVersion") ?: JSONObject.NULL)
            .put("confirmReplace", view.optJSONObject("replacing") != null)
            .put("requestId", draft.getString("requestId"))
        repository.json("$WORKOUT_PLANNING_PATH/plans", "POST", payload)
        load(ProductScreen(ProductPage.WORKOUT))
    }

    fun workoutPlanHistory(id: String) = perform {
        val detail = repository.json("$WORKOUT_PLANNING_PATH/plans/${Uri.encode(id)}").getJSONObject("data")
        mutable.update { it.copy(result = detail) }
    }

    fun closeWorkoutPlanHistory() { mutable.update { it.copy(result = null) } }

    fun prepareCapture(id: String) = perform {
        val session = workoutSession.session.value ?: error("Hãy đăng nhập lại.")
        val step = workout.trainingCapture(session, id)
        val scope = workout.context(session).storageScope
        mutable.update { it.copy(capture = GuidedCapture(id, step, scope)) }
    }

    fun receiveCapture() { mutable.update { it.copy(capture = null) } }

    fun saveCapture(capture: GuidedCapture, payload: String) = perform {
        val session = workoutSession.session.value ?: error("Hãy đăng nhập lại.")
        check(workout.context(session).storageScope == capture.scope) { "Tài khoản đã thay đổi." }
        val body = buildJsonObject {
            put("mode", JsonPrimitive(capture.step.mode))
            if (capture.step.mode == "CAMERA") {
                val result = Json.decodeFromString<MotionCaptureResult>(payload)
                put("analysis", Json.encodeToJsonElement(MotionAnalysis.serializer(), result.analysis))
                put("reps", JsonPrimitive(result.confirmedReps))
            } else {
                val result = Json.decodeFromString<ActivityTimerResult>(payload)
                put("timer", Json.encodeToJsonElement(ActivityTimerEvidence.serializer(), result.timer))
                put("seconds", JsonPrimitive(result.confirmedSeconds))
            }
        }
        workout.saveTrainingStep(session, capture.trainingId, capture.step.index, body)
        if (capture.step.mode == "CAMERA") motionStore.clear(capture.scope, capture.step.captureId)
        else timerStore.clear(capture.scope, capture.step.captureId)
        load(ProductScreen(ProductPage.TRAINING, item = capture.trainingId))
    }

    private suspend fun load(screen: ProductScreen) {
        mutable.update {
            if (it.screen == screen) it
            else it.copy(screen = screen, data = JSONObject(), loaded = false, result = null, workoutPlanDraft = null)
        }
        val day = screen.day
        val week = productWeek(day)
        val data = when (screen.page) {
            ProductPage.TODAY -> JSONObject()
                .put("diary", repository.json("/api/diary?date=$day").getJSONObject("data"))
                .put("plans", repository.json("/api/v1/weekly-plans?week=$week"))
                .put("workout", repository.json("/api/workout/execution/today").getJSONObject("data"))
            ProductPage.NUTRITION -> repository.json("/api/diary?date=$day").getJSONObject("data")
            ProductPage.PLANNING -> repository.json("/api/v1/weekly-plans?week=$week")
            ProductPage.WORKOUT -> repository.json("$WORKOUT_PLANNING_PATH?week=$week").getJSONObject("data")
                .put("catalog", repository.json("/api/workout/library/exercises").getJSONArray("data"))
            ProductPage.WORKOUT_GUIDED -> repository.json("$TRAINING_PATH?weekStart=$week").getJSONObject("data")
            ProductPage.WORKOUT_LIBRARY -> JSONObject().put("items", repository.json("/api/workout/library/exercises").getJSONArray("data"))
            ProductPage.WORKOUT_EXERCISE -> repository.json("/api/workout/library/exercises/${Uri.encode(screen.item)}").getJSONObject("data")
            ProductPage.PROGRESS -> loadProgress(week)
            ProductPage.EXERCISE -> repository.json("/api/workout/progress/exercises/${Uri.encode(screen.item)}?weekStart=$week")
                .getJSONObject("data")
            ProductPage.ACCOUNT -> repository.json("/api/profile").put("goals", repository.list("/api/goals/history"))
                .put("reminders", repository.list("/api/reminders"))
            ProductPage.NOTIFICATIONS -> repository.json("/api/notifications")
            ProductPage.RECIPES -> repository.json("/api/v1/recipes?pageSize=50&q=${Uri.encode(screen.item)}")
                .put("foods", repository.json("/api/v1/recipe-foods?q=").optJSONArray("items"))
            ProductPage.RECIPE -> repository.json("/api/v1/recipes/${screen.item}")
                .put("foods", repository.json("/api/v1/recipe-foods?q=").optJSONArray("items"))
            ProductPage.PLAN_RECIPES -> repository.json("/api/v1/weekly-plan-recipes?date=$day&mealType=${Uri.encode(screen.item)}")
                .put("plan", repository.json("/api/v1/weekly-plans?week=$week").optJSONObject("plan"))
            ProductPage.PLAN_DRAFT -> repository.json("/api/v1/nutrition-plan-drafts/${screen.item}")
            ProductPage.FOODS -> repository.json("/api/foods?q=${Uri.encode(screen.item)}")
            ProductPage.TRAINING -> repository.json("$TRAINING_PATH/sessions/${screen.item}").getJSONObject("data")
            ProductPage.SHOPPING -> repository.json("/api/v1/weekly-plans/${screen.item}/shopping-list")
            ProductPage.SESSIONS -> JSONObject().put("items", repository.list("/api/auth/sessions"))
        }
        mutable.update { it.copy(data = data, loaded = true, result = null, workoutPlanDraft = null) }
    }

    private suspend fun loadProgress(week: String): JSONObject = coroutineScope {
        val report = async { repository.json("/api/workout/reports/workouts/weekly?weekStart=$week").getJSONObject("data") }
        val exercises = async { repository.json("/api/workout/exercise-types").getJSONArray("data") }
        val start = LocalDate.parse(week)
        val nutrition = (0L..6L).map { offset ->
            async {
                val day = start.plusDays(offset)
                val diary = repository.json("/api/diary?date=$day").getJSONObject("data")
                fields("date" to day.toString(), "meals" to diary.objects("meals").size,
                    "calories" to diary.optJSONObject("summary")?.opt("calories"))
            }
        }
        report.await().put("exercises", exercises.await()).put("nutrition", JSONArray(nutrition.awaitAll()))
    }

    private fun perform(replace: Boolean = false, screenLoad: Boolean = false, run: suspend () -> Unit) {
        if (active?.isActive == true && (!replace || (screenLoad && !loadingScreen))) return
        if (replace) active?.cancel()
        loadingScreen = screenLoad
        active = viewModelScope.launch {
            mutable.update { it.copy(busy = true, message = null) }
            try {
                run()
            } catch (failure: CancellationException) {
                throw failure
            } catch (failure: Exception) {
                if (failure is ProductRequestError && failure.status == 401 && state.value.email != null) {
                    repository.clearSession()
                    mutable.value = ProductUiState(message = "Phiên đã hết hạn. Hãy đăng nhập lại.")
                } else {
                    val message = when (failure) {
                        is java.net.SocketException, is java.net.SocketTimeoutException, is java.net.UnknownHostException ->
                            "Chưa kết nối được với NutriMate. Kiểm tra mạng rồi thử lại."
                        else -> failure.message ?: "Chưa thực hiện được yêu cầu."
                    }
                    mutable.update { it.copy(message = message) }
                }
            } finally {
                if (kotlin.coroutines.coroutineContext[kotlinx.coroutines.Job]?.isActive == true) {
                    mutable.update { it.copy(busy = false) }
                }
            }
        }
    }
}

internal fun JSONObject.objects(key: String): List<JSONObject> = (optJSONArray(key) ?: JSONArray()).objects()
internal fun JSONArray.objects(): List<JSONObject> = (0 until length()).mapNotNull(::optJSONObject)
