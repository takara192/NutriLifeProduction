package com.winnix.base.workout

import android.view.View
import android.widget.DatePicker
import androidx.test.core.app.ActivityScenario
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.UiController
import androidx.test.espresso.ViewAction
import androidx.test.espresso.action.ViewActions.*
import androidx.test.espresso.assertion.ViewAssertions.*
import androidx.test.espresso.matcher.ViewMatchers.*
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.google.android.material.card.MaterialCardView
import com.winnix.base.ui.core.MainActivity
import org.hamcrest.Matcher
import org.hamcrest.Matchers.*
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import java.net.HttpURLConnection
import java.net.URL

@RunWith(AndroidJUnit4::class)
class WorkoutMilestoneTwoFlowTest {
    private fun waitFor(text: String,enabled: Boolean=false){
        val until=System.currentTimeMillis()+20_000;var last: Throwable?=null
        while(System.currentTimeMillis()<until){try{val v=onView(withText(text));v.perform(scrollTo()).check(matches(if(enabled)isEnabled()else isDisplayed()));return}catch(e: Exception){last=e}catch(e: AssertionError){last=e};Thread.sleep(200)}
        throw AssertionError("Did not show $text",last)
    }
    private fun session(token: String){
        onView(withText("Phiên phát triển (chưa nối đăng nhập chung)")).perform(scrollTo(),click())
        onView(withHint("Địa chỉ API")).perform(replaceText("http://127.0.0.1:3000/"))
        onView(withHint("Mã phiên thử nghiệm")).perform(replaceText(token),closeSoftKeyboard())
        onView(withText("Dùng phiên")).perform(click());waitFor("+ Ghi buổi đã tập",true)
    }
    private fun cardButton(label: String,title: String)=onView(allOf(withText(label),isDescendantOfA(allOf(isAssignableFrom(MaterialCardView::class.java),hasDescendant(withText(title))))))
    private fun get(path: String): Pair<Int,JSONObject>{
        val connection=URL("http://127.0.0.1:3000/api/v1$path").openConnection() as HttpURLConnection
        connection.setRequestProperty("Authorization","Bearer dev-alice-token")
        return try{val status=connection.responseCode;status to JSONObject((if(status<400)connection.inputStream else connection.errorStream).bufferedReader().use { it.readText() })}finally{connection.disconnect()}
    }
    @Test fun draftFromWebRecoversLocallyThenEditsDeletesAndUpdatesReport(){
        val name=InstrumentationRegistry.getArguments().getString("incomingDraftName")?:throw AssertionError("Prepare the web draft first")
        val baseline=get("/reports/workouts/weekly?weekStart=2021-03-01").second.getJSONObject("data").getInt("workoutCount")
        ActivityScenario.launch(MainActivity::class.java).use {
            session("dev-alice-token")
            onView(withText("Bản nháp")).perform(scrollTo(),click());waitFor(name)
            cardButton("Mở bản nháp",name).perform(scrollTo(),click())
            onView(withHint("Tổng thời lượng (phút)")).perform(scrollTo(),replaceText("30"),closeSoftKeyboard())
            onView(withTagValue(equalTo("items[0].sets[0].confirmedReps"))).perform(scrollTo(),replaceText("9"),closeSoftKeyboard())
        }
        ActivityScenario.launch(MainActivity::class.java).use {
            waitFor("Khôi phục nội dung")
            session("dev-bob-token");onView(withText("Khôi phục nội dung")).check(doesNotExist())
            session("dev-alice-token");waitFor("Khôi phục nội dung")
            onView(withText("Khôi phục nội dung")).perform(scrollTo(),click())
            onView(withTagValue(equalTo("items[0].sets[0].confirmedReps"))).check(matches(withText("9")))
            onView(withText("Lưu nháp lên hệ thống")).perform(scrollTo(),click())
            waitFor("Đã lưu nháp lên hệ thống. Có thể mở trên Android/web; chưa tính báo cáo.")
            onView(withText("Xem tổng kết →")).perform(scrollTo(),click());onView(withText("Xác nhận lưu")).perform(scrollTo(),click());waitFor(name)
            val list=get("/workouts?q="+java.net.URLEncoder.encode(name,"UTF-8")).second.getJSONObject("data").getJSONArray("items")
            assertEquals(1,list.length());val id=list.getJSONObject(0).getString("id")
            val original=get("/workouts/$id").second.getJSONObject("data").getJSONArray("items").getJSONObject(0).getJSONArray("sets").getJSONObject(0).getString("id")
            onView(withText("Sửa buổi tập")).perform(scrollTo(),click())
            onView(withTagValue(equalTo("items[0].sets[0].confirmedReps"))).perform(scrollTo(),replaceText("12"),closeSoftKeyboard())
            onView(withHint("Tổng thời lượng (phút)")).perform(scrollTo(),replaceText("25"),closeSoftKeyboard())
            onView(withText("Xem tổng kết →")).perform(scrollTo(),click());onView(withText("Xác nhận lưu")).perform(scrollTo(),click());waitFor("Đã cập nhật buổi tập.")
            val edited=get("/workouts/$id").second.getJSONObject("data");assertEquals(2,edited.getInt("revision"));assertEquals(1500,edited.getInt("recordedDurationSeconds"));val set=edited.getJSONArray("items").getJSONObject(0).getJSONArray("sets").getJSONObject(0);assertEquals(original,set.getString("id"));assertEquals(12,set.getInt("confirmedReps"))
            onView(withText("Tiến độ")).perform(scrollTo(),click());waitFor("Tuần từ "+java.time.LocalDate.now(com.winnix.base.domain.workout.workoutZone).with(java.time.temporal.TemporalAdjusters.previousOrSame(java.time.DayOfWeek.MONDAY)))
            onView(withText(startsWith("Tuần từ "))).perform(scrollTo(),click())
            onView(isAssignableFrom(DatePicker::class.java)).perform(object: ViewAction {
                override fun getConstraints(): Matcher<View> = isAssignableFrom(DatePicker::class.java)
                override fun getDescription()="select report week"
                override fun perform(ui: UiController,view: View){(view as DatePicker).updateDate(2021,2,1);ui.loopMainThreadUntilIdle()}
            })
            onView(withId(android.R.id.button1)).perform(click());waitFor("${baseline+1} buổi đã ghi")
            cardButton("Xem các buổi ngày này","2021-03-05").perform(scrollTo(),click());waitFor(name)
            cardButton("Xem chi tiết",name).perform(scrollTo(),click());waitFor(name)
            onView(withText("Xóa buổi tập")).perform(scrollTo(),click());onView(withText("Xóa buổi")).perform(click());waitFor("Chưa có buổi tập. Bắt đầu bằng một buổi bạn đã tập.")
            assertEquals(410,get("/workouts/$id").first)
            onView(withText("Tiến độ")).perform(scrollTo(),click());waitFor("$baseline buổi đã ghi")
        }
    }
}
