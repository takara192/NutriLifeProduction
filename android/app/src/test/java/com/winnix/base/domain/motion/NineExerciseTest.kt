package com.winnix.base.domain.motion

import org.junit.Assert.*
import org.junit.Test
import java.util.UUID

class NineExerciseTest {
    private fun engine(code: String)=MotionEngine(MotionSnapshot(UUID.randomUUID().toString(),code,MotionModels.lite.id,"BACK",algorithmVersion=CURRENT_MOTION_ALGORITHM)).also {it.start(0,"2026-11-29T00:00:00Z")}
    private fun cycle(code: String,start: Double,end: Double,legs: Boolean=true): MotionAnalysis {
        val e=engine(code);var time=0L
        for(a in listOf(start,end,start))repeat(20){time+=60;e.feed(time,MotionFeatures(a,180.0,"BOTH",true,rangeReached=legs))}
        e.finish(time+1,"2026-11-29T00:01:00Z");return e.analysis()!!
    }
    @Test fun threeNewRepetitionProfilesHaveTheirOwnCycleDirection() {
        assertEquals(1,cycle("jumping_jack",0.0,170.0).machineReps)
        assertEquals(1,cycle("lunge",175.0,85.0).machineReps)
        assertEquals(1,cycle("glute_bridge",110.0,175.0).machineReps)
    }
    @Test fun armsOnlyCannotBecomeJumpingJackAndStationaryPoseNeverCounts() {
        assertEquals(0,cycle("jumping_jack",0.0,170.0,legs=false).machineReps)
        for(code in listOf("jumping_jack","lunge","glute_bridge"))assertEquals(0,cycle(code,175.0,175.0).machineReps)
    }
    @Test fun plankUsesObservedIntervalsAndDoesNotCreditLostOrPausedTime() {
        val e=engine("plank");val good=MotionFeatures(90.0,180.0,"LEFT",true)
        for(t in 100L..1100L step 100)e.feed(t,good)
        e.feed(1200,null);e.feed(1300,good);e.feed(1400,good)
        e.pause(1500);e.start(10000);e.feed(10100,good);e.feed(10200,good.copy(holdQualified=false));e.finish(10300,"2026-11-29T00:01:00Z")
        val a=e.analysis()!!;assertEquals("HOLD",a.measurement);assertEquals(0,a.machineReps)
        assertEquals(1100L,a.hold!!.qualifiedMs);assertEquals(100L,a.hold.needsAdjustmentMs)
        assertEquals(a.activeDurationMs,a.hold.qualifiedMs+a.hold.needsAdjustmentMs+a.hold.unobservedMs)
        assertEquals(1800L,a.activeDurationMs)
    }
    @Test fun readinessMatchesStartingPoseOfEachProfile() {
        assertTrue(ExerciseProfiles.ready("jumping_jack",MotionFeatures(0.0,180.0,"BOTH",true)))
        assertFalse(ExerciseProfiles.ready("jumping_jack",MotionFeatures(0.0,180.0,"BOTH",true,startReady=false)))
        assertTrue(ExerciseProfiles.ready("glute_bridge",MotionFeatures(110.0,180.0,"LEFT",true)))
        assertFalse(ExerciseProfiles.ready("plank",MotionFeatures(90.0,140.0,"LEFT",true,holdQualified=false)))
    }
}
