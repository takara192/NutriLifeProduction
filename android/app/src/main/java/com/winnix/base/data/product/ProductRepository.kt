package com.winnix.base.data.product

import android.content.Context
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
import com.winnix.base.BuildConfig
import com.winnix.base.data.remote.weeklyplan.ApiSession
import com.winnix.base.data.workout.WorkoutSessionManager
import dagger.hilt.android.qualifiers.ApplicationContext
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.inject.Inject
import javax.inject.Singleton
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import okhttp3.Call
import okhttp3.Callback
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject

class ProductRequestError(val status: Int, message: String) : IOException(message)

@Singleton
class ProductRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    client: OkHttpClient,
    private val session: ApiSession,
    private val workoutSession: WorkoutSessionManager,
) {
    private val preferences = context.getSharedPreferences("native_product", Context.MODE_PRIVATE)
    private val keyName = "NutriMateNativeSession"
    private val origin = BuildConfig.BASE_URL.trimEnd('/')
    private val transport = client.newBuilder().followRedirects(false).readTimeout(150, TimeUnit.SECONDS).build()

    internal fun savedToken(): String? {
        val encoded = preferences.getString("session", null) ?: return null
        if (preferences.getString("origin", null) != origin) return null
        return runCatching {
            val blob = Base64.decode(encoded, Base64.NO_WRAP)
            Cipher.getInstance("AES/GCM/NoPadding").apply {
                init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, blob.copyOfRange(0, 12)))
            }.doFinal(blob.copyOfRange(12, blob.size)).decodeToString()
        }.getOrElse { preferences.edit { remove("session") }; null }
    }

    suspend fun restore(): JSONObject? {
        val saved = withContext(Dispatchers.IO) { savedToken() } ?: return null
        updateSession(saved)
        return try {
            json("/api/auth/me")
        } catch (failure: ProductRequestError) {
            if (failure.status != 401) throw failure
            clearSession()
            null
        }
    }

    suspend fun signIn(email: String, password: String): JSONObject {
        val account = json("/api/auth/login", "POST", JSONObject()
            .put("email", email).put("password", password).put("client", "mobile"))
        return saveAccount(account)
    }

    suspend fun startGoogle(): Uri {
        val verifier = Base64.encodeToString(ByteArray(32).also(SecureRandom()::nextBytes),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val challenge = Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(verifier.encodeToByteArray()),
            Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val reply = json("/api/auth/google/start", "POST", JSONObject().put("client", "mobile")
            .put("handoff_challenge", challenge))
        val url = Uri.parse(reply.getString("authorization_url"))
        require(url.scheme == "https" || BuildConfig.DEBUG && url.scheme == "http") { "Địa chỉ đăng nhập Google không hợp lệ." }
        require(url.host != null && url.userInfo == null) { "Địa chỉ đăng nhập Google không hợp lệ." }
        preferences.edit { putString("google_verifier", verifier); putString("google_origin", origin) }
        return url
    }

    suspend fun finishGoogle(code: String): JSONObject {
        require(code.matches(Regex("[A-Za-z0-9_-]{40,128}"))) { "Mã đăng nhập Google không hợp lệ." }
        check(preferences.getString("google_origin", null) == origin) { "Hãy bắt đầu đăng nhập Google lại." }
        val verifier = preferences.getString("google_verifier", null) ?: error("Hãy bắt đầu đăng nhập Google lại.")
        val account = json("/api/auth/google/exchange", "POST", JSONObject().put("code", code).put("verifier", verifier))
        preferences.edit { remove("google_verifier"); remove("google_origin") }
        return saveAccount(account)
    }

    private suspend fun saveAccount(account: JSONObject): JSONObject {
        val token = account.getString("token")
        withContext(Dispatchers.IO) {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
            val blob = cipher.iv + cipher.doFinal(token.encodeToByteArray())
            preferences.edit { putString("session", Base64.encodeToString(blob, Base64.NO_WRAP)); putString("origin", origin) }
        }
        updateSession(token)
        return account
    }

    fun clearSession() {
        preferences.edit { remove("session"); remove("origin"); remove("google_verifier"); remove("google_origin") }
        updateSession(null)
        NotificationManagerCompat.from(context).cancelAll()
    }

    private fun updateSession(token: String?) {
        session.update(token)
        workoutSession.updateFromTeamSession("$origin/native-workout/", token)
    }

    private fun key(): SecretKey {
        val storage = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (storage.getKey(keyName, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(keyName, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    suspend fun json(path: String, method: String = "GET", payload: JSONObject? = null): JSONObject =
        request(path, method, payload?.toString()?.toRequestBody("application/json".toMediaType())) as? JSONObject
            ?: throw IOException("Phản hồi máy chủ không hợp lệ.")

    suspend fun list(path: String): JSONArray = request(path) as? JSONArray
        ?: throw IOException("Danh sách từ máy chủ không hợp lệ.")

    suspend fun analyzeMeal(uri: Uri, description: String): JSONObject {
        val image = withContext(Dispatchers.IO) {
            context.contentResolver.openInputStream(uri)?.use { input ->
                val output = ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    require(output.size() + count <= 8 * 1024 * 1024) { "Ảnh phải nhỏ hơn hoặc bằng 8 MB." }
                    output.write(buffer, 0, count)
                }
                output.toByteArray()
            } ?: throw IOException("Không đọc được ảnh.")
        }
        val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
        val form = MultipartBody.Builder().setType(MultipartBody.FORM)
            .addFormDataPart("description", description)
            .addFormDataPart("image", "meal", image.toRequestBody(mime.toMediaType())).build()
        return request("/api/meal-analyses", "POST", form) as JSONObject
    }

    private suspend fun request(path: String, method: String = "GET", body: RequestBody? = null): Any {
        require(path.startsWith("/api/") || path.startsWith("/native-workout/"))
        val payload = body ?: if (method in setOf("POST", "PUT", "PATCH")) ByteArray(0).toRequestBody() else null
        val request = Request.Builder().url(origin + path).method(method, payload).build()
        return suspendCancellableCoroutine { continuation ->
            val call = transport.newCall(request)
            continuation.invokeOnCancellation { call.cancel() }
            call.enqueue(object : Callback {
                override fun onFailure(call: Call, e: IOException) {
                    if (continuation.isActive) continuation.resumeWithException(e)
                }

                override fun onResponse(call: Call, response: Response) {
                    continuation.resumeWith(runCatching {
                        response.use {
                            val text = it.body.string()
                            if (!it.isSuccessful) {
                                val message = runCatching {
                                    val error = JSONObject(text)
                                    error.optString("message").ifBlank { error.optJSONObject("error")?.optString("message").orEmpty() }
                                }.getOrNull()
                                throw ProductRequestError(it.code, message?.takeIf(String::isNotBlank)
                                    ?: "Máy chủ trả về lỗi ${it.code}.")
                            }
                            when {
                                text.isBlank() -> JSONObject()
                                text.trimStart().startsWith("[") -> JSONArray(text)
                                else -> JSONObject(text)
                            }
                        }
                    })
                }
            })
        }
    }
}
