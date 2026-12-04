package com.winnix.base.data.motion

import android.content.Context
import android.graphics.Bitmap
import android.os.SystemClock
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.winnix.base.domain.motion.*
import java.security.MessageDigest

/** All methods, including close, are called on a single analysis executor. */
class PoseProcessor(context: Context,val model: MotionModel,val mode: RunningMode=RunningMode.VIDEO): AutoCloseable {
    private val detector: PoseLandmarker
    val initializationMs: Long
    private var lastTimestamp=-1L
    init {
        val start=SystemClock.elapsedRealtime()
        val digest=MessageDigest.getInstance("SHA-256")
        context.assets.open(model.asset).use { input->val buffer=ByteArray(16384);while(true){val count=input.read(buffer);if(count<0)break;digest.update(buffer,0,count)} }
        val hash=digest.digest().joinToString(""){"%02x".format(it)}
        check(hash==model.sha256){"Mô hình trên máy không khớp phiên bản đã công bố."}
        detector=PoseLandmarker.createFromOptions(context,PoseLandmarker.PoseLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath(model.asset).build())
            .setRunningMode(mode).setNumPoses(2).setMinPoseDetectionConfidence(0.5f).setMinPosePresenceConfidence(0.5f).setMinTrackingConfidence(0.5f).build())
        initializationMs=SystemClock.elapsedRealtime()-start
    }
    fun detect(bitmap: Bitmap,timestampMs: Long=SystemClock.elapsedRealtime()): PoseObservation {
        // MPImage.close owns/recycles this bitmap. Callers must supply a fresh frame each time.
        check(!bitmap.isRecycled) { "Khung hình đã được giải phóng; cần khung mới." }
        val timestamp=maxOf(timestampMs,lastTimestamp+1);lastTimestamp=timestamp
        val start=SystemClock.elapsedRealtimeNanos()
        val image=BitmapImageBuilder(bitmap).build()
        try {
            val result=if(mode==RunningMode.IMAGE)detector.detect(image)else detector.detectForVideo(image,timestamp)
            val elapsed=(SystemClock.elapsedRealtimeNanos()-start)/1000000.0
            return PoseObservation(timestamp,bitmap.width,bitmap.height,result.landmarks().map { pose->pose.map { p->PosePoint(p.x(),p.y(),p.visibility().orElse(0f),p.presence().orElse(0f)) } },elapsed)
        }finally{image.close()}
    }
    override fun close(){detector.close()}
}
