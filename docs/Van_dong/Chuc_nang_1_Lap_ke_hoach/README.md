# Chức năng 1 — Người tập lập kế hoạch tập luyện

Bộ tài liệu Chức năng 1, chốt nghiệp vụ ngày 05/12/2026 (người dùng đồng ý P1–P7). Thiết kế bám lớp chương trình mẫu của Bước 1. [Hướng dẫn hiện thực và kiểm thử](05_Hien_thuc_va_kiem_thu.md) mô tả các luồng đang dùng.

| Tệp | Nội dung | Sơ đồ |
| --- | --- | --- |
| [01_Nghiep_vu.md](01_Nghiep_vu.md) | Bài toán, 6 chức năng con, thuật toán sinh kế hoạch, tùy chỉnh, lịch và con trỏ, set tự tạo, lập lại kế hoạch, quy tắc KH-1…KH-14, ví dụ, giả định | — |
| [02_Use_case.md](02_Use_case.md) | Biểu đồ use case và kịch bản UC1.1–UC1.6 | Use case |
| [03_Thiet_ke_tinh.md](03_Thiet_ke_tinh.md) | Lớp thực thể, lớp thiết kế với mẫu Builder/Strategy/Adapter, sơ đồ CSDL và mô tả bảng | Lớp ×2, ERD |
| [04_Thiet_ke_dong.md](04_Thiet_ke_dong.md) | Tuần tự 6 luồng, trạng thái kế hoạch/buổi, hoạt động sinh kế hoạch | Tuần tự ×6, trạng thái ×2, hoạt động |
| [05_Hien_thuc_va_kiem_thu.md](05_Hien_thuc_va_kiem_thu.md) | Hướng dẫn thao tác, hiện thực API và MySQL, kiểm thử | — |

## Tóm tắt nhanh

- **Đầu vào:** mốc, mục tiêu, số buổi/tuần (Beginner 2–4, mốc khác 2–5), ngày tập, giờ nhắc, độ dài buổi (Ngắn/Vừa/Dài), cân nặng nếu A thiếu.
- **Sinh kế hoạch:** chương trình (mốc, mục tiêu) → nhánh toàn thân (≤3 buổi) hoặc luân phiên (≥4) → 4 tuần × N buổi, buổi cuối là kiểm tra → sao chép thành bản chụp.
- **Chạy theo thứ tự buổi:** con trỏ `next_seq_no`; bỏ lỡ không bị nợ; Hoàn thành hoặc Một phần đều đẩy con trỏ.
- **Tùy chỉnh:** đổi bài cùng nhóm/biến thể/số liệu, phạm vi "Chỉ buổi này" hoặc "Tất cả buổi còn lại"; buổi kiểm tra và buổi đã tập bị khóa.
- **Set tự tạo:** buổi thêm, không đẩy con trỏ.
- **CSDL mới:** `workout_profiles`, `workout_plans`, `workout_plan_sessions`, `workout_plan_items`, `workout_custom_sets`, `workout_custom_set_items`, `workout_custom_set_days`. Không có bảng lịch.

## Xem và xuất sơ đồ

Sơ đồ viết bằng Mermaid ngay trong các tệp `.md`. Cả 13 sơ đồ đã được kiểm tra hiển thị bằng Mermaid 11 ngày 05/12/2026.

- Xem: GitHub, hoặc VS Code với tiện ích hỗ trợ Mermaid trong Markdown Preview.
- Đưa vào báo cáo: xuất từng sơ đồ ra PNG/SVG (ví dụ bằng Mermaid CLI), đánh số hình và ghi nguồn theo mẫu báo cáo.
