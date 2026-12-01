package com.winnix.base.domain.workout

import com.winnix.base.data.workout.normalizeWorkoutBaseUrl
import org.junit.Assert.*
import org.junit.Test

class WorkoutSessionUrlTest {
    @Test fun `invalid endpoint stays a form error and release forbids cleartext`() {
        assertThrows(IllegalArgumentException::class.java) { normalizeWorkoutBaseUrl("bad url with spaces",true) }
        assertThrows(IllegalArgumentException::class.java) { normalizeWorkoutBaseUrl("http://127.0.0.1:3000/",false) }
        assertThrows(IllegalArgumentException::class.java) { normalizeWorkoutBaseUrl("https://user:password@example.com/",false) }
        assertEquals("http://10.0.2.2:3000/",normalizeWorkoutBaseUrl("http://10.0.2.2:3000",true))
        assertEquals("https://example.com/",normalizeWorkoutBaseUrl("https://example.com",false))
    }
}
