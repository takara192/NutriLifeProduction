package com.winnix.base.domain.motion

import java.time.Instant
import kotlinx.serialization.Serializable

@Serializable data class ActivityTimerEvidence(val captureId: String,val exerciseCode: String,val activeDurationMs: Long,val startedAt: String,val endedAt: String)
@Serializable data class ActivityTimerSnapshot(val captureId: String,val exerciseCode: String,val elapsedMs: Long=0,val phase: CapturePhase=CapturePhase.READY,val startedAt: String?=null,val endedAt: String?=null)
@Serializable data class ActivityTimerResult(val timer: ActivityTimerEvidence,val confirmedSeconds: Long)
class ActivityTimerEngine(initial: ActivityTimerSnapshot){
    private var saved=if(initial.phase==CapturePhase.RUNNING)initial.copy(phase=CapturePhase.PAUSED)else initial
    private var runningSince: Long?=null
    fun elapsed(now: Long)=saved.elapsedMs+(runningSince?.let {(now-it).coerceAtLeast(0)}?:0)
    fun snapshot(now: Long)=saved.copy(elapsedMs=elapsed(now))
    fun start(now: Long,wall: String=Instant.now().toString()) {if(saved.phase in listOf(CapturePhase.READY,CapturePhase.PAUSED)){saved=saved.copy(phase=CapturePhase.RUNNING,startedAt=saved.startedAt?:wall);runningSince=now}}
    fun pause(now: Long){if(saved.phase==CapturePhase.RUNNING){saved=saved.copy(elapsedMs=elapsed(now),phase=CapturePhase.PAUSED);runningSince=null}}
    fun finish(now: Long,wall: String=Instant.now().toString()) {pause(now);val start=saved.startedAt?:return;val minimum=Instant.parse(start).plusMillis(saved.elapsedMs);val end=Instant.parse(wall).let {if(it<minimum)minimum else it};saved=saved.copy(phase=CapturePhase.REVIEW,endedAt=end.toString())}
    fun evidence(): ActivityTimerEvidence? = if(saved.phase==CapturePhase.REVIEW&&saved.elapsedMs>0&&saved.startedAt!=null&&saved.endedAt!=null)ActivityTimerEvidence(saved.captureId,saved.exerciseCode,saved.elapsedMs,saved.startedAt!!,saved.endedAt!!)else null
}
