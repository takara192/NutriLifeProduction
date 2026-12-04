package com.winnix.base.domain.motion

/** Requires a fresh, stable upper position; stale preview cannot start a capture. */
class PoseReadinessGate(private val exercise: String="squat") {
    private var since: Long?=null
    private var last: Long?=null
    private var frames=0
    @Synchronized fun observe(now: Long,features: MotionFeatures?) {
        val suitable=features!=null&&ExerciseProfiles.ready(exercise,features)
        if(!suitable||last?.let {now-it>500||now<=it}==true){since=null;frames=0}
        if(suitable){if(since==null)since=now;frames++}
        last=now
    }
    @Synchronized fun ready(now: Long): Boolean = frames>=4&&since?.let {now-it>=400}==true&&last?.let {now-it in 0..500}==true
    @Synchronized fun reset(){since=null;last=null;frames=0}
}
