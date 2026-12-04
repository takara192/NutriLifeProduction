# Bàn giao phần A trên bản NutriMate tích hợp

Bản bàn giao dưới đây mô tả nghiệm thu ngày 02/12/2026. Từ 04/12/2026, API A dùng Node.js/Express và MySQL. Xem [MODULE_A.md](MODULE_A.md) và [PROGRESS.md](PROGRESS.md) để chạy bản hiện hành và xem kết quả kiểm chứng mới.

## Nguồn cập nhật

Theo yêu cầu của chủ phần A, mã nguồn được đọc từ `origin/feat/hoang-nutrimate-module-a`, commit `02c4d0d`. Luồng từ nhánh này được chuyển sang giao diện React thống nhất trên nền main `cd800a8`, tại nhánh local `feat/hoang-complete-module-a`.

| Mã trên nhánh của A | Vị trí trên giao diện tích hợp |
| --- | --- |
| App.js, google-ui.js, google-login.js, google-links.js | src/account-page.tsx, src/account-a/google-account.tsx |
| Workspace.js, profile-ui.js | src/account-page.tsx (hồ sơ, bước thiết lập đầu tiên) |
| goals-ui.js | src/account-a/goals-page.tsx (nháp có revision, hỏi bổ sung, lưu/mở lại, xác nhận) |
| reminder-ui.js, schedule-ui.js | src/account-a/notifications-page.tsx, models.ts |
| inbox-ui.js, notification-links.js | notifications-page.tsx và liên kết thông báo trong src/main.tsx |

Các đường dẫn `src/` ở bảng trên tính từ `frontend/web/`. Mã Expo gốc tiếp tục nằm trong `frontend/account/`; API nằm trong `backend/account/`. Các bổ sung FCM và định danh dùng chung từ main được giữ nguyên.

## Chức năng hiện có

- A1: đăng ký, đăng nhập, xác nhận mật khẩu mới và hiển thị/ẩn mật khẩu; Google và liên kết Google theo email đã đăng nhập; hồ sơ; danh sách thiết bị cùng thời điểm hoạt động; thu hồi phiên; đổi, yêu cầu đặt lại và xác nhận đặt lại mật khẩu; đăng xuất. Mật khẩu mới tối thiểu 10 ký tự như schema trên nhánh A.
- A2: lựa chọn AI hoặc nhập tay, hiển thị bộ xử lý đang dùng, hỏi bổ sung, xem/sửa lịch và ngày hiệu lực; lưu nháp trên máy chủ, mở lại với revision mới; giữ revision xác nhận để thử lại sau lỗi mạng; xem mục tiêu hiện hành, tương lai và lịch sử. Bản nháp không thay đổi mục tiêu/lịch hoạt động trước khi xác nhận.
- A3: ba loại nhắc, chọn nhiều ngày/giờ, ngày bắt đầu/kết thúc; giữ nguyên cron nâng cao khi sửa, bật/tắt/xóa; xem lịch thực tế bảy ngày; đề xuất đổi lịch bằng AI hoặc chọn thủ công; bỏ/dời một lần và khôi phục; hộp thư có bộ lọc, phân trang, đánh dấu đọc khi mở, liên kết tới chức năng tương ứng và số chưa đọc cập nhật định kỳ.

## Chạy và kiểm tra

Dùng cách cài đặt/dịch vụ ở [PRODUCT_RELEASE.md](PRODUCT_RELEASE.md). Từ root:

```powershell
pnpm dev:product
```

Mở `http://127.0.0.1:5173/account`. Google giữ callback đã đăng ký trong `backend/account/.env`; giao diện tự chuyển sang hostname loopback tương ứng trước khi bắt đầu đăng nhập nếu cần. Proxy tài khoản giữ Host của trình duyệt. Google không tự gộp tài khoản chỉ vì email trùng.

Các API nháp `/api/setup-drafts` được chuyển tới A trong cả Vite và cấu hình Caddy. Các luồng khác tiếp tục dùng API hiện có; không có migration mới trong lượt chuyển giao diện này.

Kiểm thử backend A từ workspace với schema MySQL dành riêng cho test:

```powershell
pnpm --filter @nutrimate/backend test:account
```

Kiểm thử giao diện và API A từ root, dùng Node 24/pnpm 12 theo repository:

```powershell
pnpm --filter @nutrimate/web test:account
node scripts/account-a-smoke.mjs
```

Smoke tạo tài khoản/dữ liệu giả riêng trên DB dev local. Chỉ dùng địa chỉ loopback. Để kiểm một câu lịch bằng mô hình Generative AI thật đang cấu hình:

```powershell
$env:NUTRIMATE_REAL_AI="1"
node scripts/account-a-smoke.mjs
```

Không dùng script ghi dữ liệu này trên DB production. Giá trị thử chỉ phục vụ kiểm tra phần mềm.

## Bằng chứng đã chạy ngày 02/12/2026

- Backend A: 190 đạt, 1 ca gọi Gemini thật bỏ qua.
- Frontend A: 6 đạt, gồm cron nhiều ngày/tên thứ, bảo toàn lịch nâng cao, kiểm số buổi/giờ, giữ khóa lần nhắc gốc sau khi dời và đọc timestamp phiên ISO/epoch.
- Smoke qua Web chung: hồ sơ, nháp, mở lại, revision cũ bị từ chối, xác nhận gửi lại không trùng; lịch nhiều ngày, dời và khôi phục, bật/tắt, hộp thư; bắt đầu Google đúng hostname; thu hồi thiết bị và đăng xuất đạt.
- Ollama `qwen3:0.6b` thật: câu có thứ Ba/thứ Năm 19:30 cho đúng số buổi/ngày/giờ trong một bản nháp có thể sửa. Đây là ca kiểm tra cụ thể, không phải đánh giá độ chính xác tổng quát.
- Trình duyệt: đăng nhập tài khoản giả, lưu hồ sơ, tạo nháp bằng Ollama, lưu nháp rồi xác nhận với ngày hiệu lực tuần sau; lịch nhiều thứ xuất hiện; bỏ một lần và khôi phục thành công. Đã xem bố cục lịch ở kích thước cửa sổ hiện tại và đăng xuất tài khoản thử.

## Giới hạn kiểm chứng

Google mới kiểm tra bắt đầu luồng và các unit test hiện có, chưa hoàn tất xác minh tài khoản Google thật trong lượt này. SMTP, FCM/Expo push tới thiết bị thật, camera và SQL Server cần môi trường tương ứng. Trong bản Python được dùng khi lập biên bản này, việc xét hoàn thành bữa, buổi tập và thực đơn dùng các hook điều kiện trong `back_end/account/nutrimate/conditions.py`; nguồn đọc thực tế của B/C/D cần được nối theo hợp đồng đã có trước khi nghiệm thu điều kiện liên module. Mã mobile/Expo gốc và backend A được giữ nguyên trong lượt cập nhật này.
