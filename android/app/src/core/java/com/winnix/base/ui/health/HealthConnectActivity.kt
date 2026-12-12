package com.winnix.base.ui.health

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.winnix.base.ui.product.WorkoutUi

/** Core keeps API 24 support and does not package the API 26 Health Connect SDK. */
class HealthConnectActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val page = WorkoutUi.scrollPage(this)
        WorkoutUi.heading(page, "Kết nối dữ liệu tập luyện", 28f)
        val message = WorkoutUi.card(page)
        WorkoutUi.heading(message, "Health Connect")
        message.addView(WorkoutUi.text(this,
            "Bản Core có nhật ký, camera và đồng hồ. Để kết nối Health Connect, dùng bản Full trên Android 9 trở lên với dịch vụ tương thích. Bạn có thể xem bản đã nhập trên web."))
        page.addView(WorkoutUi.button(this, "Quay lại", WorkoutUi.Action.SECONDARY) { finish() }, WorkoutUi.item(this))
    }
}
