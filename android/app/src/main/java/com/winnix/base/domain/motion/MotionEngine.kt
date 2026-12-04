package com.winnix.base.domain.motion

import java.time.Instant
import kotlin.math.*

/** Hysteresis counter on observed joint angles, separate from the pose ML model. */
class MotionEngine(private var saved: MotionSnapshot) {
    private enum class Cycle { WAIT_TOP, TOP, LOWERING, BOTTOM }
    private var cycle=Cycle.WAIT_TOP
    private var runSince: Long?=null
    private var lastFrame: Long?=null
    private var side: String?=null
    private var smooth: Double?=null
    private var stableSince: Long?=null
    private var stableKey=""
    private var stableFrames=0
    private var lost=false
    private var minAngle=180.0
    private var minAlignment=180.0
    private var cycleStart=0L
    private var reliable=true
    private var cycleFrames=0
    private val profile=ExerciseProfiles.find(saved.exerciseCode)
    private val coaching = saved.algorithmVersion == COACH_MOTION_ALGORITHM
    private var coachCue: MotionCoachCue? = null
    private var hipIssue: String? = null
    private var hipIssueSince = 0L
    private var recordedHipIssue: String? = null
    private var returnMaximum = 0.0
    private var lastHold: Boolean?=null
    private var minRawAngle=180.0
    private var message="Đứng/nghiêng máy theo hướng dẫn, đưa toàn thân vào khung"
    init { if(saved.phase==CapturePhase.RUNNING)saved=saved.copy(phase=CapturePhase.PAUSED) }
    @Synchronized fun start(now: Long,wall: String=Instant.now().toString(), preflightReady: Boolean = false) {
        if(saved.phase !in listOf(CapturePhase.READY,CapturePhase.PAUSED))return
        saved=saved.copy(phase=CapturePhase.RUNNING,startedAt=saved.startedAt?:wall,endedAt=null);runSince=now;resetCycle();message="Giữ tư thế trên ổn định để bắt đầu đếm"
        if (coaching && preflightReady) {
            cycle = Cycle.TOP
            message = "Bắt đầu đếm. Thực hiện động tác."
        }
    }
    private fun active(now: Long)=saved.activeDurationMs+(runSince?.let { (now-it).coerceAtLeast(0) }?:0)
    private fun resetCycle(){cycle=Cycle.WAIT_TOP;side=null;smooth=null;stableSince=null;stableFrames=0;stableKey="";lastFrame=null;lost=false;lastHold=null;coachCue=null}
    @Synchronized fun pause(now: Long){if(saved.phase==CapturePhase.RUNNING){saved=saved.copy(activeDurationMs=active(now),phase=CapturePhase.PAUSED);runSince=null;resetCycle();message="Đã tạm dừng. Khi tiếp tục cần trở về tư thế trên."}}
    @Synchronized fun finish(now: Long,wall: String=Instant.now().toString()) {
        if(saved.phase==CapturePhase.REVIEW)return
        if(saved.phase==CapturePhase.RUNNING)saved=saved.copy(activeDurationMs=active(now))
        runSince=null
        val minimumEnd=Instant.parse(saved.startedAt?:wall).plusMillis(saved.activeDurationMs)
        val end=Instant.parse(wall).let { if(it<minimumEnd)minimumEnd else it }.toString()
        saved=saved.copy(phase=CapturePhase.REVIEW,endedAt=end);resetCycle();message="Kiểm tra số máy đếm và xác nhận kết quả hiệp"
    }
    private fun stable(key: String,now: Long): Boolean {
        if(stableKey!=key){stableKey=key;stableSince=now;stableFrames=1}else stableFrames++
        return stableFrames>=3&&now-(stableSince?:now)>=120
    }
    @Synchronized fun observe(observation: PoseObservation): MotionDisplay {
        val inspected=if (coaching) inspectCoachPose(observation,saved.exerciseCode,side) else PoseFeatures.inspect(observation,saved.exerciseCode,side)
        return feed(observation.timestampMs,inspected.features,observation.inferenceMs,observation.poses.size,inspected.issue)
    }
    @Synchronized fun feed(now: Long,features: MotionFeatures?,inferenceMs: Double=0.0,personCount: Int=1,issue: PoseIssue?=null): MotionDisplay {
        if(saved.phase!=CapturePhase.RUNNING)return display(now)
        if(runSince?.let {now<it}==true)return display(now)
        val previous=lastFrame
        if(previous!=null&&now<=previous)return display(now)
        val gap=previous!=null&&now-previous>700
        lastFrame=now
        saved=saved.copy(totalFrames=saved.totalFrames+1,inferenceTotalMs=saved.inferenceTotalMs+inferenceMs.coerceIn(0.0,60000.0))
        if(features==null||gap){
            val reason=if(gap)PoseIssue.FRAME_GAP else issue?:if(personCount>1)PoseIssue.MULTIPLE_PEOPLE else PoseIssue.MISSING_JOINTS
            saved=saved.copy(observationIssues=saved.observationIssues+(reason.name to ((saved.observationIssues[reason.name]?:0)+1)))
            if(!lost)saved=saved.copy(observationGaps=saved.observationGaps+1)
            cycle=Cycle.WAIT_TOP;side=null;smooth=null;stableKey="";stableSince=null;stableFrames=0;lost=true;coachCue=null
            message=poseIssueMessage(reason,saved.exerciseCode)
            lastHold=null
            return display(now)
        }
        lost=false;saved=saved.copy(observedFrames=saved.observedFrames+1)
        if(side==null)side=features.side
        if(side!=features.side){resetCycle();message="Góc quan sát thay đổi; trở lại tư thế trên";return display(now)}
        if(profile.measurement==CameraMeasurement.HOLD){
            val current=if(features.reliable)features.holdQualified else null
            if(previous!=null&&now-previous<=350&&lastHold!=null&&current!=null){
                val delta=now-previous
                saved=if(lastHold==true&&current)saved.copy(qualifiedMs=saved.qualifiedMs+delta)else saved.copy(needsAdjustmentMs=saved.needsAdjustmentMs+delta)
            }
            lastHold=current
            message=when(current){true->"Đang ghi thời gian giữ đáp ứng tiêu chí thử nghiệm";false->"Kiểm tra đường vai–hông–chân và vị trí khuỷu tay";null->"Chưa đủ dữ liệu để cộng thời gian giữ"}
            return display(now)
        }
        val raw=ExerciseProfiles.counterValue(saved.exerciseCode,features.jointAngle)
        val value=smooth?.let { it+0.45*(raw-it) }?:raw;smooth=value
        val offset=active(now)
        if (coaching) {
            recordCoachRep(now, previous, offset, value, features)
            return display(now)
        }
        val top=value>=profile.top&&features.startReady;val bottom=value<=profile.bottom&&features.rangeReached
        val isStable=stable(if(top)"TOP"else if(bottom)"BOTTOM"else "MIDDLE",now)
        if(cycle==Cycle.WAIT_TOP){if(top&&isStable){cycle=Cycle.TOP;message="Đã sẵn sàng. Thực hiện động tác."};return display(now)}
        if(cycle==Cycle.TOP&&value<profile.lowerStart){cycle=Cycle.LOWERING;cycleStart=offset;minAngle=value;minRawAngle=features.jointAngle;minAlignment=features.alignmentAngle;reliable=features.reliable;cycleFrames=0}
        if(cycle==Cycle.LOWERING||cycle==Cycle.BOTTOM){
            minAngle=min(minAngle,value);minRawAngle=min(minRawAngle,features.jointAngle);minAlignment=min(minAlignment,features.alignmentAngle);reliable=reliable&&features.reliable&&(previous==null||now-previous<=350);cycleFrames++
            if(offset-cycleStart>15000){cycle=Cycle.WAIT_TOP;message="Chu kỳ gián đoạn quá lâu; giữ lại tư thế trên.";return display(now)}
            if(bottom&&isStable)cycle=Cycle.BOTTOM
            if(top&&isStable){
                if(cycle==Cycle.BOTTOM){
                    val codes=mutableListOf<String>()
                    if(minAngle>profile.depth)codes+="SHALLOW_RANGE"
                    if(saved.exerciseCode=="push_up"&&minAlignment<155.0)codes+="BODY_ALIGNMENT"
                    if(offset-cycleStart<650)codes+="FAST_REPETITION"
                    val status=if(!reliable||cycleFrames<6){codes.clear();codes+="OBSERVATION_GAP";RepAssessment.INSUFFICIENT_DATA}else if(codes.isEmpty())RepAssessment.MEETS_CRITERIA else RepAssessment.NEEDS_ADJUSTMENT
                    val rep=MotionRepetition(saved.repetitions.size+1,status,cycleStart,offset,if(saved.algorithmVersion==CURRENT_MOTION_ALGORITHM)minRawAngle else minAngle,codes.sorted())
                    if(saved.repetitions.size<500)saved=saved.copy(repetitions=saved.repetitions+rep)
                    message=if(saved.repetitions.size>=500)"Đã đạt giới hạn 500 lần/hiệp. Kết thúc hiệp."else "Lần ${saved.repetitions.size}: ${assessmentLabel(status)}"
                }else message="Chưa quan sát đủ một chu kỳ xuống–lên"
                cycle=Cycle.TOP
            }
        }
        return display(now)
    }
    private fun recordCoachRep(now: Long, previous: Long?, offset: Long, value: Double, features: MotionFeatures) {
        if (cycle == Cycle.WAIT_TOP) {
            if (stable(if (value >= profile.top - 3) "TOP" else "OTHER", now) && value >= profile.top - 3) {
                cycle = Cycle.TOP
                message = "Đã nhận tư thế bắt đầu. Thực hiện động tác."
            }
            return
        }
        if (cycle == Cycle.TOP) {
            if (value >= profile.lowerStart || saved.repetitions.size >= 500) return
            cycle = Cycle.LOWERING
            cycleStart = offset
            minAngle = value
            minRawAngle = features.jointAngle
            reliable = true
            cycleFrames = 0
            hipIssue = null
            recordedHipIssue = null
            returnMaximum = 0.0
        }

        minAngle = min(minAngle, value)
        minRawAngle = min(minRawAngle, features.jointAngle)
        reliable = reliable && features.reliable && (previous == null || now - previous <= 350)
        cycleFrames++
        if (offset - cycleStart > 15000) {
            cycle = Cycle.WAIT_TOP
            message = "Hãy về lại tư thế bắt đầu để tiếp tục đếm."
            return
        }
        if (value - minAngle >= 5 && value < profile.top - 8 && reliable) {
            val issue = when {
                (features.hipOffset ?: 0.0) > .065 -> "HIP_DROPPED"
                (features.hipOffset ?: 0.0) < -.065 -> "HIP_RAISED"
                else -> null
            }
            if (issue == null || issue != hipIssue) {
                hipIssue = issue
                hipIssueSince = now
            } else if (now - hipIssueSince >= 110 && recordedHipIssue == null) {
                recordedHipIssue = issue
                cue(issue, now)
            }
        } else hipIssue = null

        val returning = value >= profile.top - 12 && value - minAngle >= 12
        returnMaximum = if (returning) max(returnMaximum, features.jointAngle) else 0.0
        if (!stable(if (returning) "RETURN" else "MOVING", now) || !returning) return

        val length = offset - cycleStart
        val codes = when {
            length < 300 || cycleFrames < 4 || !reliable -> listOf("OBSERVATION_GAP")
            else -> buildList {
                if (minRawAngle > profile.depth) add("SHALLOW_RANGE")
                if (returnMaximum < profile.top) add("INCOMPLETE_EXTENSION")
                recordedHipIssue?.let(::add)
            }.sorted()
        }
        val assessment = when {
            "OBSERVATION_GAP" in codes -> RepAssessment.INSUFFICIENT_DATA
            codes.isNotEmpty() -> RepAssessment.NEEDS_ADJUSTMENT
            else -> RepAssessment.MEETS_CRITERIA
        }
        saved = saved.copy(repetitions = saved.repetitions + MotionRepetition(
            saved.repetitions.size + 1, assessment, cycleStart, offset, minRawAngle, codes,
        ))
        message = "Lần ${saved.repetitions.size}: ${assessmentLabel(assessment)}"
        val suggestion = if (recordedHipIssue in codes) recordedHipIssue else codes.firstOrNull()
        if (suggestion != recordedHipIssue || recordedHipIssue != coachCue?.code) {
            suggestion?.let { cue(it, now) }
        }
        cycle = Cycle.TOP
    }

