package com.nutrimate.workout

import android.content.Context
import android.view.ViewGroup
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.view.PreviewView
import androidx.health.connect.client.PermissionController
import com.winnix.base.ui.product.WorkoutRunCamera
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.Promise
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject
import java.util.UUID

class WorkoutNativeModule : Module() {
    private val health by lazy { HealthExerciseReader(requireNotNull(appContext.reactContext)) }

    override fun definition() = ModuleDefinition {
        Name("WorkoutNative")
        AsyncFunction("healthStatus").Coroutine { -> health.status() }
        AsyncFunction("healthPreview") Coroutine { end: String, token: String? -> health.preview(end, token) }
        AsyncFunction("healthChangesToken").Coroutine { -> health.reserveChangesToken() }
        AsyncFunction("healthChanges") Coroutine { token: String -> health.changes(token) }
        AsyncFunction("requestHealthPermissions") { promise: Promise ->
            val activity = appContext.currentActivity as? AppCompatActivity
            if (activity == null) {
                promise.reject("ACTIVITY_UNAVAILABLE", "Không mở được yêu cầu Health Connect.", null)
                return@AsyncFunction
            }
            val key = "nutrimate.health." + UUID.randomUUID()
            val registry = activity.activityResultRegistry
            try {
                var cleanUp: (() -> Unit)? = null
                val launcher = registry.register(key, PermissionController.createRequestPermissionResultContract()) { result ->
                    cleanUp?.invoke()
                    promise.resolve(result.containsAll(health.permissions))
                }
                cleanUp = launcher::unregister
                try {
                    launcher.launch(health.permissions)
                } catch (error: Exception) {
                    launcher.unregister()
                    throw error
                }
            } catch (error: Exception) {
                promise.reject("HEALTH_PERMISSION_ERROR", "Không mở được yêu cầu Health Connect.", error)
            }
        }.runOnQueue(Queues.MAIN)
        View(WorkoutPoseView::class) {
            Events("onObservation", "onCaptureError")
            Prop("step") { view: WorkoutPoseView, step: String -> view.updateStep(step) }
            OnViewDestroys { view -> view.release() }
        }
    }
}

class WorkoutPoseView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
    override val shouldUseAndroidLayout = true
    private val onObservation by EventDispatcher()
    private val onCaptureError by EventDispatcher()
    private val preview = PreviewView(context).apply {
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FIT_CENTER
    }
    private var step: String? = null
    private var capture: WorkoutRunCamera? = null

    init {
        addView(preview, LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
    }

    fun updateStep(value: String) {
        if (step == value) return
        step = value
        release()
        if (isAttachedToWindow) begin()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        begin()
    }

    override fun onDetachedFromWindow() {
        release()
        super.onDetachedFromWindow()
    }

    private fun begin() {
        val value = step ?: return
        if (capture != null) return
        try {
            val activity = appContext.currentActivity as? AppCompatActivity
                ?: error("Camera cần màn hình Android đang hoạt động.")
            val camera = WorkoutRunCamera(
                activity,
                JSONObject(value),
                preview,
                onResult = { status, analysis, elapsed ->
                    onObservation(mapOf("status" to status.toString(), "analysis" to analysis.toString(), "elapsed" to elapsed))
                },
                onError = { message ->
                    onCaptureError(mapOf("message" to message))
                },
            )
            capture = camera
            addView(camera.bridge, LayoutParams(1, 1))
            camera.start()
        } catch (_: Exception) {
            release()
            onCaptureError(mapOf("message" to "Không mở được camera phân tích động tác."))
        }
    }

    fun release() {
        val camera = capture ?: return
        capture = null
        removeView(camera.bridge)
        camera.close()
    }
}
