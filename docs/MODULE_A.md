# NutriMate Module A

Đã bổ sung **đăng nhập Google** và liên kết với tài khoản mật khẩu hiện có. Làm theo [hướng dẫn tạo Google OAuth Client](GOOGLE_LOGIN.md), điền Client ID/Client Secret trong `back_end/.env`, rồi khởi động lại. Chưa có thông tin OAuth thì nút Google chưa khả dụng.

Bản 1.1 hoàn thiện các luồng A1–A3. Xem [bàn giao và nghiệm thu phần A](ACCEPTANCE_A.md) để chạy trên Windows, cấu hình dịch vụ và trình diễn. Nếu PowerShell chặn `npm`, dùng `npm.cmd`. Trên máy có Python Launcher, dùng `py -3.11` thay cho `python`.

## Thay Gemini khi hết hạn mức

**Cấu hình hiện tại là Generative AI qua Ollama, model `qwen3:0.6b`.** Mô hình đã được tải và luồng tạo nháp/hỏi bổ sung/xác nhận/đổi lịch đã chạy với mô hình thật. Tải lại web và đăng nhập lại sau khi server được khởi động lại. Dùng `start.cmd` để mở ứng dụng và tự khởi động Ollama khi cần.

Trong `back_end/.env`, đặt `AI_PROVIDER=local`, rồi khởi động lại server. Chế độ này phân tích tiếng Việt bằng quy tắc ngay trên máy, không gọi API và không tải mô hình. Giao diện ghi rõ **Quy tắc tiếng Việt ngoại tuyến**. Đây không phải LLM; hỗ trợ các mẫu câu về số buổi, ngày, giờ và dời/hủy lịch. Câu không rõ sẽ được hỏi lại hoặc cho sửa thủ công.

Ví dụ: `Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ`; trả lời thêm `19 giờ 30 cả hai ngày, bắt đầu tuần sau`. Đổi lịch: `Dời buổi thứ Năm tuần sau sang thứ Sáu lúc 19:30`. Kết quả luôn là bản nháp để xem lại trước khi xác nhận.

Muốn dùng mô hình AI chạy trên máy, cài Ollama riêng và tải mô hình phù hợp máy của bạn, sau đó cấu hình:

```dotenv
AI_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=ten-mo-hinh-da-cai
```

