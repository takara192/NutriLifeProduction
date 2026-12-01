package com.winnix.base.motion

import android.Manifest
import android.content.Intent
import android.graphics.BitmapFactory
import android.os.Build
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.click
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import com.winnix.base.R
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.winnix.base.data.motion.PoseProcessor
import com.winnix.base.data.workout.WorkoutSessionManager
import com.winnix.base.domain.motion.MotionModels
import com.winnix.base.ui.motion.MotionCaptureActivity
import dagger.hilt.android.EntryPointAccessors
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/** Hardware smoke/performance only. Repeated still image does not measure rep accuracy. */
@RunWith(AndroidJUnit4::class)
class MotionDeviceTest {
    @Test fun comparePinnedModelsOnSameDeviceAndInput() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val context=instrumentation.targetContext
        val bitmap=instrumentation.context.assets.open("sample_pose.jpg").use { BitmapFactory.decodeStream(it) }
        val results=JSONArray()
        for(mode in listOf(RunningMode.IMAGE,RunningMode.VIDEO))for(model in listOf(MotionModels.lite,MotionModels.full)) {
            PoseProcessor(context,model,mode).use { processor->
                repeat(5){processor.detect(bitmap.copy(android.graphics.Bitmap.Config.ARGB_8888,false))}
                val observations=(1..30).map { processor.detect(bitmap.copy(android.graphics.Bitmap.Config.ARGB_8888,false)) }
                assertTrue("Expected one 33-point pose in official sample",observations.all { it.poses.size==1&&it.poses[0].size==33 })
                val timings=observations.map { it.inferenceMs }.sorted()
                results.put(JSONObject().put("modelId",model.id).put("sha256",model.sha256).put("mode",mode.name)
                    .put("initializationMs",processor.initializationMs).put("runs",timings.size)
                    .put("meanMs",timings.average()).put("p95Ms",timings[kotlin.math.ceil(timings.size*.95).toInt()-1])
                    .put("detectedPoseFrames",observations.count { it.poses.size==1 }))
            }
        }
        bitmap.recycle()
        val report=JSONObject().put("manufacturer",Build.MANUFACTURER).put("device",Build.MODEL)
            .put("sdk",Build.VERSION.SDK_INT).put("createdAt",java.time.Instant.now().toString())
            .put("input","official sample_pose.jpg, repeated still image; no labeled movement")
            .put("results",results)
        File(context.filesDir,"motion-device-benchmark.json").writeText(report.toString(2))
    }

    @Test fun cameraProducesFramesAndLoadsModelOnConnectedDevice() = withCaptureScenario { scenario ->
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        var frames=0;val deadline=System.currentTimeMillis()+25000
        while(frames<8&&System.currentTimeMillis()<deadline){Thread.sleep(300);scenario.onActivity { frames=it.processedFrames.get() }}
        assertTrue("Camera and model must process at least eight actual frames",frames>=8)
        File(context.filesDir,"motion-camera-smoke.json").writeText(JSONObject().put("device",Build.MODEL)
            .put("sdk",Build.VERSION.SDK_INT).put("processedFrames",frames).put("humanAccuracyTest",false).toString(2))
    }

    @Test fun prepareThenCancelReleasesLeaseWithoutStartingCount() = withCaptureScenario { _ ->
        val end=System.currentTimeMillis()+25000
        while(true){try{onView(withId(R.id.startButton)).check(matches(isEnabled()));break}catch(e: AssertionError){if(System.currentTimeMillis()>end)throw e;Thread.sleep(150)}}
        onView(withId(R.id.audioEnabled)).check(matches(isChecked())).perform(click())
        onView(withId(R.id.startButton)).perform(click())
        val deadline=System.currentTimeMillis()+10000
        while(true){try{onView(withId(R.id.pauseButton)).check(matches(withText("Hủy chuẩn bị"))).check(matches(isEnabled()));break}catch(e: AssertionError){if(System.currentTimeMillis()>deadline)throw e;Thread.sleep(100)}}
        onView(withId(R.id.counter)).check(matches(withSubstring("0 lần")))
        onView(withId(R.id.pauseButton)).perform(click())
        Thread.sleep(500);onView(withId(R.id.startButton)).check(matches(isEnabled()))
        val connection=URL("http://127.0.0.1:3000/api/v1/motion-leases/current").openConnection() as HttpURLConnection
        connection.setRequestProperty("Authorization","Bearer dev-alice-token")
        val released=try { JSONObject(connection.inputStream.bufferedReader().readText()).isNull("data") } finally { connection.disconnect() }
        assertTrue("Cancellation must release backend camera lease",released)
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        File(context.filesDir,"motion-preflight-smoke.json").writeText(JSONObject().put("prepareBeforeCounting",true).put("cancelReleasedLease",released).put("audioTogglePresent",true).put("humanAccuracyTest",false).toString(2))
    }

    private fun withCaptureScenario(block: (ActivityScenario<MotionCaptureActivity>)->Unit) {
        val instrumentation=InstrumentationRegistry.getInstrumentation();val context=instrumentation.targetContext
        val sessions=EntryPointAccessors.fromApplication(context,MotionTestDependencies::class.java).sessions()
        val old=sessions.session.value
        try {
            sessions.setDevelopmentSession("http://127.0.0.1:3000/","dev-alice-token")
            val connection=URL("http://127.0.0.1:3000/api/v1/workout-context").openConnection() as HttpURLConnection
            connection.setRequestProperty("Authorization","Bearer dev-alice-token");connection.connectTimeout=10000;connection.readTimeout=10000
            val scope=try { JSONObject(connection.inputStream.bufferedReader().readText()).getJSONObject("data").getString("storageScope") } finally { connection.disconnect() }
            instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} ${Manifest.permission.CAMERA}").close()
            val intent=Intent(context,MotionCaptureActivity::class.java).putExtra(MotionCaptureActivity.EXERCISE,"squat")
                .putExtra(MotionCaptureActivity.CAPTURE,UUID.randomUUID().toString()).putExtra(MotionCaptureActivity.OWNER,scope)
            ActivityScenario.launch<MotionCaptureActivity>(intent).use { scenario->
                block(scenario)
            }
        } finally {
            if(old!=null)sessions.setDevelopmentSession(old.baseUrl,old.accessToken)
            else sessions.setDevelopmentSession("http://127.0.0.1:3000/","")
        }
    }
}
