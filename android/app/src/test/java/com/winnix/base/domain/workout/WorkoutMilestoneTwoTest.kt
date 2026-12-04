package com.winnix.base.domain.workout

import kotlinx.serialization.json.Json
import org.junit.Assert.*
import org.junit.Test

class WorkoutMilestoneTwoTest {
    @Test fun `local snapshot keeps incomplete fields and exact pending request across restart`() {
        val json=Json { encodeDefaults=true }
        val draft=WorkoutDraft(date="2020-01-02",time="18:00",minutes="",items=listOf(DraftExercise("squat",sets=listOf(DraftSet()))))
        val op=PendingWorkoutOperation("draft-save","same-key","/workout-drafts/id",1,form=draft)
        val saved=LocalWorkoutWorkspace(draft=draft,metadata=DraftMetadata(draftId="id",draftRevision=1),pending=op)
        val restored=json.decodeFromString<LocalWorkoutWorkspace>(json.encodeToString(saved))
        assertEquals(saved,restored);assertEquals("",restored.draft!!.items[0].sets[0].reps)
    }
    @Test fun `new creation payload omits optional IDs and does not fabricate time`() {
        val json=Json { explicitNulls=true;encodeDefaults=false }
        val request=CreateWorkout(startedAt="2020-01-02T18:00:00+07:00",recordedDurationSeconds=1800,items=listOf(CreateExercise("squat",sets=listOf(CreateSet(10)))))
        val encoded=json.encodeToString(request)
        assertFalse(encoded.contains("\"id\""));assertFalse(encoded.contains("endedAt"));assertFalse(encoded.contains("recordedDurationSeconds\":null"))
    }
    @Test fun `weeks handle Sunday and new year consistently`() {
        assertEquals("2026-11-23",mondayFor("2026-11-29"));assertEquals("2026-12-28",mondayFor("2027-01-01"))
    }
}
