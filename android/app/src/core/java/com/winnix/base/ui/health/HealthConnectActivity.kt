package com.winnix.base.ui.health

import android.os.Bundle
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

/** Core keeps API 24 support and does not package the API 26 Health Connect SDK. */
class HealthConnectActivity: AppCompatActivity(){
    override fun onCreate(savedInstanceState: Bundle?){super.onCreate(savedInstanceState);setContentView(TextView(this).apply {setPadding(32,100,32,50);textSize=18f;text="Kết nối dữ liệu tập luyện\n\nBản Core có nhật ký, camera và đồng hồ, chưa kèm Health Connect. Bản Full dành cho Android 8 trở lên; tính năng Health Connect cần Android 9 trở lên và dịch vụ tương thích. Có thể xem bản đã nhập từ web."})}
}
