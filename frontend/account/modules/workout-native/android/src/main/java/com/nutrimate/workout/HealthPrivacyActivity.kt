package com.nutrimate.workout

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class HealthPrivacyActivity : AppCompatActivity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        val padding = (24 * resources.displayMetrics.density).toInt()
        val content = TextView(this).apply {
            textSize = 18f
            setPadding(padding, padding, padding, padding)
            text = "NutriMate và Health Connect\n\n" +
                "NutriMate chỉ xin quyền đọc buổi tập để bạn xem trước trên thiết bị. " +
                "Khi bạn chọn nhập, máy chủ NutriMate nhận bản sao từ nguồn được phép. " +
                "Bạn có thể quản lý bản sao trong NutriMate và thu hồi quyền đọc trong Health Connect."
        }
        setContentView(ScrollView(this).apply { addView(content) })
    }
}