    private fun cue(code: String, now: Long) {
        if (coachCue?.let { now - it.atMs < 4500 } == true) return
        coachCue = MotionCoachCue(code, now)
    }

    @Synchronized fun display(now: Long): MotionDisplay {
        val recent = coachCue?.takeIf { saved.phase == CapturePhase.RUNNING && now - it.atMs < 3300 }
        return MotionDisplay(saved.phase,saved.repetitions.size,active(now),
            recent?.let { coachHint(it.code, saved.exerciseCode) } ?: message,
            smooth,saved.observedFrames,saved.totalFrames,saved.qualifiedMs,recent)
    }
    @Synchronized fun snapshot(now: Long)=saved.copy(activeDurationMs=active(now))
    @Synchronized fun analysis(): MotionAnalysis? {
        if(saved.phase!=CapturePhase.REVIEW||saved.observedFrames==0||saved.activeDurationMs<1||saved.startedAt==null||saved.endedAt==null)return null
        val model=MotionModels.find(saved.modelId)
        return MotionAnalysis(saved.captureId,saved.exerciseCode,algorithmVersion=saved.algorithmVersion?:MOTION_ALGORITHM,modelId=model.id,modelSha256=model.sha256,cameraFacing=saved.cameraFacing,startedAt=saved.startedAt!!,endedAt=saved.endedAt!!,activeDurationMs=saved.activeDurationMs,
            machineReps=saved.repetitions.size,meetsCriteriaReps=saved.repetitions.count { it.status==RepAssessment.MEETS_CRITERIA },needsAdjustmentReps=saved.repetitions.count { it.status==RepAssessment.NEEDS_ADJUSTMENT },unassessedReps=saved.repetitions.count { it.status==RepAssessment.INSUFFICIENT_DATA },totalFrames=saved.totalFrames,observedFrames=saved.observedFrames,observationGaps=saved.observationGaps,meanInferenceMs=saved.inferenceTotalMs/saved.totalFrames,repetitions=saved.repetitions,observationIssues=saved.observationIssues,
            measurement=if(saved.algorithmVersion in listOf(CURRENT_MOTION_ALGORITHM, COACH_MOTION_ALGORITHM))profile.measurement.name else null,profileVersion=if(saved.algorithmVersion in listOf(CURRENT_MOTION_ALGORITHM, COACH_MOTION_ALGORITHM))profile.version else null,
            hold=if(profile.measurement==CameraMeasurement.HOLD)HoldAssessment(saved.qualifiedMs,saved.needsAdjustmentMs,(saved.activeDurationMs-saved.qualifiedMs-saved.needsAdjustmentMs).coerceAtLeast(0))else null)
    }
}
