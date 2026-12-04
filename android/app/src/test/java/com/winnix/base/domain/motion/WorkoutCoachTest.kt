package com.winnix.base.domain.motion

import org.junit.Assert.*
import org.junit.Test

class WorkoutCoachTest {
    @Test fun recognizesTwoStartingPosesAndRejectsUnknownOrUnstableInput() {
        for (code in coachExercises) {
            val recognizer = CoachRecognition()
            assertNull(recognizer.observe(pose(0, code)))
            assertNull(recognizer.observe(pose(120, code)))
            assertEquals(code, recognizer.observe(pose(240, code)))
            assertNull(recognizer.observe(pose(380, null)))
            assertNull(recognizer.observe(pose(500, code)))
        }
        val recognizer = CoachRecognition()
        repeat(4) { assertNull(recognizer.observe(pose(it * 120L, "front"))) }
        assertNull(recognizer.observe(pose(600, "squat")))
        assertNull(recognizer.observe(pose(1300, "squat")))
    }

    @Test fun countsShallowAttemptSeparatelyAndReportsWhatToChange() {
        val legacy = trace("squat", CURRENT_MOTION_ALGORITHM)
        val coach = trace("squat", COACH_MOTION_ALGORITHM)
        for (sample in listOf(legacy, coach)) {
            sample.phase(175.0, 5)
            sample.phase(128.0, 6)
            sample.phase(175.0, 6)
        }
        assertEquals(0, legacy.finish().machineReps)
        val result = coach.finish()
        assertEquals(1, result.machineReps)
        assertEquals(1, result.needsAdjustmentReps)
        assertEquals(listOf("SHALLOW_RANGE"), result.repetitions.single().feedbackCodes)
    }

    @Test fun detectsHipDropBeforePushUpIsCountedAndStoresItOnTheRep() {
        val coach = trace("push_up", COACH_MOTION_ALGORITHM)
        coach.phase(175.0, 5)
        coach.phase(82.0, 6)
        coach.phase(132.0, 5, hipOffset = .09)
        assertEquals(0, coach.display.repetitions)
        assertEquals("HIP_DROPPED", coach.display.coachCue?.code)
        coach.phase(170.0, 6)
        val rep = coach.finish().repetitions.single()
        assertEquals(RepAssessment.NEEDS_ADJUSTMENT, rep.status)
        assertTrue("HIP_DROPPED" in rep.feedbackCodes)
    }

    @Test fun recordsIncompleteExtensionAndDoesNotFabricateRepAcrossCameraLoss() {
        val incomplete = trace("squat", COACH_MOTION_ALGORITHM)
        incomplete.phase(175.0, 5)
        incomplete.phase(80.0, 6)
        incomplete.phase(149.0, 8)
        assertEquals(listOf("INCOMPLETE_EXTENSION"), incomplete.finish().repetitions.single().feedbackCodes)

        val interrupted = trace("push_up", COACH_MOTION_ALGORITHM)
        interrupted.phase(175.0, 5)
        interrupted.phase(80.0, 4)
        interrupted.missing()
        interrupted.phase(175.0, 8)
        val analysis = interrupted.finish()
        assertEquals(0, analysis.machineReps)
        assertEquals(1, analysis.observationGaps)
    }

    private fun pose(time: Long, code: String?): PoseObservation {
        if (code == null) return PoseObservation(time, 1000, 1000, emptyList(), 20.0)
        val points = MutableList(33) { PosePoint(.5f, .5f, 0f, 0f) }
        fun point(id: Int, x: Float, y: Float) { points[id] = PosePoint(x, y, .95f, .95f) }
        if (code == "push_up") {
            point(11, .25f, .40f); point(13, .25f, .51f); point(15, .25f, .62f)
            point(23, .51f, .44f); point(27, .80f, .48f)
        } else {
            point(11, .45f, .20f); point(23, .45f, .46f); point(25, .46f, .67f); point(27, .45f, .88f)
            if (code == "front") point(12, .70f, .20f)
        }
        return PoseObservation(time, 1000, 1000, listOf(points), 20.0)
    }

    private fun trace(exercise: String, version: String) = Trace(MotionEngine(MotionSnapshot(
        "trace", exercise, MotionModels.lite.id, "BACK", algorithmVersion = version,
    )))

    private class Trace(private val engine: MotionEngine) {
        private var now = 1000L
        init { engine.start(now, "2026-11-29T00:00:00Z") }
        val display get() = engine.display(now)
        fun phase(angle: Double, frames: Int, hipOffset: Double? = null) {
            repeat(frames) {
                now += 120
                engine.feed(now, MotionFeatures(angle, 170.0, "LEFT", true, hipOffset = hipOffset), 20.0)
            }
        }
        fun missing() { now += 120; engine.feed(now, null, 20.0) }
        fun finish(): MotionAnalysis {
            engine.finish(now + 20, "2026-11-29T00:00:12Z")
            return requireNotNull(engine.analysis())
        }
    }
}
