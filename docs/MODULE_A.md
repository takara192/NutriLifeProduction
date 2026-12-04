# NutriMate Module A

API Node.js/Express trong `backend/account/src` dùng MySQL chung của NutriMate. Migration 006 tạo các bảng tài khoản, phiên, hồ sơ, mục tiêu, lịch, thông báo và OAuth. Cấu hình kết nối lấy từ `backend/.env`. Có thể đặt biến riêng của A trong `backend/account/.env`. Xem [hướng dẫn triển khai](PRODUCT_RELEASE.md) để chuẩn bị schema, chuyển dữ liệu cũ và khởi chạy cùng B/C/D.

## API và phiên đăng nhập

`pnpm dev:account:api` khởi động API ở cổng 8000 mặc định. `pnpm dev:product` mở giao diện web tích hợp ở cổng 5173. Web gửi cookie phiên HttpOnly và header `X-NutriMate-Client: web` cho lệnh ghi. Android gửi Bearer cho API native. Tài khoản giữ nguyên định danh A dạng chuỗi 32 ký tự hex trên API. Adapter tích hợp chuẩn hóa sang UUID cho B/C/D.

- `/api/auth/register`, `/api/auth/login`, `/api/auth/me`, `/api/auth/logout` cho luồng tài khoản.
- `/api/auth/sessions` liệt kê phiên và cho thu hồi theo thiết bị.
- `/api/auth/password/change` và nhóm `/api/auth/password/reset` xử lý đổi và đặt lại mật khẩu. Cấu hình `PUBLIC_URL` và SMTP để gửi mã. Ở môi trường local, `DEBUG_RESET_TOKENS=1` cho ghi mã thử ra log.
- Đăng nhập và liên kết Google dùng cùng phiên NutriMate. Xem [đăng nhập Google](GOOGLE_LOGIN.md).

Dùng `JWT_SECRET` ổn định, ít nhất 32 byte, để giữ hiệu lực phiên qua các lần khởi động và giữa các worker. Triển khai HTTPS bật `COOKIE_SECURE=1`.

## Hồ sơ và mục tiêu

`GET /api/profile` trả hồ sơ của tài khoản hiện tại hoặc giá trị trống mặc định. `PUT /api/profile` thay toàn bộ hồ sơ. Ngày hiệu lực ở `/api/goals` xác định phiên bản mục tiêu. `/api/goals/active?date=YYYY-MM-DD` trả mục tiêu đã có hiệu lực tại ngày được hỏi.

Web dùng `/api/setup-drafts` để tạo, sửa và mở lại bản nháp. Người dùng xem lại mục tiêu và lịch trước khi xác nhận. Khi xác nhận, API kiểm quyền, revision và ghi mục tiêu cùng lịch trong một giao dịch.

- `AI_PROVIDER=local` xử lý các mẫu tiếng Việt bằng quy tắc. Ví dụ “Tập hai buổi thứ Ba và thứ Năm lúc 19 giờ 30”.
- `AI_PROVIDER=ollama` dùng `OLLAMA_URL` và `OLLAMA_MODEL` theo mô hình đang được máy chủ chạy.
- `AI_PROVIDER=gemini` dùng `GEMINI_API_KEY` và `GEMINI_MODEL`.

`GET /api/assistant/config` cho biết bộ xử lý được chọn. Khi phân tích lỗi, người dùng vẫn có thể nhập thủ công.

## Lịch nhắc và hộp thư

`/api/reminders` tạo/sửa lịch cron năm trường theo giờ Việt Nam. Hỗ trợ bật/tắt, khoảng ngày hiệu lực, dời/bỏ một lần và khôi phục từ ngoại lệ. `/api/reminders/occurrences?from=YYYY-MM-DD&to=YYYY-MM-DD` trả lịch sau khi áp ngoại lệ.

`/api/notifications` trả hộp thư theo trang và lọc trạng thái. `PATCH /api/notifications/{id}/read` đánh dấu đã đọc. Scheduler dùng khóa duy nhất theo tài khoản, lịch và thời điểm cùng outbox MySQL theo thiết bị. Chạy job một lần bằng `pnpm --filter @nutrimate/backend schedule:account`. Khi dùng lịch chạy riêng, đặt `SCHEDULER_INTERVAL_SECONDS=0` trên tiến trình API. Cấu hình FCM và Expo nằm trong [hướng dẫn phát hành](PRODUCT_RELEASE.md).

## Kiểm thử

`pnpm --filter @nutrimate/backend test:account` dùng schema MySQL test riêng trên loopback. Script `node scripts/account-a-smoke.mjs` kiểm qua giao diện web tích hợp. Xem [tiến độ](PROGRESS.md) cho kết quả từng lần kiểm thử.
