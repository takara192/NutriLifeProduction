# Xác thực Gmail khi đăng ký

Người dùng đã chốt: tài khoản mới chỉ dùng `@gmail.com`; đăng ký mật khẩu phải nhập mã Gmail trước khi đăng nhập. Nếu Google đã xác nhận email qua luồng OAuth thì không yêu cầu thêm mã NutriMate.

## Cấu hình gửi mã

Điền các giá trị thật trong `backend/account/.env` (Git ignore):

```dotenv
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=sender@gmail.com
SMTP_FROM=sender@gmail.com
SMTP_PASSWORD=google_app_password
JWT_SECRET=persistent_random_secret_at_least_32_bytes
```

Dùng cùng một Gmail gửi mã ở SMTP_USER và SMTP_FROM. SMTP_PASSWORD là Mật khẩu ứng dụng của Gmail gửi mã; không dùng mật khẩu tài khoản, OAuth Client Secret hay API key. Không gửi mật khẩu qua chat. Giữ JWT_SECRET ổn định giữa các lần chạy và giữa các worker. Máy local đã được chuẩn bị một khóa ngẫu nhiên trong file ignore; không thay bằng ví dụ ở trên.

Kiểm tra kết nối/xác thực SMTP bằng `pnpm email:check`. Lệnh không gửi thư và không in thông tin bí mật. Sau khi sửa file cấu hình, khởi động lại sản phẩm để nạp giá trị mới. SMTP cổng 587 dùng STARTTLS; cổng 465 dùng TLS ngay từ kết nối. Không tắt kiểm tra chứng chỉ.

Nguồn chính thức: [Google App Passwords](https://support.google.com/accounts/answer/185833), [máy chủ SMTP Gmail](https://support.google.com/mail/answer/7104828).

## Luồng sử dụng

1. Chọn Tạo tài khoản, nhập Gmail và mật khẩu. Backend tạo tài khoản chờ, gửi mã 6 số. Chưa nhập đúng mã thì không tạo phiên web/mobile hay sử dụng API A–D.
2. Nhập mã trên web, Android hoặc Expo. Mã hiệu lực 10 phút, dùng một lần. Tối đa 5 lần nhập sai; tối thiểu 60 giây giữa các lần gửi và tối đa 5 lượt gửi trong một giờ theo tài khoản, cộng giới hạn IP của các endpoint.
3. Sau xác thực, đăng nhập bằng mật khẩu đã đăng ký. Xác thực không tự tạo phiên đăng nhập. Gửi lại mã làm thay thế mã đang chờ.
4. Nếu mất màn nhập mã/đăng ký từ admin, tại màn đăng nhập nhập Gmail/mật khẩu rồi chọn Nhận mã xác thực Gmail.
5. SMTP chưa cấu hình hoặc gửi lỗi trả 503, không thông báo gửi thành công và không kích hoạt tài khoản. Có thể gửi lại khi dịch vụ sẵn sàng. Kiểm tra cả hộp thư rác khi nhận email thật.

OTP được sinh bằng bộ sinh số mật mã, lưu HMAC với khóa server và challenge ngẫu nhiên; không trả mã qua API hay ghi mã vào log/database. Mật khẩu chờ xác thực vẫn được băm Argon2. Mã sai tăng bộ đếm trong giao dịch đã commit; xác thực đồng thời chỉ thành công một lần. API không nhận cờ đã xác thực do client gửi.

Google vẫn kiểm chữ ký ID token, audience, nonce, trạng thái email_verified trước khi dùng định danh. Chỉ cho tạo tài khoản Google mới có địa chỉ @gmail.com. Nếu Gmail có một đăng ký mật khẩu chưa xác thực, lần đăng nhập Google hợp lệ thu hồi mật khẩu đăng ký chờ và phiên/mã cũ để tránh chiếm tài khoản bằng đăng ký trước. Tài khoản Google hiện có và quy tắc liên kết tài khoản đã xác thực được giữ theo hợp đồng A.

Admin tạo tài khoản cũng gửi mã và để trạng thái Chờ xác thực Gmail. Đổi email đăng nhập yêu cầu Gmail mới xác thực, thu hồi phiên và làm hết hạn reset trước đó; không đổi trực tiếp email đang liên kết Google. Cờ hoạt động của admin độc lập: xác thực email không tự mở khóa tài khoản bị khóa. Scheduler bỏ qua tài khoản chưa xác thực.

## Migration và tài khoản cũ

`pnpm db:migrate` áp dụng migration 010: thêm `email_verification_required`, `email_verified_at` và bảng `emailverifications`. Không phá dữ liệu hoặc khóa hàng loạt tài khoản đã tồn tại trước nâng cấp. Tài khoản cũ không bị đánh dấu là đã xác minh thực tế; `email_verified_at` vẫn null cho tới khi có bằng chứng xác thực. Quy tắc bắt buộc áp dụng cho đăng ký mới/đổi email. Tài khoản cũ vẫn có thể đăng nhập như trước.

## API

| Method | Đường dẫn | Nội dung |
| --- | --- | --- |
| POST | `/api/auth/register` | email @gmail.com, password, client/device; trả 202 và challenge_id |
| POST | `/api/auth/email/verify` | email, challenge_id, code; trả 204 khi hợp lệ |
| POST | `/api/auth/email/resend` | email, challenge_id; gửi mã mới cho lượt chờ |
| POST | `/api/auth/email/request` | email, password; tiếp tục xác thực tài khoản chờ trên thiết bị khác |
| GET | `/api/auth/email/config` | Chính sách Gmail và tình trạng có cấu hình gửi mail; không có secret |

`email_delivery_available` chỉ phản ánh cấu hình có đủ trường, không khẳng định thư đã tới Inbox. Đăng ký/gửi lại chỉ trả thành công sau bước gửi SMTP. Phản hồi cho địa chỉ không đủ điều kiện dùng thông báo chung để hạn chế dò tài khoản.

## Kiểm thử

Bộ account có mailbox giả lập được tiêm trực tiếp trong factory test, không có công tắc HTTP/environment bỏ qua OTP ở sản phẩm. `backend/test/email-ui-server.mjs` chỉ chạy trên schema `NutriMateTest_emailui...` loopback, ghi hộp thư tổng hợp vào data bị Git ignore để kiểm thử trình duyệt, không gửi thư thật.

Các smoke A–D tạo fixture đã xác thực trực tiếp trong schema test bằng `scripts/smoke-accounts.mjs`, bắt buộc NODE_ENV=test, database `NutriMateTest...` trên loopback và cùng DB với server thử. Không đưa email giả qua SMTP, không chạy smoke này vào database người dùng. Luồng đăng ký/OTP thật về nghiệp vụ được kiểm riêng qua các ca account với sender giả lập; gửi tới Gmail thật cần cấu hình SMTP thật và kiểm tra Inbox.
