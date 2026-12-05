# NutriMate — Hướng dẫn cho coding agent

- Đọc `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PROGRESS.md` trước khi đề xuất hoặc sửa code. Đọc các mục liên quan trong `docs/SPEC_C_V2.md` khi triển khai. PDF trong docs dùng đối chiếu sơ đồ.
- Chủ phạm vi hiện tại: thành viên C (C1 công thức, C2 thực đơn tuần, C3 mua sắm). Không tự sửa nghiệp vụ hay bảng thuộc A/B/D. Nếu cần thay đổi hợp đồng, nêu rõ đề xuất và xin xác nhận.
- Dùng stack và hợp đồng V1 trong `docs/DECISIONS.md`. Thành viên C đặt chuẩn tích hợp. Kiểm tra kiểu dữ liệu và quyền sở hữu trước khi nối mô-đun A/B/D.
- Xây mới, không giả định tồn tại code NutriMate cũ. Ưu tiên modular monolith và adapter dev/test cho A/B; không dùng mock ở production.
- Gợi ý C2 kết hợp AI cục bộ và thuật toán theo quyết định 2026-12-01 trong `docs/DECISIONS.md`: AI chỉ chọn trong tập ứng viên và giải thích, thuật toán tính số liệu và là đường dự phòng. Không tự mở rộng AI sang chức năng khác hoặc nhà cung cấp bên ngoài. Backend tính dữ liệu dinh dưỡng, kiểm quyền theo phiên, validation, quy đổi đúng đơn vị, bảo toàn snapshot/version, transaction và revision. Không ghi dữ liệu chính thức từ preview. Không sửa nhật ký B khi đổi kế hoạch.
- Trước khi thay đổi: đọc cấu trúc repo, git status và chỉ dẫn hiện có; đề xuất kế hoạch nhỏ, nêu giả định. Không ghi đè thay đổi của người khác, không push/merge hoặc chạy migration phá hủy dữ liệu khi chưa được yêu cầu.
- Sau mỗi nhiệm vụ: chạy test liên quan nếu có môi trường, báo lệnh/kết quả thực tế, file sửa, rủi ro và cập nhật `docs/PROGRESS.md`. Chỉ cập nhật `docs/DECISIONS.md` khi có quyết định mới được xác nhận; ghi đề xuất riêng. Không ghi khống kết quả. Không lưu secret, token hay dữ liệu cá nhân thật vào Git.
- Giải thích bằng tiếng Việt, dùng thuật ngữ và tên code tiếng Anh nhất quán. Phân biệt yêu cầu đã chốt, mặc định đề xuất và blocker.
- Phạm vi D dùng tên **Vận động** trong sản phẩm, mã nguồn, CSDL và báo cáo. Không gắn nhãn phiên bản sản phẩm vào tên phân hệ. Đặc tả hiện hành ở `docs/Van_dong/`.
