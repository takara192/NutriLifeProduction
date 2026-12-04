package com.winnix.base.data.remote.weeklyplan

import java.util.concurrent.atomic.AtomicReference
import javax.inject.Inject
import javax.inject.Singleton

/** A supplies a device token after login/restore, and clears it on logout. Never bundled in the APK. */
@Singleton
class ApiSession @Inject constructor() {
    private val token = AtomicReference<String?>(null)

    fun currentToken(): String? = token.get()

    fun update(value: String?) {
        require(value == null || (value.isNotBlank() && value.none { it.isWhitespace() || it.isISOControl() }))
        token.set(value)
    }

    fun clearIfCurrent(value: String) { token.compareAndSet(value, null) }
}
