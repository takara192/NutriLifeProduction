package com.winnix.base.motion

import android.Manifest
import android.content.Intent
import android.view.WindowManager
import androidx.fragment.app.Fragment
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.winnix.base.domain.motion.*
import com.winnix.base.domain.workout.*
import com.winnix.base.ui.core.MainActivity
import com.winnix.base.ui.motion.*
import com.winnix.base.ui.health.HealthConnectActivity
import com.winnix.base.ui.workout.*
import dagger.hilt.android.EntryPointAccessors
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.hamcrest.Matchers.not
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.UUID

/** Hardware/serialization fixtures, never presented as human motion accuracy. Uses Bob, preserves Alice. */
@RunWith(AndroidJUnit4::class) class NineExerciseDeviceTest {
    private val instrumentation get()=InstrumentationRegistry.getInstrumentation()
    private val context get()=instrumentation.targetContext
    private fun dependencies()=EntryPointAccessors.fromApplication(context,MotionTestDependencies::class.java)
    private fun descendants(f: Fragment): List<Fragment> = listOf(f)+f.childFragmentManager.fragments.flatMap(::descendants)
    private fun workoutScenario() = ActivityScenario.launch<MainActivity>(Intent(context, MainActivity::class.java)
        .putExtra(MainActivity.OPEN_WORKOUT, true)).also { keepScreenOn(it) }
    private fun <T : android.app.Activity> keepScreenOn(scenario: ActivityScenario<T>) {
        scenario.onActivity { it.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }
    private fun ready(s: ActivityScenario<MainActivity>): WorkoutViewModel {var vm: WorkoutViewModel?=null;var ready=false;val end=System.currentTimeMillis()+20000;while(!ready&&System.currentTimeMillis()<end){s.onActivity {activity->val f=activity.supportFragmentManager.fragments.flatMap(::descendants).filterIsInstance<WorkoutFragment>().firstOrNull();if(f!=null){vm=ViewModelProvider(f)[WorkoutViewModel::class.java];ready=vm!!.uiState.value.catalog.size==9&&!vm!!.locked}};if(!ready)Thread.sleep(100)};assertTrue(ready);return vm!!}
    private fun <T> bob(block: ()->T): T {val sessions=dependencies().sessions();val old=sessions.session.value;sessions.setDevelopmentSession("http://127.0.0.1:3000/","dev-bob-token");return try{block()}finally{if(old!=null)sessions.setDevelopmentSession(old.baseUrl,old.accessToken)else sessions.setDevelopmentSession("http://127.0.0.1:3000/","")}}
    private fun synthetic(t: WorkoutViewModel.CameraLaunch): MotionCaptureResult {
        val e=MotionEngine(MotionSnapshot(t.captureId,t.exercise,MotionModels.lite.id,"BACK",algorithmVersion=CURRENT_MOTION_ALGORITHM));var now=0L;e.start(0,"2026-11-29T00:00:00Z")
        val angles=when(t.exercise){"jumping_jack"->listOf(0.0,170.0,0.0);"glute_bridge"->listOf(110.0,175.0,110.0);"plank"->listOf(90.0,90.0,90.0);else->listOf(175.0,85.0,175.0)}
        for(a in angles)repeat(20){now+=60;e.feed(now,MotionFeatures(a,180.0,"BOTH",true),30.0)}
        e.finish(now+1,"2026-11-29T00:00:10Z");val a=e.analysis()!!;return if(a.measurement=="HOLD")MotionCaptureResult(a,0,4)else MotionCaptureResult(a,2)
    }
    @Test fun allNineEntriesPersistThroughParentAndRealApi()=bob {
        workoutScenario().use {scenario->val vm=ready(scenario);val name="Nine exercise synthetic · ${System.currentTimeMillis()}"
            scenario.onActivity {
                check(!vm.uiState.value.hasRecovery){"Preserve Bob's existing local draft; resolve it before running this fixture."}
                vm.start();vm.editDraft {it.copy(name=name,date="2026-11-29",time="07:00",minutes="30")}
                for((index,profile) in ExerciseProfiles.all.withIndex()){vm.choose(vm.uiState.value.catalog.first {it.code==profile.code});vm.applyCamera(synthetic(vm.prepareCamera(index,0)!!))}
                for((offset,code) in listOf("walking","running","cycling").withIndex()){val index=6+offset;vm.choose(vm.uiState.value.catalog.first {it.code==code});val target=vm.prepareTimer(index)!!;val timer=ActivityTimerEngine(ActivityTimerSnapshot(target.captureId,code));timer.start(0,"2026-11-29T00:00:00Z");timer.finish(2001,"2026-11-29T00:00:10Z");vm.applyTimer(ActivityTimerResult(timer.evidence()!!,3))}
                vm.showReview();assertNotNull(vm.review);vm.save()
            }
            var saved: WorkoutDetail?=null;val end=System.currentTimeMillis()+20000
            while(saved==null&&System.currentTimeMillis()<end){scenario.onActivity {if(vm.uiState.value.error!=null)throw AssertionError(vm.uiState.value.error);saved=vm.uiState.value.detail?.takeIf {it.name==name&&!vm.locked}};if(saved==null)Thread.sleep(150)}
            val w=saved!!;assertEquals(9,w.items.size);assertEquals(6,w.overview.confirmedSetCount);assertEquals(3,w.items.count {it.timer!=null});assertEquals(1,w.items.flatMap {it.sets}.count {it.analysis?.hold!=null})
            File(context.filesDir,"nine-android-interop.json").writeText(JSONObject().put("workoutId",w.id).put("name",name).put("revision",w.revision).put("fixture","synthetic features; actual Android parent, serializer and API; no human accuracy").toString(2))
        }
    }
    @Test fun eachCameraProfileLoadsOnActualDevice()=bob {
        val session=dependencies().sessions().session.value!!;val scope=runBlocking {dependencies().workouts().context(session).storageScope}
        instrumentation.uiAutomation.executeShellCommand("pm grant ${context.packageName} ${Manifest.permission.CAMERA}").close()
        val outcomes=org.json.JSONArray()
        for(profile in ExerciseProfiles.all){val intent=Intent(context,MotionCaptureActivity::class.java).putExtra(MotionCaptureActivity.EXERCISE,profile.code).putExtra(MotionCaptureActivity.OWNER,scope).putExtra(MotionCaptureActivity.CAPTURE,UUID.randomUUID().toString())
            ActivityScenario.launch<MotionCaptureActivity>(intent).use {scenario->keepScreenOn(scenario);var frames=0;val end=System.currentTimeMillis()+20000;while(frames<4&&System.currentTimeMillis()<end){Thread.sleep(200);scenario.onActivity {frames=it.processedFrames.get()}};assertTrue("Frames for ${profile.code}",frames>=4);outcomes.put(JSONObject().put("exercise",profile.code).put("frames",frames))}
        }
        File(context.filesDir,"nine-camera-smoke.json").writeText(JSONObject().put("device",android.os.Build.MODEL).put("profiles",outcomes).put("humanAccuracyTest",false).toString(2))
    }
    @Test fun timerPausesAndRecoversAndHealthUnavailableDoesNotBlockApp()=bob {
        val session=dependencies().sessions().session.value!!;val scope=runBlocking {dependencies().workouts().context(session).storageScope}
        val intent=Intent(context,ActivityTimerActivity::class.java).putExtra(MotionCaptureActivity.EXERCISE,"walking").putExtra(MotionCaptureActivity.OWNER,scope).putExtra(MotionCaptureActivity.CAPTURE,UUID.randomUUID().toString())
        ActivityScenario.launch<ActivityTimerActivity>(intent).use {s->
            keepScreenOn(s)
            val end=System.currentTimeMillis()+10000;while(true){try{onView(withText("Bắt đầu / Tiếp tục")).check(matches(isEnabled()));break}catch(e: AssertionError){if(System.currentTimeMillis()>end)throw e;Thread.sleep(100)}}
            onView(withText("Bắt đầu / Tiếp tục")).perform(click());Thread.sleep(1800);onView(withText("Tạm dừng")).perform(click());s.recreate();Thread.sleep(600);onView(withText("Bắt đầu / Tiếp tục")).check(matches(isEnabled()));onView(withText("Kết thúc")).perform(click());onView(withHint("Số giây bạn xác nhận")).perform(replaceText("3"),closeSoftKeyboard());onView(withText("Xác nhận hoạt động")).perform(click())
        }
        val expectMissingProvider = InstrumentationRegistry.getArguments().getString("expectMissingHealthProvider") == "true"
        ActivityScenario.launch(HealthConnectActivity::class.java).use { scenario ->
            keepScreenOn(scenario)
            Thread.sleep(1500)
            onView(withText("Kết nối Health Connect")).check(matches(isDisplayed()))
            if (expectMissingProvider) {
                onView(withText("Cần cài/cập nhật Health Connect. Android 9–13 dùng ứng dụng từ Google Play."))
                    .check(matches(isDisplayed()))
                onView(withText("Cấp / kiểm tra quyền đọc buổi")).check(matches(not(isEnabled())))
                onView(withText("Xem trước buổi trong khoảng ngày")).check(matches(not(isEnabled())))
                onView(withText("Nhập những buổi đã chọn")).check(matches(not(isEnabled())))
            }
        }
        File(context.filesDir,"nine-timer-health-smoke.json").writeText(JSONObject().put("timerPauseRecovery",true)
            .put("healthScreenOpened",true).put("missingProviderGuardVerified",expectMissingProvider)
            .put("realHealthSourceImport","NOT_TESTED").toString(2))
    }
    @Test fun reportSourceSelectorKeepsExternalAndInternalScopesSeparate()=bob {
        workoutScenario().use {scenario->val vm=ready(scenario);scenario.onActivity {vm.showReport()};val end=System.currentTimeMillis()+15000;var loaded=false
            while(!loaded&&System.currentTimeMillis()<end){scenario.onActivity {if(vm.uiState.value.error!=null)throw AssertionError(vm.uiState.value.error);loaded=vm.uiState.value.combined!=null&&!vm.locked};if(!loaded)Thread.sleep(100)}
            assertTrue(loaded);onView(withText("Nguồn: Mọi nguồn đủ điều kiện")).perform(scrollTo(),click());onView(withText("Health Connect")).perform(click());onView(withText("Nguồn: Health Connect")).perform(scrollTo()).check(matches(isDisplayed()));onView(withText("0 buổi · nguồn đã chọn")).perform(scrollTo()).check(matches(isDisplayed()))
            File(context.filesDir,"nine-report-filter-smoke.json").writeText(JSONObject().put("sourceFilter",true).put("externalCount",0).put("sourceData","none; not a real Health Connect import").toString(2))
        }
    }
}
