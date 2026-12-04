package com.winnix.base.domain.workout

import java.math.BigDecimal
import java.time.Clock
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlinx.serialization.Serializable
import com.winnix.base.domain.motion.MotionAnalysis
import com.winnix.base.domain.motion.ActivityTimerEvidence

val workoutZone: ZoneId = ZoneId.of("Asia/Ho_Chi_Minh")

@Serializable data class DraftSet(val reps: String = "", val seconds: String = "", val endedEarly: Boolean = false,val id: String? = null,val notes: String? = null,val analysis: MotionAnalysis? = null,val pendingCaptureId: String? = null)
@Serializable data class DraftExercise(val exerciseTypeId: String, val continuousSeconds: String = "", val sets: List<DraftSet> = emptyList(),val id: String? = null,val notes: String? = null,val timer: ActivityTimerEvidence?=null,val pendingTimerId: String?=null)
@Serializable
data class WorkoutDraft(
    val name: String = "", val date: String, val time: String,
    val minutes: String = "30", val notes: String = "", val items: List<DraftExercise> = emptyList(),
    val endedAt: String? = null,val originalStartedAt: String? = null,val originalDurationSeconds: Long? = null,
) {
    companion object {
        fun new(clock: Clock = Clock.systemUTC()): WorkoutDraft {
            val now = clock.instant().atZone(workoutZone)
            return WorkoutDraft(date = now.toLocalDate().toString(), time = now.toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm")))
        }
    }
}

class WorkoutInputException(val field: String, override val message: String) : IllegalArgumentException(message)

fun WorkoutDraft.toRequest(catalog: List<ExerciseType>, clock: Clock = Clock.systemUTC()): CreateWorkout {
    fun fail(field: String, message: String): Nothing = throw WorkoutInputException(field, message)
    fun number(value: String, field: String, label: String, optional: Boolean = false, min: Long = 1): Long? {
        if (value.isBlank() && optional) return null
        val result = value.toLongOrNull() ?: fail(field, "Nhập $label bằng số nguyên.")
        if (result < min || result > 9_007_199_254_740_991L) fail(field, "$label cần từ $min trở lên và trong giới hạn số an toàn.")
        return result
    }
    val start = try {
        LocalDateTime.of(LocalDate.parse(date), LocalTime.parse(time)).atZone(workoutZone)
    } catch (_: Exception) { fail("startedAt", "Chọn ngày giờ hợp lệ.") }
    if (start.toInstant().isAfter(clock.instant())) fail("startedAt", "Chỉ ghi buổi đã tập, không ở tương lai.")
    val seconds = if(originalDurationSeconds!=null&&minutes==durationMinutes(originalDurationSeconds))originalDurationSeconds else try { BigDecimal(minutes).multiply(BigDecimal(60)).longValueExact() } catch (_: Exception) { fail("recordedDurationSeconds", "Nhập thời lượng phút quy đổi được thành giây nguyên.") }
    if (seconds <= 0 || seconds > 9_007_199_254_740_991L) fail("recordedDurationSeconds", "Thời lượng buổi phải lớn hơn 0 và trong giới hạn số an toàn.")
    if (name.length > 120 || notes.length > 2000) fail("name", "Tên tối đa 120 ký tự; ghi chú tối đa 2.000 ký tự.")
    if (items.isEmpty() || items.size > 50) fail("items", "Thêm từ 1 đến 50 lượt bài.")
    var known = BigDecimal.ZERO
    var setCount = 0
    val mapped = items.mapIndexed { index, item ->
        val path = "items[$index]"
        val exercise = catalog.find { it.id == item.exerciseTypeId } ?: fail(path, "Tải lại danh mục bài.")
        if (exercise.measurementMode == MeasurementMode.CONTINUOUS_DURATION) {
            val value = number(item.continuousSeconds, "$path.continuousDurationSeconds", "thời lượng hoạt động")!!
            known += BigDecimal(value)
            CreateExercise(item.exerciseTypeId, value, emptyList(),item.id,item.notes,item.timer)
        } else {
            if (item.sets.isEmpty() || item.sets.size > 50) fail("$path.sets", "Cần từ 1 đến 50 hiệp.")
            val sets = item.sets.mapIndexed { si, set ->
                val sp = "$path.sets[$si]"
                val reps = if (exercise.measurementMode == MeasurementMode.REPS) number(set.reps, "$sp.confirmedReps", "số lần", min = 0) else null
                val duration = number(set.seconds, "$sp.recordedDurationSeconds", "thời lượng giây (hiệp 0 lần cần thời gian đã thử)", optional = reps != null && reps > 0)
                known += BigDecimal(duration ?: 0)
                setCount++
                CreateSet(reps, duration, set.endedEarly,set.id,set.notes,set.analysis)
            }
            CreateExercise(item.exerciseTypeId, sets = sets,id=item.id,notes=item.notes)
        }
    }
    if (setCount > 500) fail("items", "Tối đa 500 hiệp trong buổi.")
    if (known > BigDecimal(seconds)) fail("recordedDurationSeconds", "Thời lượng thành phần đang lớn hơn thời lượng buổi.")
    val original = originalStartedAt?.let { java.time.Instant.parse(it).atZone(workoutZone) }
    val actualStart = if(original!=null&&original.toLocalDate().toString()==date&&original.toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm"))==time)originalStartedAt else start.format(DateTimeFormatter.ISO_OFFSET_DATE_TIME)
    return CreateWorkout(name.trim().ifEmpty { null }, actualStart!!, seconds, notes.trim().ifEmpty { null }, mapped,endedAt)
}

private fun durationMinutes(seconds: Long)=BigDecimal(seconds).divide(BigDecimal(60),8,java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()
fun WorkoutDraft.withSuggestedDuration(seconds: Long) = copy(minutes = durationMinutes(seconds), originalDurationSeconds = seconds)
fun WorkoutDraft.usesSuggestedDuration() = originalDurationSeconds?.let { minutes == durationMinutes(it) } == true
fun WorkoutDetail.toDraft(): WorkoutDraft {
    val local=java.time.Instant.parse(startedAt).atZone(workoutZone)
    return WorkoutDraft(name,local.toLocalDate().toString(),local.toLocalTime().format(DateTimeFormatter.ofPattern("HH:mm")),durationMinutes(recordedDurationSeconds),notes.orEmpty(),
        items.map { i -> DraftExercise(i.exerciseTypeId,i.continuousDurationSeconds?.toString().orEmpty(),i.sets.map { s -> DraftSet(s.confirmedReps?.toString().orEmpty(),s.recordedDurationSeconds?.toString().orEmpty(),s.endedEarly,s.id,s.notes,s.analysis) },i.id,i.notes,i.timer) },endedAt,startedAt,recordedDurationSeconds)
}
fun mondayFor(date: String=java.time.LocalDate.now(workoutZone).toString()): String=LocalDate.parse(date).with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY)).toString()

@Serializable data class DraftMetadata(
    val editId: String? = null, val editRevision: Int? = null, val draftId: String? = null, val draftRevision: Int = 0,
    val pendingCoachCaptureId: String? = null, val autoCoachDuration: Boolean = false,
)
@Serializable data class PendingWorkoutOperation(val kind: String,val key: String,val path: String,val revision: Int? = null,val payload: CreateWorkout? = null,val form: WorkoutDraft? = null)
@Serializable data class LocalWorkoutWorkspace(val version: Int = 2,val draft: WorkoutDraft? = null,val metadata: DraftMetadata = DraftMetadata(),val pending: PendingWorkoutOperation? = null)

fun durationLabel(seconds: Long): String = when {
    seconds < 60 -> "$seconds giây"
    seconds % 60 == 0L -> "${seconds / 60} phút"
    else -> "${seconds / 60} phút ${seconds % 60} giây"
}

fun dateLabel(iso: String): String = java.time.Instant.parse(iso).atZone(workoutZone)
    .format(DateTimeFormatter.ofPattern("dd/MM/yyyy · HH:mm"))