`OLLAMA_MODEL` phải là tên chính xác trong `ollama list`. Adapter gửi JSON Schema qua `/api/chat` và kiểm tra lại kết quả; nếu Ollama không chạy hoặc trả dữ liệu sai thì mở nhập thủ công. Tích hợp dựa trên [tài liệu structured outputs của Ollama](https://docs.ollama.com/capabilities/structured-outputs).

Máy hiện tại dùng Ollama CLI tại `D:\Apps\Ollama\ollama.exe`, mô hình lưu tại `D:\Ollama\models`. Gói CPU lấy từ bản phát hành chính thức; không cài thư viện CUDA/Vulkan vì máy dùng CPU. Chạy `start.cmd` sẽ kiểm tra và khởi động Ollama nền nếu `.env` chọn provider này. Mô hình nhỏ dùng cho máy RAM 8 GB là `qwen3:0.6b`; đây là mô hình Generative AI thực sự, kết quả có thể sai nên luôn cần xem bản nháp. API chờ tối đa 120 giây; mô hình tự nhả khỏi RAM sau hai phút không dùng. Lượt kiểm tra thực tế cuối có thời gian sinh khoảng 3–4 giây mỗi yêu cầu; thời gian này thay đổi theo RAM còn trống và độ dài câu.

Kiểm tra bằng mô hình thật, có gọi Ollama nhưng chỉ ghi vào cơ sở dữ liệu tạm:

```powershell
py -3.11 back_end/tests/ollama_smoke.py
```

Script kiểm tra hỏi giờ nhắc, bổ sung câu trả lời, xác nhận mục tiêu/lịch và đề xuất dời một buổi. Báo cáo kết quả cùng thời gian nằm tại `back_end/data/ollama-verification.json`. Log khởi động Ollama nằm tại `back_end/data/ollama-server.log`. Nếu chỉ chạy unit test thông thường thì phản hồi Ollama vẫn được giả lập, không dùng mô hình thật.

Đổi về `AI_PROVIDER=gemini` để dùng lại khóa/model Gemini hiện có. Ứng dụng không tự chuyển yêu cầu sang nhà cung cấp khác. `GET /api/assistant/config` trả tên bộ xử lý đang dùng sau khi đăng nhập, không trả khóa hay cấu hình bí mật.

Web dùng bản nháp `/api/setup-drafts`: lưu quá trình làm rõ, mở lại nháp còn hạn, sửa theo revision và xác nhận có thể gửi lại an toàn. Lịch tập áp dụng từ ngày hiệu lực, giữ lịch cũ trước ngày đó. Trong **Lịch nhắc**, xem lịch 7 ngày và dời/bỏ/khôi phục một lần nhắc bằng tay hoặc yêu cầu AI.

Migration 010 thêm nháp cấu hình, khoảng ngày của lịch và outbox push từng thiết bị. Worker dùng lease để khôi phục sau gián đoạn; push có thể giao lại khi không biết chắc kết quả mạng, app đối chiếu bằng `notification_id`.

## API

Chạy lệnh sau từ thư mục repository; các đường dẫn dữ liệu bên dưới được mô tả tính từ repository.

```sh
cd back_end
python -m pip install -r requirements.txt
python -m uvicorn nutrimate.main:app --host 0.0.0.0 --port 8000
```

API docs are available at `http://localhost:8000/docs`. The API defaults to SQLite at `back_end/data/nutrimate.sqlite3`. Set `JWT_SECRET` to a persistent random secret of at least 32 bytes when deploying.

`GET /api/profile` returns the signed-in user's profile or empty defaults. `PUT /api/profile` creates or replaces the profile. Omitted values reset to `null` or an empty list. The profile contains `name`, `birth_date`, `height_cm`, `weight_kg`, `activity_level`, `dietary_preferences` and `allergies`.

## Web

```sh
cd front_end
npm ci
npm run build:web
```

Start or restart FastAPI after exporting the Web app, then open `http://localhost:8000/`. The frontend and API share one origin, so Web authentication uses the API's HttpOnly cookies.

For Web hot reload, set `EXPO_PUBLIC_API_URL=http://localhost:8000` in `front_end/.env.local` and `WEB_ORIGINS=http://localhost:8081` in the `back_end/.env`, then run `npm run web` from `front_end`.

## Android and iOS

From `front_end`, run `npm start` and open the project in a compatible Expo client. The Android emulator uses `http://10.0.2.2:8000` and the iOS simulator uses `http://localhost:8000`. For a physical device, set `EXPO_PUBLIC_API_URL` in `front_end/.env.local` to the API's LAN address and keep both devices on the same network. Use HTTPS for deployed APIs.

## Profile and goals

After sign-in, new users complete profile setup before choosing an assisted or manual goal. The draft proposes a workout schedule. Users can edit the schedule and enter nutrition targets before confirming. Set `AI_PROVIDER=gemini` and `GEMINI_API_KEY` in the `back_end/.env` to enable Gemini; `AI_PROVIDER=local` uses deterministic Vietnamese rules without a model or API. Manual goal entry works with any provider.

## Password reset

Configure `PUBLIC_URL` and the SMTP variables in the `back_end/.env` to send reset links and codes by email via SMTP STARTTLS. `PUBLIC_URL` points at the Web frontend root. Users can enter the code on either platform.

To test locally without SMTP, set `DEBUG_RESET_TOKENS=1` in the `back_end/.env`, submit a reset request for a test account, then enter the code from the API console. Keep this setting disabled in deployed environments.

## Reminders and notifications

Use **Lịch nhắc** to create or edit a recurring reminder by type, weekday, time and active state. Times are in Vietnam time (UTC+7). **Hộp thư** is available on Web and native. Opening an item marks it read and refreshes the unread count.

To open a specific item, use `/?notification=<id>` on Web or `nutrimate://notifications/<id>` on native. Native push taps accept the notification row ID in `data.notification_id`, or a link in `data.url`. An incoming link is kept through sign-in.

To receive remote push on Android or iOS, configure Expo push credentials in a native build and set `EXPO_PUBLIC_EAS_PROJECT_ID` in `front_end/.env.local` to the EAS project UUID before bundling. In **Lịch nhắc**, enable **Nhận push trên thiết bị này** and allow OS notifications. The scheduler creates the inbox item and sends its ID to registered devices for active sessions. Apply migration 009 for the device registration table when using SQL Server. Set `PUSH_PROVIDER=none` for inbox-only delivery, or `EXPO_ACCESS_TOKEN` if the Expo project requires push authentication.

- `GET /api/reminders` lists the current user's rules. `POST /api/reminders` creates a rule and `PUT /api/reminders/{id}` replaces it. The payload accepts `type` (`meal_log`, `workout`, or `meal_plan`), a five-field `cron_pattern`, `is_active` (default `true`), and `device_tokens` (default `[]`).
- `DELETE /api/reminders/{id}` removes the rule from the active API while retaining existing notifications.
- `GET /api/notifications?page=1&page_size=20&status=unread` lists notifications newest scheduled time first. Use `all`, `read`, or `unread` for `status`. The response contains `items`, `page`, `page_size`, and the filtered `total`. `PATCH /api/notifications/{id}/read` sets `read_at` once and returns the notification.

Apply the SQL Server migrations in numeric order. Migration 007 adds soft deletion and an index for notification pagination.

## Tests

Run these from the project root. They work in cmd and PowerShell; paste one line at a time.

Install once:

```
python -m pip install -r back_end/requirements.txt -r back_end/requirements-dev.txt
```

Backend tests (about 3 minutes, because password hashing is slow on purpose), then a single file:

```
python -m pytest back_end/tests
python -m pytest back_end/tests/test_dispatch.py -q
```

Push and deep-link parsing in the frontend (a Node warning about `package.json` is harmless):

```
node --test front_end/notification-links.test.mjs
```

Tests never call Gemini or Expo; both are replaced by fakes. To measure how well the real Gemini extracts plans, put `GEMINI_API_KEY` in `back_end/.env` (see `back_end/.env.example`) and run:

```
python back_end/tests/ai_eval.py
```

After changing anything in `front_end/`, rebuild the web app with `cd front_end`, then `npm run build:web`, otherwise the server keeps serving the old bundle in `front_end/dist`.
