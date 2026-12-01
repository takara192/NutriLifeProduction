package com.winnix.base.domain.motion

import org.junit.Assert.*
import org.junit.Test

class PoseReadinessTest {
    private val upper=MotionFeatures(175.0,180.0,"LEFT",true)
    @Test fun freshUpperPositionIsRequiredBeforeCountdown() {
        val gate=PoseReadinessGate()
        for(t in listOf(0L,100L,200L,300L))gate.observe(t,upper)
        assertFalse(gate.ready(300));gate.observe(450,upper);assertTrue(gate.ready(450))
        assertFalse(gate.ready(1000));gate.observe(1050,upper);assertFalse(gate.ready(1050))
    }
    @Test fun losingPoseOrBendingArmResetsPreparation() {
        val gate=PoseReadinessGate();for(t in 0L..500L step 100)gate.observe(t,upper)
        assertTrue(gate.ready(500));gate.observe(600,null);assertFalse(gate.ready(600))
        for(t in 700L..1200L step 100)gate.observe(t,upper)
        assertTrue(gate.ready(1200));gate.observe(1300,upper.copy(jointAngle=130.0));assertFalse(gate.ready(1300))
    }
    private fun pose(width: Int=640,height: Int=1280,push: Boolean=false,headOn: Boolean=false): PoseObservation {
        val p=MutableList(33){PosePoint(.5f,.5f,0f,0f)}
        fun put(id: Int,x: Float,y: Float){p[id]=PosePoint(x,y,1f,1f)}
        if(!push){put(11,.4f,.2f);put(23,.4f,.4f);put(25,.6f,.5f);put(27,.4f,.6f)}
        else if(headOn){put(11,.45f,.2f);put(13,.4f,.3f);put(15,.4f,.4f);put(23,.48f,.45f);put(27,.5f,.7f)}
        else{put(11,.2f,.3f);put(13,.2f,.4f);put(15,.3f,.4f);put(23,.5f,.3f);put(27,.8f,.3f)}
        return PoseObservation(1,width,height,listOf(p),1.0)
    }
    @Test fun portraitAspectRatioUsesPixelsAndKeepsSameAngleAfterScaling() {
        val full=PoseFeatures.inspect(pose(),"squat",null).features!!
        val half=PoseFeatures.inspect(pose(320,640),"squat",null).features!!
        assertEquals(90.0,full.jointAngle,.001);assertEquals(full.jointAngle,half.jointAngle,.001)
    }
    @Test fun sidePushupPassesAndHeadViewGetsSpecificReason() {
        assertNotNull(PoseFeatures.inspect(pose(push=true),"push_up",null).features)
        val head=PoseFeatures.inspect(pose(push=true,headOn=true),"push_up",null)
        assertNull(head.features);assertEquals(PoseIssue.NEED_SIDE_VIEW,head.issue)
        assertTrue(poseIssueMessage(head.issue,"push_up").contains("bên hông"))
    }
    @Test fun failedObservationReasonsAreRecordedWithoutImages() {
        val engine=MotionEngine(MotionSnapshot("test","push_up",MotionModels.lite.id,"BACK"));engine.start(0,"2026-11-29T00:00:00Z")
        engine.observe(pose(push=true,headOn=true));engine.feed(100,upper);engine.finish(1000,"2026-11-29T00:00:01Z")
        assertEquals(1,engine.analysis()!!.observationIssues[PoseIssue.NEED_SIDE_VIEW.name])
    }
}
