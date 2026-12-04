package com.winnix.base.domain.motion

import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

/** Synthetic features exercise counter rules; these are NOT human movement accuracy measurements. */
class MotionEngineTest {
    private class Trial(code: String="squat") {
        var time=0L
        val engine=MotionEngine(MotionSnapshot(UUID.randomUUID().toString(),code,MotionModels.lite.id,"BACK"))
        init { engine.start(time,"2026-11-29T00:00:00Z") }
        fun hold(angle: Double,frames: Int=10,reliable: Boolean=true,alignment: Double=180.0) {
            repeat(frames){ time+=60; engine.feed(time,MotionFeatures(angle,alignment,"LEFT",reliable),15.0) }
        }
        fun rep(bottom: Double=85.0,reliable: Boolean=true,alignment: Double=180.0){hold(175.0);hold(bottom,15,reliable,alignment);hold(175.0,15,reliable,alignment)}
        fun finish(): MotionAnalysis { engine.finish(time+1,"2026-11-29T00:10:00Z");return engine.analysis()!! }
    }
    @Test fun completeCyclesCountOnceAndStayStillDoesNotCount() {
        val t=Trial();t.hold(175.0,50);assertEquals(0,t.engine.display(t.time).repetitions)
        t.rep();t.rep();t.hold(175.0,50)
        val a=t.finish();assertEquals(2,a.machineReps);assertEquals(2,a.meetsCriteriaReps)
        assertEquals(a,Json.decodeFromString<MotionAnalysis>(Json.encodeToString(a)))
        assertTrue(Json.encodeToString(a).contains("algorithmVersion"))
    }
    @Test fun partialCyclesAndTremorDoNotCount() {
        val t=Trial();repeat(5){t.hold(175.0);t.hold(140.0)};t.hold(175.0)
        assertEquals(0,t.finish().machineReps)
    }
    @Test fun missingPersonOrLongGapDiscardsPartialCycleAndRequiresTop() {
        val t=Trial();t.hold(175.0);t.hold(85.0,15)
        t.time+=60;t.engine.feed(t.time,null,15.0,2)
        t.hold(85.0);t.hold(175.0,15)
        assertEquals(0,t.engine.display(t.time).repetitions)
        t.rep();t.hold(85.0,15);t.time+=1000;t.engine.feed(t.time,MotionFeatures(85.0,180.0,"LEFT",true))
        t.hold(175.0,15)
        val a=t.finish();assertEquals(1,a.machineReps);assertEquals(2,a.observationGaps)
    }
    @Test fun pauseExcludesRestAndDiscardsHalfFinishedCycle() {
        val t=Trial();t.hold(175.0);t.hold(85.0,15);val before=t.time
        t.engine.pause(t.time);t.time+=10000;t.engine.start(t.time)
        t.hold(85.0);t.hold(175.0,15);assertEquals(0,t.engine.display(t.time).repetitions)
        t.rep();val a=t.finish();assertEquals(1,a.machineReps);assertEquals(t.time-10000+1,a.activeDurationMs);assertTrue(before>0)
    }
    @Test fun restoredRunningCaptureIsPausedAndPreservesFinishedReps() {
        val t=Trial();t.rep();val snapshot=t.engine.snapshot(t.time)
        val restored=MotionEngine(Json.decodeFromString(Json.encodeToString(snapshot)))
        assertEquals(CapturePhase.PAUSED,restored.display(100000).phase)
        assertEquals(snapshot.activeDurationMs,restored.display(100000).activeDurationMs)
        assertEquals(1,restored.display(100000).repetitions)
    }
    @Test fun shallowCycleAndPushupAlignmentHaveSpecificFeedback() {
        val squat=Trial();squat.rep(112.0);val a=squat.finish()
        assertEquals(1,a.needsAdjustmentReps);assertEquals(listOf("SHALLOW_RANGE"),a.repetitions.single().feedbackCodes)
        val push=Trial("push_up");push.rep(alignment=140.0);val b=push.finish()
        assertEquals(1,b.needsAdjustmentReps);assertTrue(b.repetitions.single().feedbackCodes.contains("BODY_ALIGNMENT"))
    }
    @Test fun uncertainObservationDoesNotBecomeGoodTechnique() {
        val t=Trial();t.rep(reliable=false);val a=t.finish()
        assertEquals(1,a.unassessedReps);assertEquals(0,a.meetsCriteriaReps)
    }
    @Test fun noObservedBodyCannotProduceConfirmableAnalysis() {
        val t=Trial();t.time=1000;t.engine.feed(t.time,null);t.engine.finish(t.time+1)
        assertNull(t.engine.analysis())
    }
    @Test fun angleAndPoseGatesRejectDegenerateOrMultiplePeople() {
        assertEquals(90.0,PoseFeatures.angle(0.0 to 0.0,0.0 to 1.0,1.0 to 1.0)!!,0.001)
        assertNull(PoseFeatures.angle(0.0 to 0.0,0.0 to 0.0,1.0 to 1.0))
        val pose=List(33){PosePoint(.5f,.5f,1f,1f)}
        assertNull(PoseFeatures.extract(PoseObservation(1,480,640,listOf(pose,pose),1.0),"squat",null))
        assertNull(PoseFeatures.extract(PoseObservation(1,480,640,listOf(pose),1.0),"squat",null))
    }
}
