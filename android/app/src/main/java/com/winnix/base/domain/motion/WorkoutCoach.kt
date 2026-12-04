package com.winnix.base.domain.motion

import kotlin.math.abs
import kotlin.math.hypot

const val COACH_AUTO_EXERCISE = "auto_coach"
const val COACH_MOTION_ALGORITHM = "nm-motion-3"
val coachExercises = setOf("squat", "push_up")

/** Uses a short observable starting pose, then the rep engine requires actual movement. */
class CoachRecognition {
    private var candidate: String? = null
    private var since = 0L
    private var last: Long? = null
    private var frames = 0

    fun observe(observation: PoseObservation): String? {
        val time = observation.timestampMs
        val previous = last
        if (previous != null && time <= previous) return null
        val next = candidateFor(observation)
        if (next != candidate || previous == null || time - previous > 450) {
            candidate = next
            since = time
            frames = 0
        }
        last = time
        frames++
        return candidate?.takeIf { frames >= 3 && time - since >= 180 }
    }

    fun reset() {
        candidate = null
        last = null
        frames = 0
    }

    private fun candidateFor(observation: PoseObservation): String? {
        val pose = observation.poses.singleOrNull()?.takeIf { it.size == 33 } ?: return null
        fun along(code: String, horizontal: Boolean): Boolean {
            val features = inspectCoachPose(observation, code, null).features ?: return false
            if (!features.reliable || !ExerciseProfiles.ready(code, features)) return false
            val d = if (features.side == "RIGHT") 1 else 0
            val dx = abs(pose[11 + d].x - pose[27 + d].x) * observation.width
            val dy = abs(pose[11 + d].y - pose[27 + d].y) * observation.height
            return if (horizontal) dx > dy * 1.7 && features.alignmentAngle >= 150
            else dy > dx * 1.7
        }
        return when {
            along("push_up", true) -> "push_up"
            along("squat", false) -> "squat"
            else -> null
        }
    }
}

internal fun inspectCoachPose(observation: PoseObservation, code: String, side: String?): PoseInspection {
    val inspection = PoseFeatures.inspect(observation, code, side)
    val features = inspection.features ?: return inspection
    val pose = observation.poses.single()
    fun distance(a: Int, b: Int) = hypot(
        (pose[a].x - pose[b].x).toDouble() * observation.width,
        (pose[a].y - pose[b].y).toDouble() * observation.height,
    )
    val d = if (features.side == "RIGHT") 1 else 0
    val torso = distance(11 + d, 23 + d)
    val bothShouldersVisible = listOf(pose[11], pose[12]).all { it.visibility >= .55f && it.presence >= .55f }
    if (torso <= 1 || bothShouldersVisible && distance(11, 12) > .82 * torso) {
        return PoseInspection(null, PoseIssue.NEED_SIDE_VIEW)
    }
    if (code != "push_up") return inspection
    val shoulder = pose[11 + d]
    val hip = pose[23 + d]
    val ankle = pose[27 + d]
    val x = (ankle.x - shoulder.x).toDouble() * observation.width
    val y = (ankle.y - shoulder.y).toDouble() * observation.height
    val lengthSquared = x * x + y * y
    if (lengthSquared <= 1.0 || abs(x) < abs(y) * 1.3) return PoseInspection(null, PoseIssue.NEED_SIDE_VIEW)
    val hipX = (hip.x - shoulder.x).toDouble() * observation.width
    val hipY = (hip.y - shoulder.y).toDouble() * observation.height
    val offset = (x * hipY - y * hipX) * (if (x > 0) 1 else -1) / lengthSquared
    return inspection.copy(features = features.copy(hipOffset = offset))
}

internal fun coachHint(code: String, exercise: String): String = when (code) {
    "HIP_DROPPED" -> "Giữ hông ngang theo đường vai và cổ chân khi đẩy lên."
    "HIP_RAISED" -> "Hạ hông về cùng đường với vai và cổ chân khi đẩy lên."
    "INCOMPLETE_EXTENSION" -> if (exercise == "squat") "Trở về tư thế đứng trước lần tiếp theo."
        else "Trở về vị trí tay duỗi trước lần tiếp theo."
    "SHALLOW_RANGE" -> if (exercise == "squat") "Lần sau thử hạ hông sâu hơn trong biên độ thoải mái."
        else "Lần sau thử hạ ngực thêm một chút trong biên độ thoải mái."
    else -> "Giữ các khớp trong khung để tiếp tục đánh giá."
}

fun coachHintEnglish(code: String, exercise: String): String = when (code) {
    "HIP_DROPPED" -> "Keep your hips aligned with your shoulders and ankles as you push up."
    "HIP_RAISED" -> "Lower your hips in line with your shoulders and ankles as you push up."
    "INCOMPLETE_EXTENSION" -> if (exercise == "squat") "Return to standing before the next rep."
        else "Return to straight arms before the next rep."
    "SHALLOW_RANGE" -> "Try a little more range of motion on the next rep, if comfortable."
    else -> "Keep the required joints in view."
}
