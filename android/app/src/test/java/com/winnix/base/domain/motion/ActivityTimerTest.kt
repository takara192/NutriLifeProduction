package com.winnix.base.domain.motion

import org.junit.Assert.*
import org.junit.Test

class ActivityTimerTest {
    @Test fun pauseAndRecoveryNeverCreditTimeClosedInBackground(){
        val t=ActivityTimerEngine(ActivityTimerSnapshot("id","walking"));t.start(1000,"2026-11-29T00:00:00Z");t.pause(3000);t.start(10000);assertEquals(2500L,t.elapsed(10500))
        val recovered=ActivityTimerEngine(t.snapshot(10500));assertEquals(CapturePhase.PAUSED,recovered.snapshot(100000).phase);assertEquals(2500L,recovered.elapsed(100000))
        recovered.start(100000);recovered.finish(101000,"2026-11-29T00:01:00Z");assertEquals(3500L,recovered.evidence()!!.activeDurationMs)
    }
    @Test fun emptyAndUnfinishedTimersHaveNoEvidence(){val t=ActivityTimerEngine(ActivityTimerSnapshot("id","cycling"));assertNull(t.evidence());t.finish(500);assertNull(t.evidence())}
}
