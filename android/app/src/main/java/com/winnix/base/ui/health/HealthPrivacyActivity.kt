package com.winnix.base.ui.health

import android.os.Bundle
import android.widget.ScrollView
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class HealthPrivacyActivity: AppCompatActivity(){
    override fun onCreate(savedInstanceState: Bundle?){super.onCreate(savedInstanceState);setContentView(ScrollView(this).apply {addView(TextView(this@HealthPrivacyActivity).apply {setPadding(36,100,36,80);textSize=17f;text="Health Connect và NutriMate\n\nỨng dụng chỉ xin quyền đọc buổi tập khi bạn chủ động sử dụng. Bạn xem nguồn, thời gian và chọn buổi trước khi cho phép lưu bản sao vào tài khoản NutriMate để xem trên Android/web và báo cáo. Chỉ nguồn đủ điều kiện sử dụng mới được lưu.\n\nKhông xin đọc quãng đường, vị trí/tuyến đường, bước chân, nhịp tim hoặc ghi ngược dữ liệu. Không gửi dữ liệu Health Connect sang trợ lý hay dịch vụ AI. Không đọc nền.\n\nBạn có thể từ chối/thu hồi quyền trong Health Connect; khi đó dừng cập nhật, không tự kết luận nguồn đã xóa. Bản sao đã nhập vẫn còn cho đến khi bạn xóa hoặc chính sách nguồn yêu cầu xử lý khác.\n\nDừng nhận trên NutriMate khác với thu hồi quyền hệ điều hành. Xóa bản sao NutriMate không xóa buổi ở ứng dụng nguồn hay Health Connect.\n\nBản nghi trùng và bản chưa xác minh thay đổi không được tính thêm vào tổng chính. Thời gian nguồn là khoảng bắt đầu–kết thúc, được trình bày riêng với thời lượng buổi nội bộ.\n\nĐây là bản triển khai đồ án. Chính sách khi phát hành phải khớp cấu hình dịch vụ và nội dung công bố trên Google Play."})})}
}
