package com.winnix.base.domain.motion

import kotlinx.serialization.Serializable

const val MOTION_ALGORITHM="nm-motion-1"
const val CURRENT_MOTION_ALGORITHM="nm-motion-2"
@Serializable data class HoldAssessment(val qualifiedMs: Long,val needsAdjustmentMs: Long,val unobservedMs: Long)
data class MotionModel(val id: String,val asset: String,val sha256: String)
object MotionModels {
    val lite=MotionModel("pose_lite_v1","pose_landmarker_lite.task","59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a")
    val full=MotionModel("pose_full_v1","pose_landmarker_full.task","5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1")
    fun find(id: String)=listOf(lite,full).first { it.id==id }
}
@Serializable enum class RepAssessment { MEETS_CRITERIA, NEEDS_ADJUSTMENT, INSUFFICIENT_DATA }
@Serializable data class MotionRepetition(val index: Int,val status: RepAssessment,val startedOffsetMs: Long,val endedOffsetMs: Long,val minJointAngle: Double,val feedbackCodes: List<String>)
@Serializable data class MotionAnalysis(
    val captureId: String,val exerciseCode: String,val algorithmVersion: String,
    val modelId: String,val modelSha256: String,val cameraFacing: String,
    val startedAt: String,val endedAt: String,val activeDurationMs: Long,
    val machineReps: Int,val meetsCriteriaReps: Int,val needsAdjustmentReps: Int,val unassessedReps: Int,
    val totalFrames: Int,val observedFrames: Int,val observationGaps: Int,val meanInferenceMs: Double,
    val repetitions: List<MotionRepetition>,
    val observationIssues: Map<String,Int> = emptyMap(),
    val measurement: String?=null,val profileVersion: String?=null,val hold: HoldAssessment?=null,
)
data class PosePoint(val x: Float,val y: Float,val visibility: Float,val presence: Float)
data class PoseObservation(val timestampMs: Long,val width: Int,val height: Int,val poses: List<List<PosePoint>>,val inferenceMs: Double)
data class MotionFeatures(val jointAngle: Double,val alignmentAngle: Double,val side: String,val reliable: Boolean,val holdQualified: Boolean=true,val startReady: Boolean=true,val rangeReached: Boolean=true,val hipOffset: Double?=null)
enum class PoseIssue { NO_PERSON, MULTIPLE_PEOPLE, MISSING_JOINTS, LOW_CONFIDENCE, OUT_OF_FRAME, NEED_SIDE_VIEW, FRAME_GAP }
data class PoseInspection(val features: MotionFeatures?,val issue: PoseIssue?=null)
fun poseIssueMessage(issue: PoseIssue?,exercise: String): String = when(issue){
    PoseIssue.NO_PERSON->"Chưa thấy người trong khung. Đưa toàn thân vào camera."
    PoseIssue.MULTIPLE_PEOPLE->"Có nhiều người trong khung. Chỉ một người tập trước camera."
    PoseIssue.OUT_OF_FRAME->"Cơ thể đang sát hoặc ngoài mép ảnh. Đặt máy xa hơn để thấy đủ các khớp."
    PoseIssue.NEED_SIDE_VIEW->if(exercise=="push_up")"Đặt máy bên hông, nhìn ngang toàn thân; góc từ phía đầu hoặc chân chưa được hỗ trợ."else if(exercise=="jumping_jack")"Đặt máy chính diện, thấy cả hai tay và hai chân."else ExerciseProfiles.find(exercise).guidance
    PoseIssue.LOW_CONFIDENCE,PoseIssue.MISSING_JOINTS->if(exercise=="push_up")"Chưa thấy rõ vai, khuỷu tay, cổ tay, hông và cổ chân. Đặt máy bên hông, đủ sáng và không che tay."else ExerciseProfiles.find(exercise).guidance+" Chưa thấy rõ các khớp; kiểm tra ánh sáng."
    PoseIssue.FRAME_GAP->"Quan sát bị gián đoạn. Giữ lại tư thế trên trước khi tập tiếp."
    null->"Đã thấy tư thế."
}
@Serializable enum class CapturePhase { READY, RUNNING, PAUSED, REVIEW }
@Serializable data class MotionSnapshot(
    val captureId: String,val exerciseCode: String,val modelId: String,val cameraFacing: String,
    val startedAt: String?=null,val endedAt: String?=null,val activeDurationMs: Long=0,
    val phase: CapturePhase=CapturePhase.READY,val repetitions: List<MotionRepetition> = emptyList(),
    val totalFrames: Int=0,val observedFrames: Int=0,val observationGaps: Int=0,val inferenceTotalMs: Double=0.0,
    val observationIssues: Map<String,Int> = emptyMap(),
    val algorithmVersion: String?=null,val qualifiedMs: Long=0,val needsAdjustmentMs: Long=0,
)
data class MotionCoachCue(val code: String, val atMs: Long)
data class MotionDisplay(val phase: CapturePhase,val repetitions: Int,val activeDurationMs: Long,val message: String,val jointAngle: Double?,val observedFrames: Int,val totalFrames: Int,val qualifiedMs: Long=0,val coachCue: MotionCoachCue?=null)
@Serializable data class MotionCaptureResult(val analysis: MotionAnalysis,val confirmedReps: Long,val confirmedHoldSeconds: Long?=null)
@Serializable data class MotionLease(val captureId: String,val leaseToken: String,val expiresAt: String)
@Serializable data class MotionLeaseRequest(val captureId: String,val controllerId: String,val draftId: String?=null,val draftRevision: Int?=null)
@Serializable data class MotionLeaseReleased(val released: Boolean)

fun feedbackLabel(code: String)=when(code){
    "SHALLOW_RANGE"->"Biên độ động tác chưa đạt ngưỡng thử nghiệm"
    "BODY_ALIGNMENT"->"Vai, hông và cổ chân chưa giữ thẳng theo góc quan sát"
    "FAST_REPETITION"->"Chu kỳ quá nhanh để đánh giá ổn định"
    "OBSERVATION_GAP"->"Quan sát chưa đủ tin cậy để đánh giá lần này"
    "HIP_DROPPED"->"Hông hạ dưới đường vai–cổ chân trong pha đẩy lên"
    "HIP_RAISED"->"Hông cao hơn đường vai–cổ chân trong pha đẩy lên"
    "INCOMPLETE_EXTENSION"->"Chưa trở về tư thế trên ở cuối lần"
    else->code
}
fun assessmentLabel(value: RepAssessment)=when(value){
    RepAssessment.MEETS_CRITERIA->"Đáp ứng các tiêu chí đã kiểm"
    RepAssessment.NEEDS_ADJUSTMENT->"Có tiêu chí cần điều chỉnh"
    RepAssessment.INSUFFICIENT_DATA->"Chưa đủ dữ liệu đánh giá"
}
