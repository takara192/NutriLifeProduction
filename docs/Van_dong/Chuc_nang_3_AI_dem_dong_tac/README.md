# Chức năng 3 — Nhận dạng và đếm động tác trực tiếp từ camera (AI)

Bộ thiết kế lập ngày 05/12/2026 từ đặc tả mục 6, quyết định A1, C2, N4 và kinh nghiệm pilot. Đọc [Hiện thực và kiểm thử](../04_Hien_thuc_va_kiem_thu.md) để đối chiếu ngưỡng thử nghiệm, bộ đếm dùng chung và điều kiện đánh giá trên người thật.

| Tệp | Nội dung | Sơ đồ |
| --- | --- | --- |
| [01_Nghiep_vu.md](01_Nghiep_vu.md) | Bài toán, 7 chức năng con, chuỗi xử lý trên thiết bị, chuẩn bị camera, đếm lần và đo giữ, mất quan sát, ngưỡng khởi đầu 8 bài chính, nhắc tư thế, xác nhận, kiểm thử chéo, quy tắc AI-1…AI-16, giả định | — |
| [02_Use_case.md](02_Use_case.md) | Biểu đồ use case và kịch bản UC3.1–UC3.7 | Use case |
| [03_Thiet_ke_tinh.md](03_Thiet_ke_tinh.md) | Lớp thực thể, lớp trên thiết bị (Strategy, Factory, Template Method, State, Observer, Adapter), giao diện chung của bộ phân tích, hồ sơ JSON, lớp server, CSDL | Lớp ×3, ERD |
| [04_Thiet_ke_dong.md](04_Thiet_ke_dong.md) | Tuần tự 6 luồng, trạng thái phiên camera, lần lặp, giây giữ, hoạt động xử lý một khung | Tuần tự ×6, trạng thái ×3, hoạt động |

## Tóm tắt nhanh

- **Chạy trên thiết bị:** camera → MediaPipe (33 điểm khớp) → cổng chất lượng → bộ phân tích của bài → sự kiện → số đếm, giọng nhắc, kết quả hiệp. Không lưu, không gửi ảnh/video.
- **Đếm một lần** khi đi đủ vòng TRÊN → DƯỚI → TRÊN, đủ thời gian tối thiểu. Mỗi lần được đánh giá đạt chuẩn / cần chỉnh / không đánh giá được.
- **Plank** tách giây giữ đúng / cần chỉnh / không quan sát. Mục tiêu tính theo giây giữ đúng.
- **Kết quả hiệp** lưu số máy đếm (bất biến) và số xác nhận, cùng mã và phiên bản hồ sơ phân tích.
- Điểm mở rộng là tín hiệu theo bài và máy trạng thái trong bộ phân tích dùng chung. Web chạy module trực tiếp, Android đóng gói module cùng APK.
- MySQL lưu phân tích trong kết quả hiệp của `workout_runs`, cùng phiên bản luật và số người tập xác nhận.

Cách xem và xuất sơ đồ giống [Chức năng 1](../Chuc_nang_1_Lap_ke_hoach/README.md#xem-và-xuất-sơ-đồ).
