# Chức năng 4 — Thống kê và đánh giá tiến bộ

Bộ thiết kế lập ngày 05/12/2026 từ đặc tả mục 7, quyết định I3 và N3 cùng thiết kế Chức năng 1–3. API sản phẩm, cách hiển thị trên Android/web và giới hạn kiểm chứng có tại [Hiện thực và kiểm thử](../04_Hien_thuc_va_kiem_thu.md).

| Tệp | Nội dung | Sơ đồ |
| --- | --- | --- |
| [01_Nghiep_vu.md](01_Nghiep_vu.md) | Bài toán, 7 chức năng con, luật đếm chung, thống kê buổi/bài/chất lượng/kiểm tra, điều chỉnh khối lượng và hoàn tác, gợi ý mốc, thống kê Admin, dữ liệu cho B và màn chung, quy tắc TB-1…TB-16, ví dụ, giả định | — |
| [02_Use_case.md](02_Use_case.md) | Biểu đồ use case và kịch bản UC4.1–UC4.7 | Use case |
| [03_Thiet_ke_tinh.md](03_Thiet_ke_tinh.md) | Lớp thực thể, lớp thiết kế (Facade, Strategy, Chain of Responsibility, Observer, Adapter), API, CSDL | Lớp ×2, ERD |
| [04_Thiet_ke_dong.md](04_Thiet_ke_dong.md) | Tuần tự 6 luồng, trạng thái điều chỉnh và gợi ý mốc, hoạt động xét luật điều chỉnh và xác định gợi ý | Tuần tự ×6, trạng thái ×2, hoạt động ×2 |

## Tóm tắt nhanh

- **Thống kê tính khi đọc** từ buổi, hiệp và phân tích AI. Chỉ tính Hoàn thành/Một phần chưa xóa. Số lần dùng số xác nhận, còn chất lượng tư thế dùng số máy đếm của hiệp AI.
- **Chuỗi tuần** theo mục tiêu tuần chốt vào thứ Hai. Mỗi ngày tính tối đa một buổi.
- **Điều chỉnh tự động** chỉ từ buổi kế hoạch. Đau thì giảm ngay. Hai buổi Khó thì giảm, hai buổi Dễ và đạt đủ thì tăng. Không chạm buổi kiểm tra. Mọi điều chỉnh có thông báo và hoàn tác.
- **Gợi ý mốc** khi kế hoạch hoàn thành: lên mốc, lặp lại, hoặc làm lại kiểm tra bằng AI. Đồng ý mới mở lập lại kế hoạch ở Chức năng 1.
- **Admin** chỉ thấy số tổng hợp. **B** nhận kcal ước tính theo ngày. **Màn chung** nhận thẻ Hôm nay và Tiến độ.
- MySQL dùng `workout_adjustments` chứa thay đổi từng mục, `workout_week_targets` lưu mục tiêu tuần và `workout_runs` cung cấp nguồn cho gợi ý khi đọc.

Cách xem và xuất sơ đồ giống [Chức năng 1](../Chuc_nang_1_Lap_ke_hoach/README.md#xem-và-xuất-sơ-đồ).
