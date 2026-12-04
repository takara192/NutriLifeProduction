package com.winnix.base.workout

import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.matches
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.winnix.base.ui.core.MainActivity
import org.hamcrest.Matchers.allOf
import org.hamcrest.Matchers.equalTo
import com.google.android.material.card.MaterialCardView
import org.junit.Test
import org.junit.runner.RunWith

/** Run explicitly on the test emulator, with adb reverse tcp:3000 tcp:3000. */
@RunWith(AndroidJUnit4::class)
class WorkoutFlowTest {
    private fun waitForText(text: String) {
        val end=System.currentTimeMillis()+20_000
        var last: Throwable?=null
        while(System.currentTimeMillis()<end) {
            try { onView(withText(text)).perform(scrollTo()).check(matches(isDisplayed()));return } catch (e: Exception) { last=e } catch (e: AssertionError) { last=e }
            Thread.sleep(200)
        }
        throw AssertionError("UI did not show: $text",last)
    }
    @Test fun createAndReadWorkoutThroughRealApi() {
        val webName=InstrumentationRegistry.getArguments().getString("webWorkoutName")
        val name="Android → Web · "+System.currentTimeMillis()
        ActivityScenario.launch(MainActivity::class.java).use {
            onView(withText("Phiên phát triển (chưa nối đăng nhập chung)")).perform(click())
            onView(withHint("Địa chỉ API")).perform(replaceText("http://127.0.0.1:3000/"))
            onView(withHint("Mã phiên thử nghiệm")).perform(replaceText("dev-alice-token"),closeSoftKeyboard())
            onView(withText("Dùng phiên")).perform(click())
            if(webName!=null) waitForText(webName) else waitForText("Nhật ký vận động")
            onView(withText("+ Ghi buổi đã tập")).perform(scrollTo(),click())
            onView(withHint("Tên buổi · tùy chọn")).perform(scrollTo(),replaceText(name),closeSoftKeyboard())
            onView(withText("+ Thêm bài tập")).perform(scrollTo(),click())
            onView(allOf(withText("Chọn · Số lần / hiệp"),isDescendantOfA(allOf(isAssignableFrom(MaterialCardView::class.java),hasDescendant(withText("Squat")))))).perform(scrollTo(),click())
            onView(withHint("Số lần")).perform(scrollTo(),replaceText("10"),closeSoftKeyboard())
            onView(withText("+ Thêm hiệp")).perform(scrollTo(),click())
            onView(withTagValue(equalTo("items[0].sets[1].confirmedReps"))).perform(scrollTo(),replaceText("8"),closeSoftKeyboard())
            onView(withText("Xem tổng kết →")).perform(scrollTo(),click())
            onView(withText("Xác nhận lưu")).perform(scrollTo(),click())
            waitForText(name)
            onView(withText("Hiệp 1: 10 lần")).perform(scrollTo()).check(matches(isDisplayed()))
            onView(withText("Hiệp 2: 8 lần")).perform(scrollTo()).check(matches(isDisplayed()))
            it.recreate()
            waitForText(name)
        }
        // New activity + ViewModel reads the stored record from the API again.
        ActivityScenario.launch(MainActivity::class.java).use {
            waitForText(name)
            onView(allOf(withText("Xem chi tiết"),isDescendantOfA(allOf(isAssignableFrom(MaterialCardView::class.java),hasDescendant(withText(name)))))).perform(scrollTo(),click())
            waitForText("Hiệp 1: 10 lần")
        }
    }
}
