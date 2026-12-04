package com.winnix.base.domain.workout

import com.winnix.base.data.workout.WorkoutApiException
import com.winnix.base.data.workout.validateDetail
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import org.junit.Assert.assertThrows
import org.junit.Test

class WorkoutResponseTest {
    private fun detail() = WorkoutDetail(
        id="workout",name="Tập tại nhà",kind="INTERNAL_DETAIL",status="COMPLETED",source="MANUAL",
        startedAt="2026-11-23T11:00:00.000Z",endedAt=null,timeZone="Asia/Ho_Chi_Minh",recordedDurationSeconds=1800,
        durationBasis="MANUAL",notes=null,revision=1,createdAt="2026-11-23T12:00:00.000Z",updatedAt="2026-11-23T12:00:00.000Z",
        overview=WorkoutOverview(1,1,2),exerciseNames=listOf("Squat"),items=listOf(WorkoutExercise(
            id="entry",exerciseTypeId="squat",position=1,exerciseNameSnapshot="Squat",measurementModeSnapshot=MeasurementMode.REPS,
            continuousDurationSeconds=null,notes=null,sets=listOf(
                WorkoutSet("s1",1,"CONFIRMED","MANUAL",10,null,false,null),
                WorkoutSet("s2",2,"CONFIRMED","MANUAL",8,null,false,null),
            ),
        )),
    )
    @Test fun `missing one set does not become a successful partial workout`() {
        val w=detail()
        validateDetail(w)
        assertThrows(WorkoutApiException::class.java) { validateDetail(w.copy(items=listOf(w.items[0].copy(sets=w.items[0].sets.take(1))))) }
    }
    @Test fun `duration cannot use fabricated rep zero instead of null`() {
        val w=detail()
        val wrong=w.items[0].copy(measurementModeSnapshot=MeasurementMode.DURATION,sets=w.items[0].sets.map { it.copy(confirmedReps=0,recordedDurationSeconds=30) })
        assertThrows(WorkoutApiException::class.java) { validateDetail(w.copy(items=listOf(wrong))) }
    }
    @Test fun `nullable required response fields must still be present in strict parser`() {
        val strict=Json { ignoreUnknownKeys=true;explicitNulls=true;coerceInputValues=false }
        assertThrows(SerializationException::class.java) { strict.decodeFromString<WorkoutSet>("""{"id":"s1","position":1,"status":"CONFIRMED","recordingMethod":"MANUAL","recordedDurationSeconds":10,"endedEarly":false,"notes":null}""") }
    }
}
