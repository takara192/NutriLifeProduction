package com.winnix.base.ui.core

import android.annotation.SuppressLint
import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Build
import android.content.pm.PackageManager
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.winnix.base.ui.components.NutriMateOverlay
import com.winnix.base.ui.components.nutriAction
import com.winnix.base.ui.components.nutriNotice
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import com.winnix.base.BuildConfig
import com.winnix.base.R
import com.winnix.base.data.push.PushEnrollment
import com.winnix.base.data.workout.WorkoutSessionManager
import com.winnix.base.ui.health.HealthConnectActivity
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

@AndroidEntryPoint
class ProductActivity : AppCompatActivity() {
    @Inject lateinit var workoutSession: WorkoutSessionManager

    private lateinit var web: WebView
    private lateinit var errorScreen: LinearLayout
    private lateinit var message: TextView
    private lateinit var origin: Uri
    private var fileResult: ValueCallback<Array<Uri>>? = null
    private var changingPush = false

    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        if (allowed) changePush(true)
        else nutriNotice("Bạn có thể bật quyền thông báo trong Cài đặt.")
    }

    private val selectImage = registerForActivityResult(ActivityResultContracts.GetContent()) { selected ->
        fileResult?.onReceiveValue(selected?.let { arrayOf(it) })
        fileResult = null
    }
    private val nativeWorkout = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        workoutSession.updateFromTeamSession(origin.toString(), null)
        if (::web.isInitialized) web.reload()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val root = FrameLayout(this).apply { setBackgroundColor(getColor(R.color.nutrimate_page)) }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val safe = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.updatePadding(safe.left, safe.top, safe.right, maxOf(safe.bottom, keyboard.bottom))
            insets
        }
        origin = Uri.parse(BuildConfig.PRODUCT_URL)
        errorScreen = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(24, 24, 24, 24)
            visibility = View.GONE
        }
        message = TextView(this).apply { gravity = Gravity.CENTER; textSize = 17f }
        errorScreen.addView(message)
        errorScreen.addView(nutriAction("Thử lại", primary = true).apply {
            setOnClickListener {
                if (::web.isInitialized) {
                    errorScreen.visibility = View.GONE
                    web.visibility = View.VISIBLE
                    web.loadUrl(origin.toString())
                }
            }
        })
        if (!validOrigin(origin)) {
            root.addView(errorScreen, FrameLayout.LayoutParams(-1, -1))
            showError("NutriMate cần địa chỉ máy chủ HTTPS để kết nối.")
            return
        }

        web = WebView(this)
        root.addView(web, FrameLayout.LayoutParams(-1, -1))
        root.addView(errorScreen, FrameLayout.LayoutParams(-1, -1))
        configureWeb()
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) loadStart(intent)
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript(
                    "document.querySelector('[data-nutri-overlay]') ? (window.dispatchEvent(new Event('nutrimate:close-overlay')), true) : false"
                ) { handled ->
                    if (handled != "true") {
                        if (web.canGoBack()) web.goBack() else finish()
                    }
                }
            }
        })
    }

    override fun onResume() {
        super.onResume()
        if (PushEnrollment.available(this) && PushEnrollment.enrolled(this)) PushEnrollment.queueRefresh(this)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (::web.isInitialized && intent.getBooleanExtra(OPEN_NOTIFICATIONS, false)) loadStart(intent)
    }

    private fun loadStart(intent: Intent) {
        val url = if (intent.getBooleanExtra(OPEN_NOTIFICATIONS, false)) origin.buildUpon().path("/notifications").build() else origin
        web.loadUrl(url.toString())
    }

    private fun promptPush() {
        if (changingPush) return
        if (!PushEnrollment.available(this)) {
            nutriNotice("Bản Android chưa có cấu hình Firebase.")
            return
        }
        val enable = !PushEnrollment.enrolled(this)
        NutriMateOverlay(this, "Thông báo trên Android")
            .message(if (enable) "Nhận lịch nhắc NutriMate trên điện thoại này?" else "Tắt thông báo trên điện thoại này? Lịch nhắc vẫn có trong hộp thư.")
            .action("Đóng").action(if (enable) "Bật" else "Tắt", primary = true) { if (enable && Build.VERSION.SDK_INT >= 33 &&
                    ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else changePush(enable)
            }.show()
    }

    private fun changePush(enable: Boolean) {
        if (changingPush) return
        changingPush = true
        lifecycleScope.launch {
            try {
                withContext(Dispatchers.IO) { PushEnrollment.change(applicationContext, enable) }
                nutriNotice(if (enable) "Đã bật thông báo." else "Đã tắt thông báo.")
            } catch (cancel: kotlinx.coroutines.CancellationException) {
                throw cancel
            } catch (error: IllegalStateException) {
                nutriNotice(error.message ?: "Chưa cập nhật được thông báo.")
            } catch (_: Exception) {
                nutriNotice("Chưa kết nối được dịch vụ thông báo. Hãy thử lại.")
            } finally { changingPush = false }
        }
    }

    private fun validOrigin(uri: Uri): Boolean = uri.host != null &&
        (uri.scheme == "https" || BuildConfig.DEBUG && uri.scheme == "http" && uri.host in setOf("localhost", "127.0.0.1", "10.0.2.2"))

    private fun sameOrigin(uri: Uri) = uri.scheme == origin.scheme && uri.host == origin.host && uri.port == origin.port

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWeb() {
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            userAgentString += " NutriMateAndroid/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false)
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                if (!request.isForMainFrame) return false
                val requested = request.url
                if (!sameOrigin(requested)) return true
                if (requested.path == "/android/push") {
                    promptPush()
                    return true
                }
                if (requested.path != "/android/native-workout") return false
                val cookies = CookieManager.getInstance().getCookie(origin.toString()).orEmpty()
                val token = cookies.split(';').map(String::trim).firstOrNull { it.startsWith("nutrimate_session=") }?.substringAfter('=')
                if (token.isNullOrBlank()) {
                    web.loadUrl(origin.buildUpon().path("/account").appendQueryParameter("next", "workout").build().toString())
                    return true
                }
                val api = origin.buildUpon().path("/native-workout/").build().toString()
                workoutSession.updateFromTeamSession(api, token)
                val intent = if (requested.getQueryParameter("screen") == "health") Intent(this@ProductActivity, HealthConnectActivity::class.java)
                else Intent(this@ProductActivity, MainActivity::class.java).putExtra(MainActivity.OPEN_WORKOUT, true)
                nativeWorkout.launch(intent)
                return true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showError("Chưa kết nối được NutriMate. Hãy kiểm tra mạng rồi thử lại.")
            }

            override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
                if (request.isForMainFrame) showError("Máy chủ NutriMate đang không phản hồi. Vui lòng thử lại.")
            }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, result: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                if (!sameOrigin(Uri.parse(view.url.orEmpty())) || !params.acceptTypes.any { it.startsWith("image/") }) return false
                fileResult?.onReceiveValue(null)
                fileResult = result
                selectImage.launch("image/*")
                return true
            }
        }
    }

    private fun showError(text: String) {
        if (::web.isInitialized) web.visibility = View.GONE
        message.text = text
        errorScreen.visibility = View.VISIBLE
    }

    override fun onSaveInstanceState(outState: Bundle) {
        if (::web.isInitialized) web.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    override fun onDestroy() {
        fileResult?.onReceiveValue(null)
        if (::web.isInitialized) web.destroy()
        super.onDestroy()
    }

    companion object { const val OPEN_NOTIFICATIONS = "openNutriMateNotifications" }
}
