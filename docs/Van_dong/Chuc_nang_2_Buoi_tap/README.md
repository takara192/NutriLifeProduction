# Chức năng 2 — Người tập thực hiện buổi tập có hướng dẫn

Bộ thiết kế lập ngày 05/12/2026 từ đặc tả mục 5 và thiết kế Chức năng 1. Luồng buổi tập trên Android/web, hợp đồng API, CSDL chạy thật và kết quả kiểm tra ở [Hiện thực và kiểm thử](../04_Hien_thuc_va_kiem_thu.md).

| Tệp | Nội dung | Sơ đồ |
| --- | --- | --- |
| [01_Nghiep_vu.md](01_Nghiep_vu.md) | Bài toán, 7 chức năng con, nguồn buổi, chọn chế độ, chạy bài Thông thường, vòng đời, lưu/khôi phục/đổi thiết bị, offline, tổng kết và nhật ký, quy tắc BT-1…BT-16, ví dụ, giả định | — |
| [02_Use_case.md](02_Use_case.md) | Biểu đồ use case và kịch bản UC2.1–UC2.7 | Use case |
| [03_Thiet_ke_tinh.md](03_Thiet_ke_tinh.md) | Lớp thực thể, lớp client (State, Template Method, Command, Factory Method), lớp server (Facade, Observer, Adapter), API, CSDL | Lớp ×3, ERD |
| [04_Thiet_ke_dong.md](04_Thiet_ke_dong.md) | Tuần tự 6 luồng, trạng thái buổi và thiết bị điều khiển, hoạt động chọn chế độ và xác định kết quả | Tuần tự ×6, trạng thái ×2, hoạt động ×2 |

## Tóm tắt nhanh

- **Nguồn buổi:** buổi kế hoạch (đẩy con trỏ), set tự tạo, tập tự do, làm lại buổi kiểm tra (không đẩy con trỏ).
- **Chụp nội dung khi bắt đầu**, chọn chế độ **từng bài**: khởi động/giãn cơ luôn Thông thường, bài chính ưu tiên AI.
- **Một khuôn cho mọi bài:** giới thiệu → 3-2-1 → thực hiện → lưu hiệp → nghỉ. AI (Chức năng 3) chỉ thay phần thực hiện và ghi kết quả.
- **Lưu sau mỗi hiệp**, chống trùng bằng mã hiệp và mã lệnh. Một buổi đang dở mỗi tài khoản, một thiết bị điều khiển, chuyển thiết bị bằng thế hệ điều khiển.
- **Offline Android** bằng hàng đợi lệnh. Xung đột buổi kế hoạch cùng ngày → buổi thêm.
- **Kết thúc:** Hoàn thành / Một phần / Hủy theo bài chính. Chức năng 1 đẩy con trỏ. Chức năng 4 nhận sự kiện.
- MySQL dùng `workout_runs` chứa snapshot và danh sách kết quả, `workout_run_commands` chống trùng và `workout_offline_preparations` quản lý gói tải trước.

Cách xem và xuất sơ đồ giống [Chức năng 1](../Chuc_nang_1_Lap_ke_hoach/README.md#xem-và-xuất-sơ-đồ).
