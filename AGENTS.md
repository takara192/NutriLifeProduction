# NutriMate — Hướng dẫn cho coding agent

- Đọc `docs/MEMORY.md`, `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md` và mục tiến độ liên quan trước khi đề xuất hoặc sửa code. Khi làm C, đối chiếu `docs/IMPLEMENTATION_PLAN.md` và các mục liên quan trong `docs/SPEC_C_V2.md`. Khi làm D, đọc `docs/Van_dong/`.
- Từ 12/12/2026, người dùng phụ trách toàn bộ NutriMate (A–D). Agent có thể làm việc ở mọi phân hệ và các điểm tích hợp trong phạm vi nhiệm vụ người dùng giao. Khi thay đổi hợp đồng, quyền truy cập hoặc schema, kiểm tra các bên sử dụng và khả năng tương thích dữ liệu hiện có.
- Ưu tiên cập nhật tệp hiện có và gom các nội dung vào một tệp khi có thể. Với biểu đồ báo cáo, ưu tiên một dự án Visual Paradigm (`.vpp`). Chỉ tạo tệp riêng khi định dạng đầu ra hoặc công cụ cần đến, hoặc người dùng yêu cầu.
- Dùng stack và hợp đồng hiện hành trong `docs/DECISIONS.md`. Kiểm tra mã đang chạy, kiểu dữ liệu và quyền trước khi sửa luồng tích hợp.
- Phát triển trên mã hiện hành và giữ kiến trúc modular monolith. Chỉ dùng fixture hoặc mock trong môi trường dev/test.
- Gợi ý C2 kết hợp AI cục bộ và thuật toán theo quyết định 2026-12-01 trong `docs/DECISIONS.md`: AI chỉ chọn trong tập ứng viên và giải thích, thuật toán tính số liệu và là đường dự phòng. Không tự mở rộng AI sang chức năng khác hoặc nhà cung cấp bên ngoài. Backend tính dữ liệu dinh dưỡng, kiểm quyền theo phiên, validation, quy đổi đúng đơn vị, bảo toàn snapshot/version, transaction và revision. Không ghi dữ liệu chính thức từ preview. Không sửa nhật ký B khi đổi kế hoạch.
- Trước khi thay đổi: đọc cấu trúc repo, git status và chỉ dẫn hiện có; đề xuất kế hoạch nhỏ, nêu giả định. Không ghi đè thay đổi của người khác, không push/merge hoặc chạy migration phá hủy dữ liệu khi chưa được yêu cầu.
- Sau mỗi nhiệm vụ: chạy test liên quan nếu có môi trường, báo lệnh/kết quả thực tế, file sửa, rủi ro và cập nhật `docs/PROGRESS.md`. Chỉ cập nhật `docs/DECISIONS.md` khi có quyết định mới được xác nhận; ghi đề xuất riêng. Không ghi khống kết quả. Không lưu secret, token hay dữ liệu cá nhân thật vào Git.
- Giải thích bằng tiếng Việt, dùng thuật ngữ và tên code tiếng Anh nhất quán. Phân biệt yêu cầu đã chốt, mặc định đề xuất và blocker.
- Phạm vi D dùng tên **Vận động** trong sản phẩm, mã nguồn, CSDL và báo cáo. Không gắn nhãn phiên bản sản phẩm vào tên phân hệ. Đặc tả hiện hành ở `docs/Van_dong/`.
