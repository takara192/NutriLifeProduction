package com.winnix.base.ui.health

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import com.winnix.base.ui.product.WorkoutUi

class HealthPrivacyActivity : AppCompatActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val page = WorkoutUi.scrollPage(this)
        WorkoutUi.heading(page, "Health Connect và NutriMate", 28f)
        val sections = listOf(
            "Quyền đọc buổi tập" to "Ứng dụng chỉ xin quyền đọc buổi tập khi bạn chủ động sử dụng. Bạn xem nguồn, thời gian và chọn buổi trước khi cho phép lưu bản sao vào tài khoản NutriMate để xem trên Android, web và báo cáo. Chỉ nguồn đủ điều kiện sử dụng mới được lưu.",
            "Dữ liệu và phạm vi sử dụng" to "Không xin đọc quãng đường, vị trí, tuyến đường, bước chân, nhịp tim hoặc ghi ngược dữ liệu. Không gửi dữ liệu Health Connect sang trợ lý hay dịch vụ AI. Không đọc nền.",
            "Thu hồi quyền và xóa bản sao" to "Bạn có thể từ chối hoặc thu hồi quyền trong Health Connect. Việc cập nhật sẽ dừng và NutriMate giữ bản sao cho đến khi bạn xóa hoặc chính sách nguồn yêu cầu xử lý khác. Dừng nhận trên NutriMate khác với thu hồi quyền hệ điều hành. Xóa bản sao NutriMate không xóa buổi ở ứng dụng nguồn hay Health Connect.",
            "Dữ liệu trong báo cáo" to "Bản nghi trùng và bản chưa xác minh thay đổi không được tính thêm vào tổng chính. Thời gian theo nguồn là khoảng bắt đầu–kết thúc, được trình bày riêng với thời lượng buổi nội bộ."
        )
        for ((heading, detail) in sections) {
            val card = WorkoutUi.card(page)
            WorkoutUi.heading(card, heading)
            card.addView(WorkoutUi.text(this, detail))
        }
        page.addView(WorkoutUi.text(this, "Đây là bản triển khai đồ án. Chính sách khi phát hành phải khớp cấu hình dịch vụ và nội dung công bố trên Google Play.", color = WorkoutUi.muted),
            WorkoutUi.item(this))
        page.addView(WorkoutUi.button(this, "Quay lại", WorkoutUi.Action.SECONDARY) { finish() }, WorkoutUi.item(this))
    }
}
