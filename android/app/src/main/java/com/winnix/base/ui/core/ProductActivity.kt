package com.winnix.base.ui.core

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.text.InputType
import android.widget.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import androidx.core.view.updatePadding
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.winnix.base.R
import com.winnix.base.databinding.ActivityProductBinding
import com.winnix.base.ui.health.HealthConnectActivity
import com.winnix.base.ui.motion.ActivityTimerActivity
import com.winnix.base.ui.motion.MotionCaptureActivity
import com.winnix.base.ui.product.*
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch

@AndroidEntryPoint
class ProductActivity : AppCompatActivity() {
    private lateinit var binding: ActivityProductBinding
    internal val model: ProductViewModel by viewModels()
    internal val content: LinearLayout get() = binding.content
    private var lastRender: ProductUiState? = null
    private var defaultLightStatusBar = false
    private var defaultLightNavigationBar = false
    private var launchedCapture = false
    private var photoDescription = ""
    private val workoutRun = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val current = model.state.value
        if (current.email != null && current.screen.page in listOf(ProductPage.TODAY, ProductPage.WORKOUT, ProductPage.PROGRESS)) {
            model.show(current.screen)
        }
    }
    internal fun launchWorkoutRun(intent: Intent) = workoutRun.launch(intent)
    private val camera = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val capture = model.state.value.capture
        model.receiveCapture()
        launchedCapture = false
        if (capture != null && result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringExtra(MotionCaptureActivity.RESULT)?.let { model.saveCapture(capture, it) }
        }
    }
    private val pickPhoto = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri != null) model.analyze(uri, photoDescription)
    }
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) model.setPush(true)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityProductBinding.inflate(layoutInflater)
        setContentView(binding.root)
        val systemBars = androidx.core.view.WindowCompat.getInsetsController(window, binding.root)
        defaultLightStatusBar = systemBars.isAppearanceLightStatusBars
        defaultLightNavigationBar = systemBars.isAppearanceLightNavigationBars
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, values ->
            val bars = values.getInsets(WindowInsetsCompat.Type.systemBars())
            view.updatePadding(top = bars.top, bottom = bars.bottom)
            values
        }
        launchedCapture = savedInstanceState?.getBoolean("captureLaunched") == true
        photoDescription = savedInstanceState?.getString("photoDescription").orEmpty()
        if (savedInstanceState == null) openIntent(intent)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) { model.state.collect(::render) }
        }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putBoolean("captureLaunched", launchedCapture)
        outState.putString("photoDescription", photoDescription)
        super.onSaveInstanceState(outState)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        openIntent(intent)
    }

    private fun openIntent(intent: Intent) {
        val suggested = intent.getStringExtra("workoutPlanLevel")
        if (suggested in listOf("BEGINNER", "MEDIUM", "ADVANCED")) show(ProductPage.WORKOUT, suggested.orEmpty())
        if (intent.getBooleanExtra(OPEN_NOTIFICATIONS, false)) show(ProductPage.NOTIFICATIONS)
        intent.data?.takeIf { it.scheme == "nutrimate" && it.host == "oauth" && it.path == "/google" }
            ?.let { model.finishGoogle(it.getQueryParameter("code")) }
    }

    private fun render(state: ProductUiState) {
        binding.progress.isVisible = state.busy
        binding.feedback.text = state.message
        binding.feedback.isVisible = !state.message.isNullOrBlank()
        state.browser?.let { url ->
            model.receiveBrowser()
            try {
                startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (_: android.content.ActivityNotFoundException) {
                toast("Thiết bị chưa có trình duyệt để đăng nhập Google.")
            }
        }
        if (!state.busy && state.capture != null && !launchedCapture) openCapture(state.capture)
        val previous = lastRender
        val changed = previous == null || previous.email != state.email || previous.screen != state.screen
            || previous.data !== state.data || previous.result !== state.result || previous.workoutPlanDraft !== state.workoutPlanDraft
        if (!changed) return
        lastRender = state
        binding.navigationBar.isVisible = state.email != null
        binding.navigation.removeAllViews()
        content.removeAllViews()
        val workout = state.email != null && state.screen.page in workoutPages
        val systemBars = androidx.core.view.WindowCompat.getInsetsController(window, binding.root)
        systemBars.isAppearanceLightStatusBars = workout || defaultLightStatusBar
        systemBars.isAppearanceLightNavigationBars = workout || defaultLightNavigationBar
        binding.root.setBackgroundColor(if (workout) WorkoutUi.canvas else android.graphics.Color.TRANSPARENT)
        binding.navigationBar.setBackgroundColor(if (workout) android.graphics.Color.WHITE else android.graphics.Color.TRANSPARENT)
        if (state.email == null) return renderLogin()
        for (page in topPages) {
            val tab = if (workout) {
                WorkoutUi.button(this, page.label,
                    if (page == ProductPage.WORKOUT) WorkoutUi.Action.SELECTED else WorkoutUi.Action.TAB) { show(page) }
            } else Button(this).apply {
                text = page.label
                isSelected = state.screen.page == page
                setOnClickListener { show(page) }
            }
            binding.navigation.addView(tab)
        }
        if (workout) {
            content.addView(WorkoutUi.text(this, "NutriMate  ›  Vận động", 13f, WorkoutUi.muted), WorkoutUi.item(this, 8))
            WorkoutUi.tabs(content, listOf(
                "Lịch tập" to { show(ProductPage.WORKOUT) },
                "Buổi tập" to { openWorkoutRun() },
                "Nhật ký" to { openWorkoutRun("JOURNAL") },
                "Tiến bộ" to { openWorkoutRun("PROGRESS") },
                "Thư viện" to { show(ProductPage.WORKOUT_LIBRARY) }
            ), if (state.screen.page in listOf(ProductPage.WORKOUT_LIBRARY, ProductPage.WORKOUT_EXERCISE)) 4 else 0)
        } else title(state.screen.page.label)
        when (state.screen.page) {
            ProductPage.TODAY -> renderToday(state)
            ProductPage.NUTRITION -> renderNutrition(state)
            ProductPage.FOODS -> renderFoods(state)
            ProductPage.PLANNING -> renderPlanning(state)
            ProductPage.RECIPES -> renderRecipes(state)
            ProductPage.RECIPE -> renderRecipe(state)
            ProductPage.PLAN_RECIPES -> renderPlanRecipes(state)
            ProductPage.PLAN_DRAFT -> renderPlanDraft(state)
            ProductPage.SHOPPING -> renderShopping(state)
            ProductPage.WORKOUT -> renderWorkoutPlanning(state)
            ProductPage.WORKOUT_GUIDED -> renderWorkout(state)
            ProductPage.WORKOUT_LIBRARY -> renderWorkoutLibrary(state)
            ProductPage.WORKOUT_EXERCISE -> renderWorkoutExercise(state)
            ProductPage.TRAINING -> renderTraining(state)
            ProductPage.PROGRESS -> renderProgress(state)
            ProductPage.EXERCISE -> renderExerciseHistory(state)
            ProductPage.ACCOUNT -> renderAccount(state)
            ProductPage.NOTIFICATIONS -> renderNotifications(state)
            ProductPage.SESSIONS -> renderSessions(state)
        }
    }

    private fun openCapture(capture: GuidedCapture) {
        val step = capture.step
        val intent = if (step.mode == "CAMERA") Intent(this, MotionCaptureActivity::class.java)
            .putExtra(MotionCaptureActivity.GUIDED_REPS, requireNotNull(step.targetReps))
        else Intent(this, ActivityTimerActivity::class.java)
            .putExtra(ActivityTimerActivity.GUIDED_SECONDS, requireNotNull(step.targetSeconds))
        intent.putExtra(MotionCaptureActivity.EXERCISE, step.exerciseCode)
            .putExtra(MotionCaptureActivity.CAPTURE, step.captureId)
            .putExtra(MotionCaptureActivity.OWNER, capture.scope)
        launchedCapture = true
        camera.launch(intent)
    }

    internal fun choosePhoto(description: String) {
        photoDescription = description
        pickPhoto.launch("image/*")
    }

    internal fun enablePush() {
        if (android.os.Build.VERSION.SDK_INT >= 33 && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
            != android.content.pm.PackageManager.PERMISSION_GRANTED) permission.launch(android.Manifest.permission.POST_NOTIFICATIONS)
        else model.setPush(true)
    }

    internal fun openHealth() = startActivity(Intent(this, HealthConnectActivity::class.java))

    internal fun openJournal(coach: Boolean = false, workoutId: String? = null) = startActivity(Intent(this, MainActivity::class.java)
        .putExtra(MainActivity.OPEN_WORKOUT, true).putExtra(MainActivity.OPEN_COACH, coach)
        .putExtra(MainActivity.OPEN_WORKOUT_ID, workoutId))

    internal fun openWeeklyNative() = startActivity(Intent(this, MainActivity::class.java)
        .putExtra(MainActivity.OPEN_WEEK, true))

    internal fun show(page: ProductPage, item: String = "") = model.show(ProductScreen(page, item = item))

    internal fun title(text: String) {
        content.addView(TextView(this).apply {
            this.text = text
            textSize = 25f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        })
    }

    internal fun label(text: String) {
        content.addView(TextView(this).apply { this.text = text; textSize = 16f; setPadding(0, dp(6), 0, dp(6)) })
    }

    internal fun action(text: String, click: () -> Unit) {
        content.addView(Button(this).apply {
            this.text = text
            isAllCaps = false
            setOnClickListener { if (!model.state.value.busy) safely(click) }
        })
    }

    internal fun workoutAction(parent: LinearLayout, caption: String,
        style: WorkoutUi.Action = WorkoutUi.Action.SECONDARY, click: () -> Unit) {
        parent.addView(WorkoutUi.button(this, caption, style) {
            if (!model.state.value.busy) safely(click)
        }, WorkoutUi.item(this))
    }

    internal fun input(parent: LinearLayout, name: String, initial: String = "", type: Int = InputType.TYPE_CLASS_TEXT): EditText {
        val field = EditText(this).apply { hint = name; inputType = type; setText(initial) }
        parent.addView(TextView(this).apply { text = name })
        parent.addView(field)
        return field
    }

    internal fun form(title: String, button: String, build: (LinearLayout) -> (() -> Unit)) {
        val fields = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(22), dp(8), dp(22), dp(12)) }
        val scroll = ScrollView(this).apply { addView(fields) }
        val send = build(fields)
        val dialog = AlertDialog.Builder(this).setTitle(title).setView(scroll).setNegativeButton("Hủy", null)
            .setPositiveButton(button, null).create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                if (safely(send)) dialog.dismiss()
            }
        }
        dialog.show()
    }

    internal fun choose(title: String, items: List<String>, choose: (Int) -> Unit) {
        if (items.isEmpty()) return toast("Chưa có mục nào.")
        AlertDialog.Builder(this).setTitle(title).setItems(items.toTypedArray()) { _, position -> safely { choose(position) } }.show()
    }

    internal fun confirm(title: String, confirm: () -> Unit) {
        AlertDialog.Builder(this).setMessage(title).setNegativeButton("Hủy", null)
            .setPositiveButton("Xác nhận") { _, _ -> safely(confirm) }.show()
    }

    private fun safely(action: () -> Unit): Boolean = try {
        action()
        true
    } catch (error: IllegalArgumentException) {
        toast(error.message ?: "Kiểm tra lại dữ liệu đã nhập.")
        false
    }

    internal fun toast(text: String) { Toast.makeText(this, text, Toast.LENGTH_LONG).show() }
    private fun dp(value: Int) = (resources.displayMetrics.density * value).toInt()

    companion object {
        const val OPEN_NOTIFICATIONS = "openNotifications"
        private val workoutPages = setOf(ProductPage.WORKOUT, ProductPage.WORKOUT_LIBRARY, ProductPage.WORKOUT_EXERCISE)
        private val topPages = listOf(ProductPage.TODAY, ProductPage.NUTRITION, ProductPage.PLANNING,
            ProductPage.WORKOUT, ProductPage.PROGRESS, ProductPage.ACCOUNT)
    }
}
