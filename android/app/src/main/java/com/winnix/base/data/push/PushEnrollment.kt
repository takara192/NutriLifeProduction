package com.winnix.base.data.push

import android.content.Context
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.winnix.base.BuildConfig
import com.winnix.base.data.product.ProductRepository
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import java.security.MessageDigest
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject

@EntryPoint
@InstallIn(SingletonComponent::class)
interface PushSessionAccess {
    fun productRepository(): ProductRepository
}

internal object PushEnrollment {
    private const val SESSION = "enabled_session"
    private val json = "application/json".toMediaType()
    private val client = OkHttpClient.Builder().callTimeout(6, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()

    private fun prefs(context: Context) = context.getSharedPreferences("nutrimate_push", Context.MODE_PRIVATE)
    private fun base() = BuildConfig.BASE_URL.toHttpUrlOrNull()?.takeIf {
        it.isHttps || (BuildConfig.DEBUG && it.host in setOf("localhost", "127.0.0.1", "10.0.2.2"))
    }

    private fun currentSession(context: Context): String? =
        EntryPointAccessors.fromApplication(context, PushSessionAccess::class.java).productRepository().savedToken()

    private fun fingerprint(session: String) = MessageDigest.getInstance("SHA-256")
        .digest(session.toByteArray()).joinToString("") { "%02x".format(it) }

    fun available(context: Context) = FirebaseApp.getApps(context).any { it.name == FirebaseApp.DEFAULT_APP_NAME }

    fun enrolled(context: Context): Boolean = currentSession(context)?.let { session ->
        prefs(context).getString(SESSION, null) == fingerprint(session)
    } ?: false

    @Synchronized
    fun change(context: Context, enable: Boolean) {
        val session = currentSession(context) ?: error("Đăng nhập để quản lý thông báo.")
        if (!enable) {
            prefs(context).edit().remove(SESSION).commit()
            NotificationManagerCompat.from(context).cancelAll()
            if (available(context)) FirebaseMessaging.getInstance().isAutoInitEnabled = false
            val status = exchange("/api/auth/push-device", session, "DELETE").first
            check(status in 200..299 || status == 401) { "Thông báo đã tắt trên máy. Hãy thử lại để cập nhật máy chủ." }
            return
        }
        check(available(context)) { "Bản Android chưa có cấu hình Firebase." }
        check(NotificationManagerCompat.from(context).areNotificationsEnabled()) { "Hãy cấp quyền thông báo cho NutriMate." }
        register(session)
        check(currentSession(context) == session) { "Phiên đã thay đổi. Hãy bật thông báo lại trong tài khoản hiện tại." }
        prefs(context).edit().putString(SESSION, fingerprint(session)).commit()
        FirebaseMessaging.getInstance().isAutoInitEnabled = true
    }

    @Synchronized
    fun refresh(context: Context) {
        if (!available(context) || !enrolled(context) || !NotificationManagerCompat.from(context).areNotificationsEnabled()) return
        val session = currentSession(context) ?: return
        if (prefs(context).getString(SESSION, null) == fingerprint(session)) register(session)
    }

    private fun register(session: String) {
        val token = Tasks.await(FirebaseMessaging.getInstance().token, 12, TimeUnit.SECONDS)
        val body = JSONObject().put("token", "FCM:$token").toString()
        val status = exchange("/api/auth/push-device", session, "PUT", body).first
        check(status in 200..299) {
            when (status) {
                401 -> "Phiên đã hết hạn. Hãy đăng nhập lại."
                503 -> "Máy chủ chưa cấu hình thông báo FCM."
                else -> "Chưa đăng ký được thông báo. Hãy thử lại."
            }
        }
    }

    fun unreadReminder(context: Context, id: String): Boolean {
        if (!id.matches(Regex("[a-f0-9]{32}"))) return false
        val session = currentSession(context) ?: return false
        val binding = fingerprint(session)
        if (prefs(context).getString(SESSION, null) != binding) return false
        val (status, body) = exchange("/api/notifications/$id", session, "GET")
        if (status != 200 || body == null || currentSession(context) != session || prefs(context).getString(SESSION, null) != binding) return false
        return JSONObject(body).let { it.optString("id") == id && it.has("read_at") && it.isNull("read_at") }
    }

    private fun exchange(path: String, token: String, method: String, body: String? = null): Pair<Int, String?> {
        val url = base()?.resolve(path) ?: error("Thiếu địa chỉ máy chủ NutriMate.")
        val request = Request.Builder().url(url).header("Authorization", "Bearer $token")
            .method(method, body?.toRequestBody(json)).build()
        return client.newCall(request).execute().use { it.code to it.body.string() }
    }

    fun queueRefresh(context: Context) {
        val work = OneTimeWorkRequestBuilder<PushRefreshWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(context).enqueueUniqueWork("nutrimate-fcm-registration", ExistingWorkPolicy.KEEP, work)
    }
}

class PushRefreshWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        try { PushEnrollment.refresh(applicationContext); Result.success() }
        catch (_: Exception) { if (runAttemptCount < 3) Result.retry() else Result.failure() }
    }
}
