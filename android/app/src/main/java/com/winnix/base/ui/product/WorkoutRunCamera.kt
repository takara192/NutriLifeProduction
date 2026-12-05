package com.winnix.base.ui.product

import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.view.View
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.winnix.base.data.motion.PoseProcessor
import com.winnix.base.domain.motion.MotionModels
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

internal class WorkoutRunCamera(
    private val activity: AppCompatActivity,
    private val step: JSONObject,
    val preview: PreviewView,
    private val onResult: (JSONObject, JSONObject, Int) -> Unit,
    private val onError: (String) -> Unit,
) : AutoCloseable {
    private val worker = Executors.newSingleThreadExecutor()
    private val evaluating = AtomicBoolean(false)
    private var provider: ProcessCameraProvider? = null
    private var analyzer: ImageAnalysis? = null
    private var cameraPreview: Preview? = null
    private var processor: PoseProcessor? = null
    @Volatile private var closed = false
    private var bridgeStart: Long? = null
    private var firstFrame = 0L
    private var frames = 0
    val bridge = WebView(activity).apply {
        visibility = View.GONE
        settings.javaScriptEnabled = true
        settings.blockNetworkLoads = true
        settings.allowFileAccess = false
        settings.allowContentAccess = false
        webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) {
                if (closed) return
                val script = activity.assets.open("workout-pose.mjs").bufferedReader().use { it.readText() }.replace("export ", "")
                view.evaluateJavascript("$script\nwindow.workoutPose = new WorkoutPoseCounter($step);") { if (!closed) initialize() }
            }
        }
    }
    fun start() { bridge.loadDataWithBaseURL(null, "<!doctype html><title>Pose</title>", "text/html", "UTF-8", null) }
    private fun fail(message: String) = activity.runOnUiThread { if (!closed) onError(message) }
    private fun initialize() {
        worker.execute {
            try {
                processor = PoseProcessor(activity.applicationContext, MotionModels.lite)
                activity.runOnUiThread { if (!closed) bind() }
            } catch (_: Exception) { fail("Không tải được bộ phân tích camera.") }
        }
    }
    private fun bind() {
        val future = ProcessCameraProvider.getInstance(activity)
        future.addListener({
            if (closed) return@addListener
            try {
                val cameraProvider = future.get()
                provider = cameraProvider
                val selector = if (cameraProvider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA))
                    CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
                val useCase = Preview.Builder().build().also { it.setSurfaceProvider(preview.surfaceProvider) }
                cameraPreview = useCase
                val analysis = ImageAnalysis.Builder().setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
                analyzer = analysis
                analysis.setAnalyzer(worker) { image ->
                    if (closed || !evaluating.compareAndSet(false, true)) {
                        image.close()
                        return@setAnalyzer
                    }
                    var bitmap: Bitmap? = null
                    var rotated: Bitmap? = null
                    try {
                        bitmap = image.toBitmap()
                        rotated = if (image.imageInfo.rotationDegrees == 0) bitmap else Bitmap.createBitmap(bitmap, 0, 0,
                            bitmap.width, bitmap.height, Matrix().apply { postRotate(image.imageInfo.rotationDegrees.toFloat()) }, true)
                        val detected = checkNotNull(processor).detect(rotated, SystemClock.elapsedRealtime())
                        val poses = JSONArray()
                        detected.poses.forEach { pose -> poses.put(JSONArray().apply {
                            pose.forEach { point ->
                                put(JSONObject().put("x", point.x.toDouble()).put("y", point.y.toDouble())
                                    .put("visibility", point.visibility.toDouble()).put("presence", point.presence.toDouble()))
                            }
                        }) }
                        val time = detected.timestampMs
                        val aspect = detected.width.toDouble() / detected.height
                        activity.runOnUiThread {
                            if (closed) return@runOnUiThread
                            if (firstFrame == 0L) firstFrame = time
                            frames++
                            if (time - firstFrame > 3500 && frames * 1000.0 / (time - firstFrame) < 10) {
                                onError("Camera xử lý dưới 10 khung/giây.")
                                return@runOnUiThread
                            }
                            bridge.evaluateJavascript("(() => {const status = workoutPose.update($poses,$time,$aspect); return {status,analysis:workoutPose.result()};})()") { raw ->
                                evaluating.set(false)
                                if (closed) return@evaluateJavascript
                                try {
                                    val response = JSONObject(raw)
                                    val status = response.getJSONObject("status")
                                    if (status.optBoolean("running") && bridgeStart == null) bridgeStart = time
                                    val seconds = ((time - (bridgeStart ?: time) + 999) / 1000).toInt()
                                    val fps = (frames * 1000.0 / (time - firstFrame).coerceAtLeast(1)).toInt().coerceIn(0, 240)
                                    val analysis = response.getJSONObject("analysis").put("platform", "ANDROID")
                                        .put("model", "pose-landmarker-lite").put("averageFps", fps)
                                    onResult(status, analysis, seconds)
                                } catch (_: Exception) { onError("Bộ phân tích chưa đọc được khung hình.") }
                            }
                        }
                    } catch (_: Exception) {
                        evaluating.set(false)
                        fail("Không đọc được khung hình camera.")
                    } finally {
                        if (rotated !== bitmap) rotated?.recycle()
                        bitmap?.recycle()
                        image.close()
                    }
                }
                cameraProvider.bindToLifecycle(activity, selector, useCase, analysis)
            } catch (_: Exception) { onError("Chưa mở được camera.") }
        }, ContextCompat.getMainExecutor(activity))
    }
    override fun close() {
        if (closed) return
        closed = true
        analyzer?.clearAnalyzer()
        val cases = listOfNotNull(cameraPreview, analyzer)
        if (cases.isNotEmpty()) provider?.unbind(*cases.toTypedArray())
        bridge.stopLoading()
        bridge.destroy()
        worker.execute { processor?.close(); processor = null }
        worker.shutdown()
    }
}
