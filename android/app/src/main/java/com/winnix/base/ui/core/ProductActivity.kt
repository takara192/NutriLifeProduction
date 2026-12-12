package com.winnix.base.ui.core

import android.app.Activity
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.os.Bundle
import android.text.InputType
import android.text.method.PasswordTransformationMethod
import android.widget.*
import androidx.activity.OnBackPressedCallback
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
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.google.android.material.snackbar.Snackbar
import com.google.android.material.textfield.TextInputEditText
import com.google.android.material.textfield.TextInputLayout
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
    private val tabScreens = mutableMapOf<ProductPage, ProductScreen>()
    private var accountReturn: ProductScreen? = null
    private lateinit var backCallback: OnBackPressedCallback
    private var keyboardVisible = false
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
        systemBars.isAppearanceLightStatusBars = true
        systemBars.isAppearanceLightNavigationBars = true
        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, values ->
            val bars = values.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = values.getInsets(WindowInsetsCompat.Type.ime())
            view.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = maxOf(bars.bottom, keyboard.bottom))
            val visible = values.isVisible(WindowInsetsCompat.Type.ime())
            if (visible != keyboardVisible) {
                keyboardVisible = visible
                updateBottomBar(model.state.value.email != null)
            }
            WindowInsetsCompat.CONSUMED
        }
        setupNavigation()
        launchedCapture = savedInstanceState?.getBoolean("captureLaunched") == true
        photoDescription = savedInstanceState?.getString("photoDescription").orEmpty()
        if (savedInstanceState == null) openIntent(intent)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) { model.state.collect(::render) }
        }
    }

    private fun updateBottomBar(signedIn: Boolean) {
        binding.navigation.isVisible = signedIn && !keyboardVisible
        binding.navigationDivider.isVisible = binding.navigation.isVisible
    }

    private fun setupNavigation() {
        val navigation = binding.navigation
        val tabColors = ColorStateList(
            arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf()),
            intArrayOf(WorkoutUi.green, WorkoutUi.muted)
        )
        navigation.itemIconTintList = tabColors
        navigation.itemTextColor = tabColors
        topPages.forEach { (page, icon) ->
            navigation.menu.add(0, page.ordinal + 1, 0, page.label).icon = WorkoutUi.icon(this, icon)
        }
        navigation.setOnItemSelectedListener { item ->
            val page = topPages.keys.first { it.ordinal + 1 == item.itemId }
            val screen = tabScreens[page] ?: ProductScreen(page)
            if (model.state.value.screen != screen) model.show(screen)
            false
        }
        navigation.setOnItemReselectedListener { item ->
            val page = topPages.keys.first { it.ordinal + 1 == item.itemId }
            if (model.state.value.screen.page != page) show(page)
            else binding.body.smoothScrollTo(0, 0)
        }
        binding.account.setImageDrawable(WorkoutUi.icon(this, WorkoutUi.Icon.ACCOUNT))
        binding.notifications.setImageDrawable(WorkoutUi.icon(this, WorkoutUi.Icon.NOTIFICATIONS))
        binding.back.setImageDrawable(WorkoutUi.icon(this, WorkoutUi.Icon.BACK))
        binding.brandMark.background = WorkoutUi.surface(this, WorkoutUi.green, 11)
        binding.brandMark.setImageDrawable(WorkoutUi.icon(this, WorkoutUi.Icon.BRAND).apply { setTint(Color.WHITE) })
        binding.brand.setOnClickListener { show(ProductPage.TODAY) }
        binding.account.setOnClickListener { openAccountPage(ProductPage.ACCOUNT) }
        binding.notifications.setOnClickListener { openAccountPage(ProductPage.NOTIFICATIONS) }
        binding.back.setOnClickListener { goBack(model.state.value) }
        backCallback = object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() = goBack(model.state.value)
        }
        onBackPressedDispatcher.addCallback(this, backCallback)
    }

    private fun openAccountPage(page: ProductPage) {
        val current = model.state.value.screen
        if (current.page == page) return
        if (current.page !in accountPages) accountReturn = current
        show(page)
    }

    private fun goBack(state: ProductUiState) {
        if (state.email == null) {
            model.cancelGmailVerification()
            return
        }
        val screen = state.screen
        val destination = when (screen.page) {
            ProductPage.ACCOUNT, ProductPage.NOTIFICATIONS -> accountReturn ?: ProductScreen(ProductPage.TODAY)
            ProductPage.SESSIONS -> ProductScreen(ProductPage.ACCOUNT)
            ProductPage.RECIPE -> tabScreens[ProductPage.PLANNING]?.takeIf { it.page == ProductPage.RECIPES }
                ?: ProductScreen(ProductPage.RECIPES)
            ProductPage.WORKOUT_EXERCISE -> ProductScreen(ProductPage.WORKOUT_LIBRARY)
            ProductPage.FOODS -> ProductScreen(ProductPage.NUTRITION, screen.day)
            ProductPage.SHOPPING, ProductPage.PLAN_RECIPES, ProductPage.PLAN_DRAFT ->
                ProductScreen(ProductPage.PLANNING, screen.day)
            ProductPage.EXERCISE -> ProductScreen(ProductPage.PROGRESS, screen.day)
            ProductPage.TRAINING, ProductPage.WORKOUT_LIBRARY, ProductPage.WORKOUT_GUIDED ->
                ProductScreen(ProductPage.WORKOUT, screen.day)
            else -> ProductScreen(ProductPage.TODAY)
        }
        model.show(destination)
    }

    private fun section(page: ProductPage): ProductPage? = when (page) {
        ProductPage.FOODS -> ProductPage.NUTRITION
        ProductPage.RECIPES, ProductPage.RECIPE, ProductPage.SHOPPING, ProductPage.PLAN_RECIPES,
        ProductPage.PLAN_DRAFT -> ProductPage.PLANNING
        ProductPage.WORKOUT_GUIDED, ProductPage.TRAINING, ProductPage.WORKOUT_LIBRARY,
        ProductPage.WORKOUT_EXERCISE -> ProductPage.WORKOUT
        ProductPage.EXERCISE -> ProductPage.PROGRESS
        in topPages -> page
        else -> null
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
        binding.feedback.setTextColor(WorkoutUi.ink)
        binding.feedback.setBackgroundColor(WorkoutUi.selected)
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
            || previous.verificationChallenge != state.verificationChallenge || previous.verificationEmail != state.verificationEmail
            || (!state.loaded && state.email != null && previous.busy != state.busy)
            || previous.loaded != state.loaded
            || previous.data !== state.data || previous.result !== state.result || previous.workoutPlanDraft !== state.workoutPlanDraft
        if (!changed) return
        val sameScreen = previous?.screen == state.screen && previous.email == state.email
        val scroll = if (sameScreen) binding.body.scrollY else 0
        lastRender = state
        val signedIn = state.email != null
        binding.header.isVisible = signedIn
        binding.headerDivider.isVisible = signedIn
        updateBottomBar(signedIn)
        backCallback.isEnabled = if (signedIn) state.screen.page != ProductPage.TODAY else state.verificationChallenge != null
        content.removeAllViews()
        binding.body.post { if (lastRender === state) binding.body.scrollTo(0, scroll) }
        if (!signedIn) {
            tabScreens.clear()
            accountReturn = null
            return renderLogin()
        }
        val page = state.screen.page
        val currentSection = section(page)
        if (page in topPages || page == ProductPage.RECIPES) {
            if (currentSection != null) tabScreens[currentSection] = state.screen
        }
        val selectedSection = currentSection ?: accountReturn?.let { section(it.page) } ?: ProductPage.TODAY
        binding.navigation.menu.findItem(selectedSection.ordinal + 1).isChecked = true
        binding.back.isVisible = page !in topPages
        binding.account.isSelected = page == ProductPage.ACCOUNT
        binding.notifications.isSelected = page == ProductPage.NOTIFICATIONS
        val workout = page in workoutPages
        if (workout) {
            content.addView(WorkoutUi.text(this, "NutriMate  ›  Vận động", 13f, WorkoutUi.muted), WorkoutUi.item(this, 8))
            WorkoutUi.tabs(content, listOf(
                "Lịch tập" to { show(ProductPage.WORKOUT) },
                "Buổi tập" to { openWorkoutRun() },
                "Nhật ký" to { openWorkoutRun("JOURNAL") },
                "Tiến bộ" to { openWorkoutRun("PROGRESS") },
                "Thư viện" to { show(ProductPage.WORKOUT_LIBRARY) }
            ), if (state.screen.page in listOf(ProductPage.WORKOUT_LIBRARY, ProductPage.WORKOUT_EXERCISE)) 4 else 0)
        } else if (page !in setOf(ProductPage.RECIPE, ProductPage.PLAN_DRAFT)) {
            WorkoutUi.heading(content, page.label, 30f)
        }
        if (!state.loaded) {
            if (!state.busy) {
                val panel = card()
                title("Chưa tải được dữ liệu", panel)
                primary("Thử lại", panel) { model.show(state.screen) }
            }
            return
        }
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

    internal fun title(text: String, parent: LinearLayout = content) = WorkoutUi.heading(parent, text)

    internal fun label(text: String, parent: LinearLayout = content) {
        if (text.isBlank()) return
        parent.addView(WorkoutUi.text(this, text, color = WorkoutUi.muted), WorkoutUi.item(this))
    }

    internal fun action(text: String, parent: LinearLayout = content, click: () -> Unit) =
        workoutAction(parent, text, click = click)

    internal fun primary(text: String, parent: LinearLayout = content, click: () -> Unit) =
        workoutAction(parent, text, WorkoutUi.Action.PRIMARY, click)

    internal fun card(parent: LinearLayout = content, fill: Int = Color.WHITE) = WorkoutUi.card(parent, fill)

    internal fun workoutAction(parent: LinearLayout, caption: String,
        style: WorkoutUi.Action = WorkoutUi.Action.SECONDARY, click: () -> Unit) {
        parent.addView(WorkoutUi.button(this, caption, style) {
            if (!model.state.value.busy) safely(click)
        }, WorkoutUi.item(this))
    }

    internal fun input(parent: LinearLayout, name: String, initial: String = "", type: Int = InputType.TYPE_CLASS_TEXT): EditText {
        val isPassword = type == (InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD)
        val field = TextInputEditText(this).apply {
            inputType = type
            if (isPassword) transformationMethod = PasswordTransformationMethod.getInstance()
            setText(initial)
        }
        val shape = com.google.android.material.shape.ShapeAppearanceModel.builder()
            .setAllCornerSizes(dp(12).toFloat())
            .build()
        val wrapper = TextInputLayout(this).apply {
            hint = name
            boxBackgroundMode = TextInputLayout.BOX_BACKGROUND_OUTLINE
            shapeAppearanceModel = shape
            if (isPassword) {
                endIconMode = TextInputLayout.END_ICON_PASSWORD_TOGGLE
            }
            addView(field, LinearLayout.LayoutParams(-1, -2))
        }
        parent.addView(wrapper, WorkoutUi.item(this, 12))
        return field
    }

    internal fun form(title: String, button: String, build: (LinearLayout) -> (() -> Unit)) {
        val fields = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(22), dp(8), dp(22), dp(12)) }
        val scroll = ScrollView(this).apply { addView(fields) }
        val send = build(fields)
        val dialog = MaterialAlertDialogBuilder(this).setTitle(title).setView(scroll).setNegativeButton("Hủy", null)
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
        MaterialAlertDialogBuilder(this).setTitle(title).setItems(items.toTypedArray()) { _, position -> safely { choose(position) } }.show()
    }

    internal fun confirm(title: String, confirm: () -> Unit) {
        MaterialAlertDialogBuilder(this).setMessage(title).setNegativeButton("Hủy", null)
            .setPositiveButton("Xác nhận") { _, _ -> safely(confirm) }.show()
    }

    private fun safely(action: () -> Unit): Boolean = try {
        action()
        true
    } catch (error: IllegalArgumentException) {
        toast(error.message ?: "Kiểm tra lại dữ liệu đã nhập.")
        false
    }

    internal fun toast(text: String) {
        Snackbar.make(binding.root, text, Snackbar.LENGTH_LONG).apply {
            if (binding.navigation.isVisible) anchorView = binding.navigation
        }.show()
    }
    private fun dp(value: Int) = (resources.displayMetrics.density * value).toInt()

    companion object {
        const val OPEN_NOTIFICATIONS = "openNotifications"
        private val workoutPages = setOf(ProductPage.WORKOUT, ProductPage.WORKOUT_LIBRARY, ProductPage.WORKOUT_EXERCISE)
        private val topPages = mapOf(
            ProductPage.TODAY to WorkoutUi.Icon.HOME,
            ProductPage.NUTRITION to WorkoutUi.Icon.FOOD,
            ProductPage.PLANNING to WorkoutUi.Icon.PLAN,
            ProductPage.WORKOUT to WorkoutUi.Icon.EXERCISE,
            ProductPage.PROGRESS to WorkoutUi.Icon.PROGRESS
        )
        private val accountPages = setOf(ProductPage.ACCOUNT, ProductPage.NOTIFICATIONS, ProductPage.SESSIONS)
    }
}
