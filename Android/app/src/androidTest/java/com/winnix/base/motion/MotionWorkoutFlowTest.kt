package com.winnix.base.motion

import androidx.fragment.app.Fragment
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.winnix.base.domain.motion.*
import com.winnix.base.domain.workout.*
import com.winnix.base.ui.core.MainActivity
import com.winnix.base.ui.workout.WorkoutFragment
import com.winnix.base.ui.workout.WorkoutViewModel
import dagger.hilt.android.EntryPointAccessors
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Injects synthetic angle observations, then exercises the real parent ViewModel and HTTP serializer. */
@RunWith(AndroidJUnit4::class)
class MotionWorkoutFlowTest {
    private fun descendants(f: Fragment): List<Fragment> = listOf(f)+f.childFragmentManager.fragments.flatMap(::descendants)
    private fun awaitReady(scenario: ActivityScenario<MainActivity>): WorkoutViewModel {
        var vm: WorkoutViewModel?=null;var ready=false;val deadline=System.currentTimeMillis()+20000
        while(!ready&&System.currentTimeMillis()<deadline){
            scenario.onActivity { activity->
                val fragment=activity.supportFragmentManager.fragments.flatMap(::descendants).filterIsInstance<WorkoutFragment>().firstOrNull()
                if(fragment!=null){vm=ViewModelProvider(fragment)[WorkoutViewModel::class.java];ready=vm!!.uiState.value.catalog.isNotEmpty()&&!vm!!.locked}
            };if(!ready)Thread.sleep(150)
        }
        assertTrue("Workout catalog ready",ready);return vm!!
    }
    private fun synthetic(target: WorkoutViewModel.CameraLaunch): MotionCaptureResult {
        var time=0L;val engine=MotionEngine(MotionSnapshot(target.captureId,target.exercise,MotionModels.lite.id,"BACK"))
        engine.start(0,"2026-11-29T00:00:00Z")
        for(angle in listOf(175.0,85.0,175.0))repeat(15){time+=60;engine.feed(time,MotionFeatures(angle,180.0,"LEFT",true),20.0)}
        engine.finish(time+1,"2026-11-29T00:00:10Z")
        assertEquals(1,engine.analysis()!!.machineReps)
        return MotionCaptureResult(engine.analysis()!!,2)
    }
    @Test fun syntheticCameraResultPersistsInCorrectSetsAndSurvivesConfirmationEdit() {
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val dependencies=EntryPointAccessors.fromApplication(context,MotionTestDependencies::class.java)
        val sessions=dependencies.sessions();val old=sessions.session.value
        sessions.setDevelopmentSession("http://127.0.0.1:3000/","dev-alice-token")
        try {ActivityScenario.launch(MainActivity::class.java).use { scenario->
            val vm=awaitReady(scenario);val name="Android synthetic camera · ${System.currentTimeMillis()}"
            scenario.onActivity {
                check(!vm.uiState.value.hasRecovery){"Existing device draft must be preserved; resolve it before running this test."}
                vm.start();vm.editDraft { it.copy(name=name,date="2026-11-29",time="07:00",minutes="30") }
                for((index,code) in listOf("squat","push_up").withIndex()){
                    vm.choose(vm.uiState.value.catalog.first { it.code==code })
                    vm.applyCamera(synthetic(vm.prepareCamera(index,0)!!))
                    vm.addSet(index);vm.applyCamera(synthetic(vm.prepareCamera(index,1)!!))
                }
                vm.showReview();assertNotNull(vm.review);vm.save()
            }
            var saved: WorkoutDetail?=null;val deadline=System.currentTimeMillis()+20000
            while(saved==null&&System.currentTimeMillis()<deadline){scenario.onActivity {saved=vm.uiState.value.detail?.takeIf { it.name==name&&!vm.locked };if(vm.uiState.value.error!=null)throw AssertionError(vm.uiState.value.error)};if(saved==null)Thread.sleep(150)}
            val w=saved!!;assertEquals(2,w.items.size);assertEquals(4,w.overview.confirmedSetCount)
            assertTrue(w.items.flatMap { it.sets }.all { it.confirmedReps==2L&&it.analysis?.machineReps==1 })
            val repository=dependencies.workouts();val session=sessions.session.value!!
            runBlocking {
                val draft=w.toDraft().let { d->d.copy(items=d.items.mapIndexed { index,item->if(index==0)item.copy(sets=item.sets.mapIndexed { si,s->if(si==0)s.copy(reps="3")else s })else item }) }
                val edited=repository.update(session,w.id,w.revision,java.util.UUID.randomUUID().toString(),draft.toRequest(vm.uiState.value.catalog))
                assertEquals(1,edited.items[0].sets[0].analysis!!.machineReps);assertEquals(3L,edited.items[0].sets[0].confirmedReps)
                File(context.filesDir,"motion-android-interop.json").writeText(JSONObject().put("workoutId",w.id).put("name",name).put("revision",edited.revision).put("fixture","synthetic features through parent VM, not human accuracy").toString(2))
            }
        }}finally{if(old!=null)sessions.setDevelopmentSession(old.baseUrl,old.accessToken)else sessions.setDevelopmentSession("http://127.0.0.1:3000/","")}
    }
    @Test fun prepareManualDeviceDemo() {
        org.junit.Assume.assumeTrue("Explicit opt-in demo preparation only",InstrumentationRegistry.getArguments().getString("prepareMotionDemo")=="true")
        val context=InstrumentationRegistry.getInstrumentation().targetContext
        val dependencies=EntryPointAccessors.fromApplication(context,MotionTestDependencies::class.java)
        dependencies.sessions().setDevelopmentSession("http://127.0.0.1:3000/","dev-alice-token")
        ActivityScenario.launch(MainActivity::class.java).use { scenario->
            val vm=awaitReady(scenario)
            scenario.onActivity {
                if(!vm.uiState.value.hasRecovery){
                    vm.start();vm.editDraft { it.copy(name="Thử camera trên Pixel 4 XL",minutes="30") }
                    vm.choose(vm.uiState.value.catalog.first { it.code=="squat" })
                    vm.choose(vm.uiState.value.catalog.first { it.code=="push_up" })
                }
            }
        }
    }
}
