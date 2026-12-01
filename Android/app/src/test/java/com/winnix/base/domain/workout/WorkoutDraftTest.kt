package com.winnix.base.domain.workout

import org.junit.Assert.*
import org.junit.Test
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class WorkoutDraftTest {
    private val clock = Clock.fixed(Instant.parse("2026-11-28T12:00:00Z"),ZoneOffset.UTC)
    private val catalog = listOf(
        ExerciseType("squat","squat","Squat",MeasurementMode.REPS,"",false),
        ExerciseType("walking","walking","Đi bộ",MeasurementMode.CONTINUOUS_DURATION,"",false),
        ExerciseType("plank","plank","Plank",MeasurementMode.DURATION,"",false),
    )
    private fun draft() = WorkoutDraft(date="2026-11-23",time="18:00",items=listOf(DraftExercise("squat",sets=listOf(DraftSet(reps="10")))))
    @Test fun `blank reps is not silently zero and attempted zero needs positive duration`() {
        val d=draft().copy(items=listOf(DraftExercise("squat",sets=listOf(DraftSet(reps="")))))
        assertThrows(WorkoutInputException::class.java) { d.toRequest(catalog,clock) }
        val zero=d.copy(items=listOf(DraftExercise("squat",sets=listOf(DraftSet(reps="0")))))
        assertThrows(WorkoutInputException::class.java) { zero.toRequest(catalog,clock) }
        val tried=zero.copy(items=listOf(DraftExercise("squat",sets=listOf(DraftSet(reps="0",seconds="10")))))
        assertEquals(0L,tried.toRequest(catalog,clock).items[0].sets[0].confirmedReps)
    }
    @Test fun `Vietnam time and continuous activity do not invent end time or sets`() {
        val d=draft().copy(items=listOf(DraftExercise("walking",continuousSeconds="600")))
        val p=d.toRequest(catalog,clock)
        assertEquals("2026-11-23T18:00:00+07:00",p.startedAt)
        assertTrue(p.items[0].sets.isEmpty())
        assertEquals(1800L,p.recordedDurationSeconds)
    }
    @Test fun `known component durations cannot exceed session duration and future is rejected`() {
        val d=draft().copy(minutes="1",items=listOf(DraftExercise("plank",sets=listOf(DraftSet(seconds="61")))))
        assertThrows(WorkoutInputException::class.java) { d.toRequest(catalog,clock) }
        assertThrows(WorkoutInputException::class.java) { draft().copy(date="2027-01-01").toRequest(catalog,clock) }
    }
}
