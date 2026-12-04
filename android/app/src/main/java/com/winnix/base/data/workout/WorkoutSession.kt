package com.winnix.base.data.workout

import android.content.Context
import com.winnix.base.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import javax.inject.Inject
import javax.inject.Singleton
import androidx.core.content.edit

data class WorkoutSession(val baseUrl: String, val accessToken: String)

/** A supplies verified session credentials here. Identity ownership is enforced by the server. */
@Singleton
class WorkoutSessionManager @Inject constructor(@ApplicationContext context: Context) {
    private val preferences = context.getSharedPreferences("workout_development", Context.MODE_PRIVATE)
    private val mutable = MutableStateFlow<WorkoutSession?>(
        if (BuildConfig.DEBUG) preferences.getString("token", null)?.takeIf { it.isNotBlank() }?.let {
            WorkoutSession(preferences.getString("baseUrl", "http://10.0.2.2:3002/")!!, it)
        } else null
    )
    val session = mutable.asStateFlow()

    fun updateFromTeamSession(baseUrl: String, accessToken: String?) {
        mutable.value = accessToken?.takeIf { it.isNotBlank() }?.let { WorkoutSession(validateUrl(baseUrl), it) }
    }

    fun setDevelopmentSession(baseUrl: String, token: String) {
        check(BuildConfig.DEBUG) { "Development sessions are unavailable in this build." }
        if (token.isBlank()) {
            preferences.edit { remove("token") }
            mutable.value = null
            return
        }
        val validated = validateUrl(baseUrl)
        preferences.edit { putString("baseUrl", validated); putString("token", token.trim()) }
        mutable.value = token.trim().takeIf { it.isNotEmpty() }?.let { WorkoutSession(validated, it) }
    }

    private fun validateUrl(value: String): String {
        return normalizeWorkoutBaseUrl(value, allowHttp = BuildConfig.DEBUG)
    }
}

internal fun normalizeWorkoutBaseUrl(value: String, allowHttp: Boolean): String {
    val uri = try { java.net.URI(value.trim()) } catch (_: java.net.URISyntaxException) {
        throw IllegalArgumentException("Địa chỉ API không hợp lệ.")
    }
    require(uri.scheme == "https" || (allowHttp && uri.scheme == "http")) { "Địa chỉ API cần HTTPS; HTTP chỉ dùng cho debug cục bộ." }
    require(!uri.host.isNullOrBlank() && uri.userInfo == null && uri.query == null && uri.fragment == null) { "Địa chỉ API không hợp lệ." }
    return value.trim().trimEnd('/') + "/"
}
