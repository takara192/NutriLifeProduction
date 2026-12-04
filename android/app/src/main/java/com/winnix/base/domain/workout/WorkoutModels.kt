package com.winnix.base.domain.workout

import kotlinx.serialization.Serializable
import com.winnix.base.domain.motion.MotionAnalysis
import com.winnix.base.domain.motion.ActivityTimerEvidence

@Serializable
enum class MeasurementMode { REPS, DURATION, CONTINUOUS_DURATION }

@Serializable
data class ExerciseType(
    val id: String, val code: String, val name: String,
    val measurementMode: MeasurementMode, val instructions: String, val cameraAvailable: Boolean,
)

@Serializable
data class WorkoutOverview(val exerciseEntryCount: Int, val exerciseTypeCount: Int, val confirmedSetCount: Int)

@Serializable
data class WorkoutSummary(
    val id: String, val name: String, val kind: String, val status: String, val source: String,
    val startedAt: String, val endedAt: String?, val timeZone: String,
    val recordedDurationSeconds: Long, val durationBasis: String, val notes: String?,
    val revision: Int, val createdAt: String, val updatedAt: String,
    val overview: WorkoutOverview, val exerciseNames: List<String>,
)

@Serializable
data class WorkoutSet(
    val id: String, val position: Int, val status: String, val recordingMethod: String,
    val confirmedReps: Long?, val recordedDurationSeconds: Long?, val endedEarly: Boolean, val notes: String?,
    val analysis: MotionAnalysis? = null,
)

@Serializable
data class WorkoutExercise(
    val id: String, val exerciseTypeId: String, val position: Int,
    val exerciseNameSnapshot: String, val measurementModeSnapshot: MeasurementMode,
    val continuousDurationSeconds: Long?, val notes: String?, val sets: List<WorkoutSet>,
    val timer: ActivityTimerEvidence?=null,
)

@Serializable
data class WorkoutDetail(
    val id: String, val name: String, val kind: String, val status: String, val source: String,
    val startedAt: String, val endedAt: String?, val timeZone: String,
    val recordedDurationSeconds: Long, val durationBasis: String, val notes: String?,
    val revision: Int, val createdAt: String, val updatedAt: String,
    val overview: WorkoutOverview, val exerciseNames: List<String>, val items: List<WorkoutExercise>,
    val coachEnergy: CoachEnergy? = null,
    val trainingSessionId: String? = null,
)

@Serializable
data class CoachEnergy(
    val method: String, val activityCode: String? = null, val met: Double? = null, val status: String,
    val observedMovementMs: Long, val weightKg: Double? = null, val activeKcal: Double? = null,
    val measuredSteps: Int? = null, val recordedSteps: Int? = null,
)

@Serializable
data class TrainingCaptureStep(
    val index: Int, val captureId: String, val exerciseCode: String, val mode: String,
    val targetReps: Int? = null, val targetSeconds: Int? = null,
)

@Serializable
data class WorkoutPage(val items: List<WorkoutSummary>, val nextCursor: String?, val timeZone: String)

@Serializable
data class CreateWorkout(
    val name: String? = null, val startedAt: String,
    val recordedDurationSeconds: Long, val notes: String? = null, val items: List<CreateExercise>,
    val endedAt: String? = null,
)

@Serializable
data class CreateExercise(
    val exerciseTypeId: String, val continuousDurationSeconds: Long? = null,
    val sets: List<CreateSet>,
    val id: String? = null, val notes: String? = null,
    val timer: ActivityTimerEvidence?=null,
)

@Serializable
data class CreateSet(
    val confirmedReps: Long? = null, val recordedDurationSeconds: Long? = null, val endedEarly: Boolean = false,
    val id: String? = null, val notes: String? = null,
    val analysis: MotionAnalysis? = null,
)

@Serializable data class WorkoutContext(val storageScope: String)
@Serializable data class SaveDraftRequest(val form: WorkoutDraft)
@Serializable data class ServerWorkoutDraft(val id: String,val form: WorkoutDraft,val revision: Int,val updatedAt: String)
@Serializable data class ServerDraftSummary(val id: String,val name: String,val revision: Int,val updatedAt: String)
@Serializable data class DeletedWorkout(val id: String,val deleted: Boolean,val revision: Int)
@Serializable data class WeeklyDay(val date: String,val workoutCount: Int,val recordedDurationSeconds: Long,val dataStatus: String)
@Serializable data class WeeklyWorkoutReport(val weekStart: String,val weekEnd: String,val timeZone: String,val source: String,val workoutCount: Int,val recordedDurationSeconds: Long,val recordedDayCount: Int,val days: List<WeeklyDay>,val generatedAt: String)
