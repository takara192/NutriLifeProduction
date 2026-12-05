package com.winnix.base.ui.product

import android.Manifest
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Bundle
import android.content.res.ColorStateList
import android.view.Gravity
import androidx.core.view.isVisible
import com.winnix.base.ui.product.WorkoutUi.dp
import com.winnix.base.ui.product.WorkoutUi.Action.PRIMARY
import com.winnix.base.ui.product.WorkoutUi.Action.SECONDARY
import android.os.SystemClock
import android.text.InputType
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.*
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import com.winnix.base.BuildConfig
import com.winnix.base.data.product.ProductRepository
import com.winnix.base.data.product.ProductRequestError
import com.winnix.base.ui.motion.MotionAudio
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.security.MessageDigest
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID
import javax.inject.Inject

private const val endpoint = "/api/workout/execution"
private fun id() = UUID.randomUUID().toString()
private fun JSONArray.rows() = (0 until length()).mapNotNull(::optJSONObject)
private fun day() = LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh")).toString()
private fun JSONObject.child(name: String) = optJSONObject(name) ?: JSONObject()
private fun JSONObject.rows(name: String) = optJSONArray(name)?.rows().orEmpty()

@AndroidEntryPoint
class WorkoutExecutionActivity : AppCompatActivity() {
    @Inject lateinit var repository: ProductRepository
    private lateinit var root: LinearLayout
    private lateinit var layout: LinearLayout
    private lateinit var notice: TextView
    private lateinit var audio: MotionAudio
    private val storage by lazy { getSharedPreferences("workout_execution", MODE_PRIVATE) }
    private var scope = ""
    private val device by lazy { storage.getString("device", null) ?: id().also { storage.edit().putString("device", it).apply() } }
    private val startId = id()
    private var run: JSONObject? = null
    private var phaseJob: Job? = null
    private var syncing = false
    private var clockStart: Long? = null
    private var secondsSaved = 0
    private var camera: WorkoutRunCamera? = null
    private var video: VideoView? = null
    private var active = false
    private var useAI = true
    private var period = "WEEK"
    private var filterDate = day()
    private val journalFilter = linkedMapOf<String, String>()
    private var chosen = mutableListOf<JSONObject>()
    private var continuation: (() -> Unit)? = null
    private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        val action = continuation
        continuation = null
        if (granted) action?.invoke() else normal("Chưa cấp quyền camera. Đã chuyển sang Thông thường.")
    }
    private val requested by lazy { intent.getStringExtra("source")?.let(::JSONObject) }
    private val mode by lazy { intent.getStringExtra("mode") ?: "RUN" }
    private val key get() = "session:" + scope
    private val queueKey get() = "queue:" + scope
    private val preparationKey get() = "preparations:" + scope
    private val offlineSyncKey get() = "offline-sync:" + scope
    private val connectivity get() = getSystemService(ConnectivityManager::class.java)
    private val connectionWatcher = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = runOnUiThread {
            if (scope.isNotEmpty() && mode == "RUN" && !active && (outbox.length() > 0 || run?.has("preparationId") == true)) {
                request {
                    try { flush(); prepare() }
                    catch (error: ProductRequestError) { if (error.status == 409) syncConflict() else throw error }
                }
            }
        }
    }
    private val outbox get() = JSONArray(storage.getString(queueKey, "[]"))
    private val state get() = run?.child("state") ?: JSONObject()
    private val steps get() = run?.child("snapshot")?.rows("steps").orEmpty()
    private val cursor get() = state.optInt("cursor")
    private val step get() = steps.getOrNull(cursor)
    private val controls get() = run?.optString("device") == device

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        audio = MotionAudio(this)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val scroll = ScrollView(this).apply {
            setBackgroundColor(WorkoutUi.canvas)
            isFillViewport = true
        }
        root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        scroll.addView(root)
        setContentView(scroll)
        androidx.core.view.WindowCompat.getInsetsController(window, scroll).apply {
            isAppearanceLightStatusBars = true
            isAppearanceLightNavigationBars = true
        }
        ViewCompat.setOnApplyWindowInsetsListener(scroll) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(dp(20) + safe.left, dp(12) + safe.top, dp(20) + safe.right, dp(12) + safe.bottom)
            insets
        }
        val token = repository.savedToken()
        if (token == null) { frame("Vận động"); showError("Hãy đăng nhập trước."); return }
        scope = MessageDigest.getInstance("SHA-256").digest((BuildConfig.BASE_URL + token).toByteArray())
            .joinToString("") { "%02x".format(it) }
        frame("Vận động")
        request {
            when (mode) {
                "JOURNAL" -> journal()
                "PROGRESS" -> progress()
                else -> restore()
            }
        }
    }

    override fun onStart() {
        super.onStart()
        connectivity.registerDefaultNetworkCallback(connectionWatcher)
    }
    override fun onStop() {
        runCatching { connectivity.unregisterNetworkCallback(connectionWatcher) }
        if (active) {
            stopClock()
            stopMedia()
            active = false
            if (!isFinishing && run != null) prepare()
        }
        audio.stop()
        super.onStop()
    }
    override fun onDestroy() { stopMedia(); audio.close(); super.onDestroy() }

    private fun frame(title: String) {
        stopMedia()
        root.removeAllViews()
        root.addView(WorkoutUi.text(this, "NutriMate  ›  Vận động", 13f, WorkoutUi.muted), WorkoutUi.item(this))
        WorkoutUi.heading(root, title, 30f)
        notice = WorkoutUi.text(this, "", color = WorkoutUi.ink).apply {
            background = WorkoutUi.surface(context, WorkoutUi.selected, 10)
            setPadding(dp(12), dp(8), dp(12), dp(8))
            isVisible = false
            accessibilityLiveRegion = android.view.View.ACCESSIBILITY_LIVE_REGION_POLITE
        }
        root.addView(notice, WorkoutUi.item(this))
        layout = WorkoutUi.card(root)
    }

    private fun text(value: String, size: Float = 16f): TextView =
        WorkoutUi.text(this, value, size, bold = size >= 18f).also {
            if (size >= 30f) {
                it.gravity = Gravity.CENTER
                it.setTextColor(WorkoutUi.green)
                it.background = WorkoutUi.surface(this, WorkoutUi.selected, 12)
                it.setPadding(dp(8), dp(12), dp(8), dp(12))
            }
            layout.addView(it, WorkoutUi.item(this))
        }

    private fun button(value: String, style: WorkoutUi.Action = SECONDARY, action: () -> Unit) =
        WorkoutUi.button(this, value, style, action).also { layout.addView(it, WorkoutUi.item(this)) }

    private fun check(value: String, initial: Boolean) = CheckBox(this).also {
        it.text = value
        it.setTextColor(WorkoutUi.ink)
        it.buttonTintList = ColorStateList.valueOf(WorkoutUi.green)
        it.isChecked = initial
        layout.addView(it, WorkoutUi.item(this))
    }

    private fun field(hint: String, value: String, numeric: Boolean = false) = EditText(this).also {
        it.hint = hint
        it.contentDescription = hint
        it.setText(value)
        it.setTextColor(WorkoutUi.ink)
        it.setHintTextColor(WorkoutUi.muted)
        it.inputType = if (numeric) InputType.TYPE_CLASS_NUMBER else InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
        it.background = WorkoutUi.surface(this, android.graphics.Color.WHITE, 8, outlined = true)
        it.setPadding(dp(12), dp(10), dp(12), dp(10))
        layout.addView(it, WorkoutUi.item(this))
    }

    private fun showError(message: String) {
        notice.text = message
        notice.isVisible = message.isNotBlank()
    }

    private fun request(work: suspend () -> Unit) {
        if (syncing) return
        syncing = true
        lifecycleScope.launch {
            try { work() }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (error: Exception) { showError(error.message ?: "Chưa thể xử lý yêu cầu.") }
            finally { syncing = false }
        }
    }
    private fun stopMedia() {
        phaseJob?.cancel(); phaseJob = null
        val bridge = camera?.bridge
        if (bridge != null) layout.removeView(bridge)
        camera?.close(); camera = null
        video?.stopPlayback(); video = null
    }
    private fun time() = secondsSaved + ((clockStart?.let { SystemClock.elapsedRealtime() - it } ?: 0L) / 1000).toInt()
    private fun stopClock() { secondsSaved = time(); clockStart = null }
    private fun online(): Boolean {
        return connectivity.getNetworkCapabilities(connectivity.activeNetwork)?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }
    private fun storeRun(value: JSONObject?) {
        run = value
        val edit = storage.edit()
        if (value == null) edit.remove(key) else edit.putString(key, value.toString())
        edit.commit()
    }
    private suspend fun flush() {
        if (!online()) return
        val current = run ?: storage.getString(key, null)?.let(::JSONObject)
        if (current?.has("preparationId") == true) {
            val snapshot = storage.getString(offlineSyncKey, null)?.let(::JSONObject) ?: fields(
                "runId" to current.getString("id"), "preparationId" to current.getString("preparationId"), "device" to device,
                "startedMs" to current.getLong("startedMs"), "commands" to JSONArray(outbox.rows().map { it.getJSONObject("command") })
            ).also { storage.edit().putString(offlineSyncKey, it.toString()).commit() }
            val result = repository.json("$endpoint/offline/sync", "POST", snapshot).getJSONObject("data")
            val remaining = outbox.rows().drop(snapshot.getJSONArray("commands").length())
            storage.edit().remove(offlineSyncKey).putString(queueKey, JSONArray(remaining).toString()).putString(key, result.toString()).commit()
            run = result
            val preparations = JSONArray(storage.getString(preparationKey, "[]")).rows()
                .filter { it.optString("id") != current.optString("preparationId") }
            storage.edit().putString(preparationKey, JSONArray(preparations).toString()).apply()
        }
        val pending = outbox.rows()
        pending.forEachIndexed { index, entry ->
            val result = repository.json("$endpoint/${entry.getString("id")}/commands", "POST", entry.getJSONObject("command")).getJSONObject("data")
            storage.edit().putString(queueKey, JSONArray(pending.drop(index + 1)).toString()).commit()
            if (index == pending.lastIndex) storeRun(result)
        }
    }
    private suspend fun restore() {
        val before = storage.getString(key, null)?.let(::JSONObject)
        val sending = online() && (outbox.length() > 0 || before?.has("preparationId") == true)
        if (sending) {
            try { flush() }
            catch (error: ProductRequestError) {
                if (error.status != 409) throw error
                syncConflict()
                return
            }
        }
        val cached = storage.getString(key, null)?.let(::JSONObject)
        val value = if (sending && cached?.optString("status") in listOf("COMPLETED", "PARTIAL", "CANCELLED")) cached
            else if (online()) repository.json(endpoint).optJSONObject("data") else cached
        storeRun(value)
        secondsSaved = value?.optInt("activeSeconds") ?: 0
        if (value == null) if (requested != null) entry() else free() else prepare()
    }
    private fun syncConflict() {
        frame("Tiến độ trên máy cần xử lý")
        text("Máy chủ có tiến độ mới, thường do buổi đã chuyển thiết bị. Bạn có thể bỏ các hiệp chưa đồng bộ trên máy này và mở tiến độ đã lưu trên máy chủ.")
        button("Bỏ phần chưa đồng bộ") {
            confirm("Bỏ các hiệp đang chờ gửi trên máy này?") {
                storage.edit().remove(queueKey).remove(offlineSyncKey).commit()
                storeRun(null)
                request { restore() }
            }
        }
    }
    private fun confirm(title: String, action: () -> Unit) {
        AlertDialog.Builder(this).setMessage(title).setNegativeButton("Quay lại", null)
            .setPositiveButton("Đồng ý") { _, _ -> action() }.show()
    }
    private fun entry() {
        frame("Chuẩn bị buổi tập")
        button("Mở buổi tập", PRIMARY) { requested?.let(::start) }
    }
    private fun start(source: JSONObject) = request {
        storeRun(repository.json(endpoint, "POST", fields("id" to startId, "device" to device, "source" to source)).getJSONObject("data"))
        secondsSaved = 0
        prepare()
    }
    private suspend fun free() {
        frame("Tập tự do")
        button("Nhật ký tập luyện") { journalScreen("JOURNAL") }
        button("Thống kê và tiến bộ") { journalScreen("PROGRESS") }
        val preparations = JSONArray(storage.getString(preparationKey, "[]")).rows().filter { it.optLong("expiresAt") > System.currentTimeMillis() }
        if (preparations.isNotEmpty()) {
            text("Sẵn sàng tập offline · ${preparations.count { it.optString("source") == "PLAN" }} buổi kế hoạch và ${preparations.count { it.optString("source") == "CUSTOM_SET" }} set.")
            if (!online()) preparations.forEach { pack ->
                button(pack.child("snapshot").optString("title")) {
                    val now = System.currentTimeMillis()
                    storeRun(fields("id" to id(), "preparationId" to pack.getString("id"), "source" to pack.getString("source"),
                        "status" to "IN_PROGRESS", "startedOn" to day(), "startedMs" to now, "device" to device, "epoch" to 1,
                        "revision" to 1, "activeSeconds" to 0, "snapshot" to pack.getJSONObject("snapshot"),
                        "state" to fields("cursor" to 0, "results" to JSONArray(), "paused" to false)))
                    secondsSaved = 0
                    prepare()
                }
            }
        }
        if (!online()) {
            if (preparations.isEmpty()) showError("Hãy chuẩn bị buổi hoặc set khi có mạng.")
            return
        }
        button("Chuẩn bị kế hoạch và set để tập offline") { request {
            val packs = repository.json("$endpoint/offline/preparations", "POST", fields("device" to device)).getJSONArray("data")
            val allSteps = packs.rows().flatMap { it.child("snapshot").rows("steps") }
            downloadClips(allSteps)
            storage.edit().putString(preparationKey, packs.toString()).commit()
            free()
            showError("Đã lưu nội dung và video của ${packs.length()} buổi hoặc set trên máy.")
        } }
        val warmup = check("Thêm khởi động và giãn cơ", true)
        val catalog = repository.json("/api/workout/library/exercises").getJSONArray("data").rows().filter { it.optString("category") == "MAIN" }
        val choices = catalog.flatMap { exercise -> exercise.rows("variants").map { exercise to it } }
        val selected = text("")
        button("Thêm bài") {
            if (chosen.size >= 10) { showError("Mỗi buổi tối đa 10 bài."); return@button }
            AlertDialog.Builder(this).setTitle("Chọn biến thể").setItems(choices.map { (exercise, variant) ->
                exercise.optString("name") + " · " + variant.optString("name")
            }.toTypedArray()) { _, index ->
                val (exercise, variant) = choices[index]
                val target = if (variant.optString("measurement") == "SECONDS") 20 else 8
                val form = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
                fun box(label: String, value: Int) = EditText(this).also {
                    it.hint = label; it.contentDescription = label; it.inputType = InputType.TYPE_CLASS_NUMBER
                    it.setText(value.toString()); form.addView(it)
                }
                val sets = box("Số hiệp", 1)
                val count = box("Mục tiêu mỗi hiệp", target)
                AlertDialog.Builder(this).setTitle(variant.optString("name")).setView(form).setNegativeButton("Bỏ qua", null)
                    .setPositiveButton("Thêm") { _, _ ->
                        chosen.add(fields("exerciseCode" to exercise.getString("code"), "variantCode" to variant.getString("code"),
                            "sets" to (sets.text.toString().toIntOrNull() ?: 1), "target" to (count.text.toString().toIntOrNull() ?: target), "restSeconds" to 20))
                        selected.text = chosen.joinToString("\n") { choice ->
                            val match = choices.find { it.first.optString("code") == choice.optString("exerciseCode") && it.second.optString("code") == choice.optString("variantCode") }
                            "${match?.first?.optString("name")} · ${match?.second?.optString("name")}"
                        }
                    }.show()
            }.show()
        }
        button("Bỏ bài vừa thêm") { if (chosen.isNotEmpty()) { chosen.removeAt(chosen.lastIndex); selected.text = selected.text.toString().lines().dropLast(1).joinToString("\n") } }
        button("Mở buổi tập", PRIMARY) {
            if (chosen.isEmpty()) showError("Chọn ít nhất một bài.") else start(fields("kind" to "FREE", "warmup" to warmup.isChecked, "items" to JSONArray(chosen)))
        }
    }
    private fun journalScreen(screen: String) {
        startActivity(android.content.Intent(this, WorkoutExecutionActivity::class.java).putExtra("mode", screen))
    }

    private fun prepare() {
        val current = run ?: return
        active = false
        stopClock()
        if (current.optString("status") != "IN_PROGRESS") { result(current); return }
        frame(current.child("snapshot").optString("title"))
        val pending = outbox.length()
        text("${current.optString("startedOn")} · ${cursor}/${steps.size} lượt đã lưu" + if (pending > 0) " · $pending thay đổi chờ đồng bộ" else "")
        if (!controls) { button("Tiếp tục tại đây", PRIMARY) { command("TAKE_OVER") { prepare() } }; return }
        if (current.optString("startedOn") != day() || step == null) { summary(); return }
        val ai = check("Dùng AI cho buổi này", useAI)
        val sound = check("Âm thanh hướng dẫn", audio.enabled)
        if (current.child("snapshot").optString("testKind") in listOf("MID", "FINAL")) text("Kết quả cần đo bởi AI để xét gợi ý lên mốc.")
        steps.distinctBy { it.optInt("index") }.forEach { text(it.child("snapshot").optString("exerciseName") + " · " + it.child("snapshot").optString("name")) }
        if (online()) button("Tải video để tập offline") { request {
            downloadClips(steps)
            showError("Video đã lưu trên thiết bị. Bạn có thể tập buổi này khi mất mạng.")
        } }
        if (pending > 0) button("Đồng bộ tiến độ") { request { restore() } }
        button(if (cursor > 0) "Tiếp tục từ lượt chưa lưu" else "Bắt đầu tập", PRIMARY) {
            useAI = ai.isChecked; audio.enabled = sound.isChecked
            fun begin() { active = true; clockStart = SystemClock.elapsedRealtime(); intro() }
            if (state.optBoolean("paused")) command("RESUME") { begin() } else begin()
        }
        button("Kết thúc buổi") { summary() }
    }
    private fun clip(item: JSONObject): String? = item.child("snapshot").rows("media").firstOrNull()?.optString("clip")
        ?.takeIf { it.matches(Regex("[a-z][a-z0-9_-]*\\.mp4")) }
    private fun mediaFile(name: String) = File(cacheDir, "workout-media/$name")
    private suspend fun downloadClips(items: List<JSONObject>) = withContext(Dispatchers.IO) {
        items.mapNotNull(::clip).distinct().forEach { name ->
            val target = mediaFile(name)
            if (target.exists()) return@forEach
            target.parentFile?.mkdirs()
            val temp = File(target.path + ".download")
            try {
                val connection = URL(BuildConfig.BASE_URL.trimEnd('/') + "/workout-media/" + name).openConnection()
                connection.connectTimeout = 5000; connection.readTimeout = 15000
                connection.getInputStream().use { input -> temp.outputStream().use { output -> input.copyTo(output) } }
                check(temp.renameTo(target)) { "Không lưu được video trên máy." }
            } finally { temp.delete() }
        }
    }
    private fun demonstrate(item: JSONObject) {
        val clip = clip(item) ?: return
        val local = mediaFile(clip).takeIf(File::exists)
        if (local == null && !online()) { text("Video chưa tải xuống."); return }
        video = VideoView(this).also { player ->
            layout.addView(player, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (resources.displayMetrics.density * 230).toInt()))
            player.setVideoURI(if (local != null) Uri.fromFile(local) else Uri.parse(BuildConfig.BASE_URL.trimEnd('/') + "/workout-media/" + clip))
            player.setOnPreparedListener { media -> media.isLooping = true; media.setVolume(0f, 0f); player.start() }
            player.setOnErrorListener { _, _, _ -> showError("Video minh họa không phát được."); true }
        }
    }
    private fun exerciseHeader(label: String, item: JSONObject) {
        val snap = item.child("snapshot")
        frame(label + " · " + snap.optString("exerciseName"))
        val unit = if (snap.optString("measurement") == "SECONDS") "giây" else "lần"
        val side = when (item.optString("side")) { "LEFT" -> " · Bên trái"; "RIGHT" -> " · Bên phải"; else -> "" }
        text(snap.optString("name") + " · Hiệp ${item.optInt("set")}/${item.optInt("sets")} · ${item.optInt("target")} $unit$side")
    }
    private fun intro() {
        val item = step ?: return summary()
        exerciseHeader("Giới thiệu", item)
        demonstrate(item)
        text(item.child("snapshot").optString("instructions"))
        text(item.child("snapshot").optString("commonMistakes"))
        fun next() { if (useAI && item.optBoolean("ai")) openCamera() else normal() }
        button("Sẵn sàng", PRIMARY, ::next)
        controls()
        timer(10, text(""), { _, _ -> }) { next() }
    }
    private fun timer(duration: Int, label: TextView, tick: (Int, Int) -> Unit, end: () -> Unit) {
        phaseJob?.cancel()
        phaseJob = lifecycleScope.launch {
            var left = duration
            while (active && left > 0) { label.text = left.toString(); tick(left, duration - left); delay(1000); left-- }
            if (active) end()
        }
    }
    private fun normal(message: String? = null) {
        val item = step ?: return summary()
        exerciseHeader("Sẵn sàng", item)
        if (message != null) showError(message)
        demonstrate(item)
        val countdown = text("", 36f)
        controls()
        timer(3, countdown, { left, _ -> audio.announce(left.toString()) }) { normalActive() }
    }
    private fun normalActive() {
        val item = step ?: return summary()
        exerciseHeader("Đang tập", item)
        demonstrate(item)
        val countdown = text("", 36f)
        controls()
        val snap = item.child("snapshot")
        val reps = snap.optString("measurement") == "REPS"
        val pace = snap.optInt("tempoSeconds", 3).coerceAtLeast(1)
        val target = item.optInt("target")
        val total = target * if (reps) pace else 1
        timer(total, countdown, { left, elapsed ->
            if (reps && elapsed > 0 && elapsed % pace == 0) audio.announce((elapsed / pace).toString())
            if (!reps && left in listOf(10, 3, 2, 1)) audio.announce(left.toString())
        }) {
            exerciseHeader("Ghi kết quả hiệp", item)
            val value = field("Số theo kế hoạch", target.toString(), true)
            fun save() {
                val confirmed = value.text.toString().toIntOrNull()
                if (confirmed == null || confirmed !in 0..target) { showError("Chọn số trong khoảng 0–$target."); return }
                checkpoint(fields("value" to confirmed, "seconds" to total))
            }
            button("Lưu hiệp", PRIMARY, ::save)
            timer(5, text("Tự lưu sau 5 giây"), { _, _ -> }) { save() }
        }
    }
    private fun openCamera() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            continuation = { bindCamera() }
            phaseJob?.cancel()
            permission.launch(Manifest.permission.CAMERA)
        } else bindCamera()
    }
    private fun bindCamera() {
        val item = step ?: return summary()
        exerciseHeader("AI thông minh", item)
        val orientation = if (item.child("snapshot").optString("cameraAngle") == "FRONT") "chính diện" else "ngang bên hông"
        text("Đặt máy $orientation. Để thấy toàn thân và chỉ có một người trong khung.")
        val hint = text("Đang mở camera…")
        val preview = PreviewView(this)
        layout.addView(preview, ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (resources.displayMetrics.density * 300).toInt()))
        val counter = text("", 36f)
        var lastVoice = ""
        var lastHintAt = 0L
        val spoken = mutableMapOf<String, Int>()
        var latest: JSONObject? = null
        var length = 0
        val hold = item.child("snapshot").optString("measurement") == "SECONDS"
        fun review() {
            val analysis = latest ?: return
            if (analysis.optInt("count") == 0) return
            exerciseHeader("Xác nhận hiệp AI", item)
            text("Máy đo ${analysis.optInt("count")} · Đạt chuẩn ${analysis.optInt("qualified")} · Cần chỉnh ${analysis.optInt("adjust")} · Chưa đánh giá ${analysis.optInt("unknown")}")
            val count = field("Số xác nhận", analysis.optInt(if (hold) "qualified" else "count").toString(), true)
            button("Lưu hiệp") {
                val value = count.text.toString().toIntOrNull()
                if (value == null || value !in 0..3600) showError("Số xác nhận chưa hợp lệ.")
                else checkpoint(fields("value" to value, "seconds" to length, "analysis" to analysis))
            }
            controls()
        }
        val finishAI = button("Kết thúc hiệp AI", PRIMARY, ::review).also { it.isEnabled = false }
        button("Chuyển Thông thường") { normal() }
        controls()
        camera = WorkoutRunCamera(this, item, preview, { status, result, seconds ->
            val running = status.optBoolean("running")
            val value = status.optInt("value")
            val issue = status.optString("issue")
            val message = when (issue) {
                "VIEW" -> "Đặt máy đúng góc để thấy toàn thân."
                "READY" -> "Về tư thế bắt đầu và giữ yên một giây."
                "RANGE" -> "Thực hiện đủ biên độ."
                "ALIGNMENT" -> "Điều chỉnh tư thế theo video."
                "VISIBILITY" -> "Điều chỉnh ánh sáng và giữ toàn thân trong khung."
                else -> if (running) "Đang ghi nhận động tác" else "Giữ tư thế sẵn sàng"
            }
            hint.text = if (status.optBoolean("stalled")) "Đã 20 giây chưa ghi nhận thêm. Có thể kết thúc hiệp hoặc chuyển Thông thường." else message
            val cue = if (running) value.toString() else status.optInt("ready", 0).takeIf { it > 0 }?.toString().orEmpty()
            counter.text = if (running) "$value/${item.optInt("target")}" else cue.ifEmpty { "Chờ tư thế" }
            if (cue.isNotEmpty() && cue != "0" && cue != lastVoice && (!hold || !running)) audio.announce(cue)
            lastVoice = cue
            val now = SystemClock.elapsedRealtime()
            if (running && issue in listOf("VIEW", "RANGE", "ALIGNMENT", "VISIBILITY") && now - lastHintAt >= 5000 && (spoken[issue] ?: 0) < 3) {
                lastHintAt = now; spoken[issue] = (spoken[issue] ?: 0) + 1; audio.announce(message)
            }
            latest = result
            length = if (hold) result.optInt("count") else seconds
            finishAI.isEnabled = running && result.optInt("count") > 0
            if (status.optBoolean("complete")) review()
        }, { failure -> normal(failure + " Đã chuyển sang Thông thường.") }).also {
            layout.addView(it.bridge)
            it.start()
        }
    }
    private fun controls() {
        button("Tạm dừng") { stopClock(); command("PAUSE") { prepare() } }
        button("Bỏ lượt") { confirm("Bỏ lượt hiện tại?") { command("SKIP") { rest() } } }
        button("Kết thúc sớm") { summary() }
    }
    private fun checkpoint(result: JSONObject) {
        val rest = step?.optInt("rest") ?: 0
        command("SET", fields("result" to result)) { rest(rest) }
    }
    private fun rest(seconds: Int = 0) {
        val next = step ?: return summary()
        exerciseHeader("Nghỉ", next)
        val label = text("", 34f)
        var extra = 0
        var left = seconds
        fun countdown() = timer(left, label, { remainder, _ -> left = remainder }) { intro() }
        button("Bỏ nghỉ") { intro() }
        button("+15 giây") { if (extra < 60) { extra += 15; left += 15; countdown() } }
        state.rows("results").lastOrNull()?.takeIf { it.optString("mode") == "NORMAL" }?.let { last ->
            val count = field("Số vừa ghi · Theo kế hoạch", last.optString("value"), true)
            button("Lưu số vừa tập") {
                val value = count.text.toString().toIntOrNull()
                if (value == null || value !in 0..last.optInt("value")) showError("Chỉ có thể giảm số đã ghi.")
                else command("CONFIRM_LAST", fields("value" to value)) { showError("Đã lưu số thực tế.") }
            }
        }
        controls()
        countdown()
    }
    private fun summary() {
        active = false
        stopClock()
        frame("Tổng kết")
        text("Đã ghi ${state.rows("results").count { it.optString("mode") != "SKIPPED" }} lượt · ${time()} giây hoạt động.")
        val feedback = feedbackEditor(JSONObject())
        button("Lưu phần đã tập") {
            command("FINISH", fields("feedback" to feedback())) { result(requireNotNull(run)) }
        }
        button("Hủy buổi") { confirm("Hủy buổi tập này?") { command("CANCEL") { result(requireNotNull(run)) } } }
    }

    private fun command(action: String, extra: JSONObject = JSONObject(), after: () -> Unit) {
        val current = run ?: return
        if (syncing) return
        val payload = fields("action" to action, "device" to device, "commandId" to id(), "revision" to current.optInt("revision"),
            "epoch" to current.optInt("epoch"), "cursor" to cursor, "activeSeconds" to time())
        extra.keys().forEach { payload.put(it, extra.get(it)) }
        val runId = current.getString("id")
        request {
            if (!online() || outbox.length() > 0 || current.has("preparationId")) {
                if (action == "TAKE_OVER") { showError("Cần mạng để chuyển thiết bị."); return@request }
                val prior = outbox
                payload.put("recordedMs", System.currentTimeMillis())
                val local = advanceOffline(current, payload) ?: return@request
                storage.edit().putString(queueKey, prior.put(fields("id" to runId, "command" to payload)).toString())
                    .putString(key, local.toString()).commit()
                run = local
                if (online()) {
                    try { flush() }
                    catch (error: ProductRequestError) { if (error.status == 409) { syncConflict(); return@request } else throw error }
                }
            } else {
                try { storeRun(repository.json("$endpoint/$runId/commands", "POST", payload).getJSONObject("data")) }
                catch (error: ProductRequestError) {
                    if (error.status != 409) throw error
                    val fresh = repository.json("$endpoint/$runId").getJSONObject("data")
                    storeRun(fresh)
                    secondsSaved = fresh.optInt("activeSeconds"); clockStart = null
                    prepare()
                    showError(error.message.orEmpty())
                    return@request
                } catch (error: java.io.IOException) {
                    if (action == "TAKE_OVER") throw error
                    val local = advanceOffline(current, payload) ?: return@request
                    storage.edit().putString(queueKey, JSONArray().put(fields("id" to runId, "command" to payload)).toString())
                        .putString(key, local.toString()).commit()
                    run = local
                }
            }
            after()
        }
    }

    private fun advanceOffline(original: JSONObject, command: JSONObject): JSONObject? {
        val local = JSONObject(original.toString())
        val data = local.getJSONObject("state")
        val results = data.getJSONArray("results")
        when (command.getString("action")) {
            "SET", "SKIP" -> {
                val result = command.optJSONObject("result") ?: fields("mode" to "SKIPPED")
                if (!result.has("mode")) result.put("mode", if (result.has("analysis")) "AI" else "NORMAL")
                results.put(JSONObject(result.toString()))
                result.remove("mode")
                data.put("cursor", cursor + 1)
            }
            "PAUSE", "RESUME" -> data.put("paused", command.getString("action") == "PAUSE")
            "CONFIRM_LAST" -> results.optJSONObject(cursor - 1)?.put("value", command.optInt("value"))
            "FINISH", "CANCEL" -> {
                val main = steps.indices.filter { steps[it].child("snapshot").optString("category") == "MAIN" }
                val done = main.filter { (results.optJSONObject(it)?.optInt("value") ?: 0) > 0 }
                val all = done.map { steps[it].optInt("index") }.toSet() == main.map { steps[it].optInt("index") }.toSet()
                val skipped = main.any { results.optJSONObject(it)?.optString("mode") == "SKIPPED" }
                val ending = when {
                    command.getString("action") == "CANCEL" || done.isEmpty() -> "CANCELLED"
                    cursor == steps.size && all && !skipped -> "COMPLETED"
                    else -> "PARTIAL"
                }
                if (local.optString("source") == "PLAN" && ending != "CANCELLED" && !command.child("feedback").has("effort")) {
                    showError("Chọn cảm nhận của bạn trước khi lưu.")
                    return null
                }
                local.put("status", ending)
                command.optJSONObject("feedback")?.let { data.put("feedback", it) }
            }
        }
        return local.put("revision", local.optInt("revision") + 1).put("activeSeconds", command.optInt("activeSeconds"))
    }

    private suspend fun journal() {
        frame("Nhật ký tập luyện")
        fun picker(label: String, key: String, options: Map<String, String>) {
            button(label + " · " + (options[journalFilter[key]] ?: options[""])) {
                AlertDialog.Builder(this).setTitle(label).setItems(options.values.toTypedArray()) { _, index ->
                    val value = options.keys.elementAt(index)
                    if (value.isEmpty()) journalFilter.remove(key) else journalFilter[key] = value
                    request { journal() }
                }.show()
            }
        }
        button(journalFilter["date"]?.let { "Ngày tập · $it" } ?: "Chọn ngày tập") {
            val date = LocalDate.parse(journalFilter["date"] ?: day())
            android.app.DatePickerDialog(this, { _, year, month, day ->
                journalFilter["date"] = LocalDate.of(year, month + 1, day).toString()
                request { journal() }
            }, date.year, date.monthValue - 1, date.dayOfMonth).show()
        }
        if (journalFilter.containsKey("date")) button("Mọi ngày") { journalFilter.remove("date"); request { journal() } }
        picker("Nguồn", "source", linkedMapOf("" to "Mọi nguồn", "PLAN" to "Theo kế hoạch", "CUSTOM_SET" to "Set tự tạo",
            "FREE" to "Tự do", "TEST_RETAKE" to "Kiểm tra lại", "EXTRA" to "Buổi thêm"))
        picker("Trạng thái", "status", linkedMapOf("" to "Mọi trạng thái đã lưu", "COMPLETED" to "Hoàn thành", "PARTIAL" to "Một phần"))
        val query = journalFilter.entries.joinToString("&") { (name, value) -> "$name=${Uri.encode(value)}" }
        val rows = repository.json("$endpoint/journal?$query").getJSONArray("data").rows()
        if (rows.isEmpty()) text("Chưa có dữ liệu.")
        rows.forEach { row -> button(row.child("snapshot").optString("title") + " · " + row.optString("startedOn")) { result(row) } }
    }
    private fun result(row: JSONObject) {
        frame(row.child("snapshot").optString("title"))
        val state = row.child("state")
        val label = when (row.optString("status")) { "COMPLETED" -> "Hoàn thành"; "PARTIAL" -> "Một phần"; else -> "Đã hủy" }
        text("$label · ${row.optInt("activeSeconds")} giây")
        if (row.child("snapshot").optBoolean("convertedFromPlan")) text("Buổi offline đã lưu thành buổi tập thêm vì kế hoạch trên máy chủ đã thay đổi.")
        state.optJSONObject("previous")?.let { text("Lần trước ngày ${it.optString("startedOn")} · ${it.optInt("activeSeconds")} giây hoạt động") }
        if (!state.isNull("kcalEstimate")) text("${state.optDouble("kcalEstimate")} kcal ước tính")
        if (outbox.length() > 0 && row.optString("id") == run?.optString("id")) {
            text("Đang chờ đồng bộ.")
            button("Đồng bộ ngay") { request { restore() } }
            return
        }
        val steps = row.child("snapshot").rows("steps")
        val values = mutableListOf<Pair<Int, EditText>>()
        state.rows("results").forEachIndexed { index, result ->
            val step = steps.getOrNull(index)?.child("snapshot") ?: return@forEachIndexed
            val measured = result.optString("mode") == "AI"
            if (result.optString("mode") != "SKIPPED") {
                val name = step.optString("exerciseName") + " · " + if (measured) "Đo bởi AI" else "Theo kế hoạch"
                text(name)
                if (measured) {
                    val found = result.child("analysis")
                    text("${found.optInt("qualified")}/${found.optInt("qualified") + found.optInt("adjust")} đạt chuẩn")
                }
                values.add(index to field("Số xác nhận", result.optString("value"), true))
            }
        }
        val feedback = feedbackEditor(state.child("feedback"))
        fun edit(payload: JSONObject, removed: Boolean = false) = request {
            payload.put("revision", row.optInt("revision"))
            val fresh = repository.json("$endpoint/${row.getString("id")}", "PATCH", payload).optJSONObject("data")
            if (row.optString("id") == run?.optString("id")) storeRun(fresh)
            if (removed) journal() else if (fresh != null) result(fresh)
        }
        if (row.optString("status") != "CANCELLED") {
            button("Lưu chỉnh sửa", PRIMARY) { edit(feedback().put("values", JSONArray(values.map {
                fields("index" to it.first, "value" to (it.second.text.toString().toIntOrNull() ?: -1))
            }))) }
            button("Xóa buổi") { confirm("Xóa buổi khỏi nhật ký và thống kê?") { edit(fields("remove" to true), true) } }
        }
        state.optJSONObject("adjustment")?.let { adjustment ->
            text(if (adjustment.optBoolean("undone")) "Đã hoàn tác" else if (adjustment.optString("direction") == "RAISE") "Đã tăng khối lượng" else "Đã giảm khối lượng")
            if (adjustment.optString("reason") == "PAIN") text("Hãy nghỉ ngơi. Nếu cơn đau kéo dài, hãy hỏi ý kiến bác sĩ.")
            adjustment.rows("changes").forEach { text("${it.optString("name")} · ${it.optInt("before")} → ${it.optInt("after")}") }
            if (!adjustment.optBoolean("undone")) button("Hoàn tác") { edit(fields("undo" to true)) }
        }
        button("Về nhật ký") { request { journal() } }
        button("Về lịch tập") { finish() }
    }

    private fun feedbackEditor(initial: JSONObject): () -> JSONObject {
        fun picker(options: Map<String, String>, value: String) = Spinner(this).apply {
            adapter = ArrayAdapter(this@WorkoutExecutionActivity, android.R.layout.simple_spinner_dropdown_item, options.values.toList())
            setSelection(options.keys.indexOf(value).coerceAtLeast(0))
            layout.addView(this)
        }
        val effortNames = linkedMapOf("" to "Chọn cảm nhận", "EASY" to "Dễ", "MEDIUM" to "Vừa", "HARD" to "Khó")
        val areaNames = linkedMapOf("" to "Vị trí đau (tùy chọn)", "WRIST" to "Cổ tay", "SHOULDER" to "Vai", "BACK" to "Lưng", "KNEE" to "Gối", "OTHER" to "Khác")
        val effort = picker(effortNames, initial.optString("effort"))
        val pain = check("Tôi bị đau khi tập", initial.optBoolean("pain"))
        val area = picker(areaNames, initial.optString("painArea"))
        fun updateArea() { area.visibility = if (pain.isChecked) android.view.View.VISIBLE else android.view.View.GONE }
        pain.setOnCheckedChangeListener { _, _ -> updateArea() }
        updateArea()
        val note = field("Ghi chú", initial.optString("note"))
        return {
            fields("pain" to pain.isChecked, "note" to note.text.toString()).apply {
                effortNames.keys.elementAt(effort.selectedItemPosition).takeIf(String::isNotEmpty)?.let { put("effort", it) }
                if (pain.isChecked) areaNames.keys.elementAt(area.selectedItemPosition).takeIf(String::isNotEmpty)?.let { put("painArea", it) }
            }
        }
    }

    private suspend fun progress() {
        frame("Thống kê và tiến bộ")
        val row = repository.json("$endpoint/progress?period=$period&date=$filterDate").getJSONObject("data")
        button("Kỳ · " + mapOf("WEEK" to "Tuần", "MONTH" to "Tháng", "YEAR" to "Năm").getValue(period)) {
            AlertDialog.Builder(this).setTitle("Chọn kỳ").setItems(arrayOf("Tuần", "Tháng", "Năm")) { _, index ->
                period = listOf("WEEK", "MONTH", "YEAR")[index]; request { progress() }
            }.show()
        }
        button("Ngày trong kỳ · $filterDate") {
            val date = LocalDate.parse(filterDate)
            android.app.DatePickerDialog(this, { _, year, month, day ->
                filterDate = LocalDate.of(year, month + 1, day).toString(); request { progress() }
            }, date.year, date.monthValue - 1, date.dayOfMonth).show()
        }
        val week = row.child("week")
        text("Tuần này · ${week.optInt("days")}/${week.optString("target", "—")} ngày tập · Chuỗi ${week.optInt("streak")} tuần")
        row.optJSONObject("plan")?.let { text("Kế hoạch · ${it.optInt("nextSequence") - 1}/${it.optInt("total")} buổi") }
        if (row.optInt("count") == 0) text("Chưa có dữ liệu.") else {
            text("${row.optInt("count")} buổi · ${row.optInt("complete")} hoàn thành · ${row.optInt("activeSeconds") / 60} phút hoạt động")
            if (!row.isNull("kcalEstimate")) text("${row.optDouble("kcalEstimate")} kcal ước tính")
            val chart = row.optJSONArray("chart") ?: JSONArray()
            val entries = (0 until chart.length()).mapNotNull(chart::optJSONArray)
            val peak = entries.maxOfOrNull { it.optInt(1) }?.coerceAtLeast(1) ?: 1
            entries.forEach {
                text("${it.optString(0)} · ${it.optInt(1)} buổi")
                layout.addView(ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
                    max = peak
                    progress = it.optInt(1)
                    progressTintList = ColorStateList.valueOf(WorkoutUi.green)
                })
            }
        }
        row.rows("exercises").forEach { exercise ->
            val unit = if (exercise.optString("unit") == "SECONDS") "giây" else "lần"
            text("${exercise.optString("name")} · ${exercise.optString("variant")} · ${exercise.optInt("confirmed")} $unit · Hiệp tốt nhất ${exercise.optInt("best")}", 18f)
            exercise.rows("quality").sortedBy { it.optString("week") }.forEach { point ->
                text("${point.optString("week")} · ${point.optInt("qualified")}/${point.optInt("observed")} $unit đạt chuẩn")
            }
            val problems = exercise.child("faults")
            problems.keys().asSequence().sortedByDescending { problems.optInt(it) }.take(3).forEach {
                val labels = mapOf("RANGE" to "Biên độ", "ALIGNMENT" to "Tư thế", "VISIBILITY" to "Thiếu quan sát")
                text("${labels[it] ?: it} · ${problems.optInt(it)} lần")
            }
        }
        row.rows("tests").forEach { test ->
            text("${test.optString("title")} · ${test.optString("date")}", 18f)
            test.rows("items").forEach { item -> text("${item.optString("name")} · ${item.optString("variant")} · Chỉ tiêu ${item.optInt("target")} · " +
                if (item.isNull("measured")) "Không đo bởi AI" else "${item.optInt("measured")} đo bởi AI") }
        }
        row.optJSONObject("suggestion")?.let { suggestion ->
            text(when (suggestion.optString("type")) {
                "LEVEL_UP" -> "Gợi ý lên " + suggestion.optString("nextLevel")
                "LOWER" -> "Gợi ý chuyển về " + suggestion.optString("nextLevel")
                "RETAKE" -> "Gợi ý làm lại buổi kiểm tra bằng AI"
                else -> "Gợi ý lặp lại chương trình"
            }, 18f)
            if (suggestion.optBoolean("canRetake")) button("Làm lại buổi kiểm tra", PRIMARY) {
                startActivity(android.content.Intent(this, WorkoutExecutionActivity::class.java).putExtra("source",
                    fields("kind" to "TEST_RETAKE", "planId" to suggestion.optString("planId"), "id" to suggestion.optString("sessionId")).toString()))
            }
            button("Xem đề xuất kế hoạch") {
                val level = suggestion.optString("nextLevel").takeIf { it in listOf("BEGINNER", "MEDIUM", "ADVANCED") }
                startActivity(android.content.Intent(this, com.winnix.base.ui.core.ProductActivity::class.java)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP or android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    .putExtra("workoutPlanLevel", level))
                finish()
            }
        }
    }
}
