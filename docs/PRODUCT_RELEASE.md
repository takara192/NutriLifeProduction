# Chạy NutriMate thống nhất

Web và Android dùng chung các mục Hôm nay, Dinh dưỡng, Kế hoạch, Vận động và Tiến độ. Android mở giao diện chung ở địa chỉ đã cấu hình và chuyển sang màn Kotlin cho camera, timer và Health Connect. Các dịch vụ A, B, C và D đều chạy Node.js/Express, dùng chung schema MySQL qua cấu hình `DB_*` và giữ quyền sở hữu dữ liệu theo từng phân hệ.

## Khởi động local

1. Cài dependency với `pnpm install --frozen-lockfile`, sử dụng Node theo `.node-version` và phiên bản pnpm trong `package.json`.
2. Tạo `backend/.env` từ `.env.example` bằng cấu hình MySQL cục bộ. Đặt `CURSOR_SECRET` ngẫu nhiên, đủ dài và giữ ổn định giữa các lần khởi động. `pnpm dev:product` tự trỏ ba API tới A. Chạy MySQL bằng cấu hình `compose.yaml` hoặc một máy chủ MySQL tương thích.
3. Chạy `pnpm db:setup:local` và `pnpm db:migrate`. Áp các tệp SQL B trong `backend/nutrition/database` theo thứ tự 001–003 vào cùng schema MySQL của sản phẩm. Cài bằng `mysql --host=127.0.0.1 --user=root -p NutriMateDev` rồi dùng `source` cho từng tệp. Dòng món có sẵn từ SQL là dữ liệu seed của danh mục. Đăng ký tài khoản và tạo công thức cho tài khoản đó để lập tuần.
4. Cấu hình `backend/account/.env` theo mẫu nếu A cần thiết lập riêng, ví dụ Google, SMTP hoặc mô hình Ollama khác C. Đặt `JWT_SECRET` ổn định, tối thiểu 32 byte, và giữ `CURSOR_SECRET` ổn định trong `backend/.env` cho C/D.
5. Chạy `pnpm dev:product` hoặc `start.cmd`, sau đó mở `http://127.0.0.1:5173`. `Ctrl+C` dừng các tiến trình do launcher mở. Nếu trùng cổng, đặt `NUTRIMATE_WEB_PORT`, `NUTRIMATE_ACCOUNT_PORT`, `NUTRIMATE_PLAN_PORT`, `NUTRIMATE_NUTRITION_PORT` và `NUTRIMATE_WORKOUT_PORT` trước khi chạy.

Android emulator dùng `http://10.0.2.2:5173/` mặc định ở bản debug. Với cổng khác, ví dụ 5180, build bằng `gradlew.bat :app:assembleFullDebug -PNUTRIMATE_PRODUCT_URL=http://10.0.2.2:5180/` từ thư mục `android`. Nếu thiết bị không truy cập được qua địa chỉ emulator, dùng `adb -s <thiết-bị> reverse tcp:5180 tcp:5180` rồi build bằng `-PNUTRIMATE_PRODUCT_URL=http://127.0.0.1:5180/`. Đăng nhập cùng tài khoản trên web và Android. Chọn **Tập với camera** hoặc **Kết nối Health Connect** ở mục Vận động để mở màn Kotlin. Dùng flavor `full` cho Health Connect.

## Giao dịch và dữ liệu dùng chung

- A xác thực phiên và thu hồi theo thiết bị. B, C, D gọi `/api/auth/me` bằng thông tin phiên nhận được. ID A được chuẩn hóa UUID khi đi qua các miền này. Web dùng cookie phiên, header kiểm tra lệnh ghi và một origin. Retrofit Android gửi Bearer qua `/native-workout/api/v1`.
- B và C cùng MySQL cho công thức, thực đơn và nhật ký liên kết. Khi xác nhận bữa từ thực đơn, server khóa kế hoạch theo phiên bản, kiểm quyền, tính khẩu phần từ snapshot và ghi bữa, nguyên liệu và liên kết trong một giao dịch. Gửi lại với cùng khẩu phần trả cùng bữa. C đọc mục tiêu theo ngày qua API của A. Giao dịch ghi bữa bao gồm dữ liệu B/C, còn mục tiêu A được đọc qua hợp đồng hiện hành.
- Adapter thực phẩm dùng định danh UUID có ánh xạ ổn định từ ID số của B. Thực phẩm riêng được lọc theo chủ dữ liệu. B chưa cung cấp bộ nhãn thành phần được xác minh cho mọi món, do đó khi người dùng có ràng buộc dị ứng, thuật toán C giữ quy tắc loại nguyên liệu chưa đủ căn cứ.
- Tài khoản mới có dữ liệu riêng. Đối soát và ánh xạ hồ sơ cũ từ danh tính demo cần quyết định và dữ liệu chủ sở hữu đã xác nhận. Sao lưu MySQL và giữ bản sao tệp dữ liệu cũ trước khi chuyển môi trường.
- Trợ lý D truy vấn số buổi, thời lượng, buổi gần nhất hoặc lịch sử bài từ các buổi nội bộ của tuần đã chọn. Dữ liệu Health Connect chỉ xuất hiện trong báo cáo nguồn theo chính sách nguồn. Nghiệm thu provider/app nguồn thật và bộ video camera gán nhãn được ghi riêng trong hồ sơ D.

## Nhập dữ liệu từ bản cũ

Migration 006 tạo bảng tài khoản và migration 007 tạo bảng vận động. Có thể dùng các bảng B/C hiện có. Nếu cần giữ dữ liệu A/D trước khi chuyển sang MySQL, dừng lệnh ghi A/D, tạo bản sao nhất quán của các tệp SQLite cũ, rồi chạy trên schema đích đã được backup và áp migration.

```text
pnpm db:import-legacy --apply --account "/path/to/account-backup.sqlite3" --workout "/path/to/workout-backup.sqlite"
```

Có thể cung cấp một trong hai tham số nguồn. Công cụ đọc bản sao ở chế độ chỉ đọc và nhập một giao dịch MySQL. Bảng nghiệp vụ A/D tương ứng phải trống. Nếu gặp xung đột hoặc dữ liệu không khớp schema, giao dịch rollback. Giữ nguyên `JWT_SECRET` nếu muốn duy trì phiên JWT còn hạn và `CURSOR_SECRET` nếu cần giữ phạm vi dữ liệu vận động cục bộ trên thiết bị. Khóa camera đang mở được cấp lại khi bắt đầu phiên mới. Luồng nhập giữ ID và chủ sở hữu cũ nên không tự ghép tài khoản demo với tài khoản thật.

Sau khi nhập, kiểm lại số bản ghi, đăng nhập, lịch sử mục tiêu, báo cáo tuần và luồng ghi bữa trên môi trường kiểm chứng trước khi chuyển ứng dụng sang DB đích.

## Kiểm tra luồng tích hợp

`node scripts/product-smoke.mjs` chạy ở cổng 5173 mặc định. Có thể đặt `NUTRIMATE_SMOKE_URL` về địa chỉ loopback khác. Script tạo hai tài khoản kiểm thử trong môi trường dev, kiểm tra phiên cookie/Bearer và quyền, tạo thực đơn, xác nhận cùng bản nháp đồng thời, ghi vận động và kiểm tra báo cáo/dẫn chứng. Chạy bằng database dev hoặc test dùng riêng.

## Đưa lên môi trường HTTPS

1. Build bằng `pnpm build`. Phần web ở `frontend/web/dist`. Áp migration 001–007 và các SQL B trước khi khởi động dịch vụ. Trên cả bốn API đặt `NODE_ENV=production`, `DB_SSL=true` và `DB_SSL_CA_FILE` nếu MySQL dùng CA riêng. Chứng chỉ MySQL cần khớp `DB_HOST`.
2. Đặt `ACCOUNT_API_URL` của B, C và D về A trong mạng nội bộ. Cấu hình A với `COOKIE_SECURE=1` và `JWT_SECRET` ổn định. Cấu hình C/D với `CURSOR_SECRET` ổn định. Khởi động từ workspace bằng các lệnh backend `start:account`, `start:nutrition`, `start` và `start:workout`. Giới hạn truy cập trực tiếp các cổng dịch vụ và MySQL ở mạng triển khai.
3. Cấu hình Caddy bằng `deploy/Caddyfile`. Đặt `NUTRIMATE_HOST` thành tên miền, `NUTRIMATE_WEB_ROOT` thành đường dẫn tuyệt đối đến bản web và khai báo các upstream của A, B, C, D. Mở cổng 80/443 tới Caddy và trỏ DNS về máy chủ để cấp chứng chỉ cho tên miền. Chạy `caddy validate --config deploy/Caddyfile` với cùng cấu hình môi trường.
4. Chạy `node scripts/product-smoke.mjs` với `NUTRIMATE_SMOKE_URL` trỏ tới HTTPS qua loopback trên staging dùng cơ sở dữ liệu kiểm thử. Script tạo bản ghi kiểm thử. Cookie phiên phải có `Secure`, `HttpOnly` và `SameSite=Lax`. Nếu staging dùng CA riêng, cung cấp CA cho tiến trình Node bằng `NODE_EXTRA_CA_CERTS`. Mở tên miền công khai từ một mạng khác để xác minh DNS và chứng chỉ công khai.
5. Trong `android`, chạy `gradlew.bat :app:bundleFullRelease -PNUTRIMATE_PRODUCT_URL=https://<tên-miền>/` để tạo AAB Full. Ký bằng upload key của nhóm trước khi đưa lên kênh kiểm thử Play. Dùng `assembleFullRelease` nếu cần APK cho cài đặt trực tiếp và ký bằng `apksigner`. Giữ khóa ký ngoài kho mã.

Cấu hình Gemini cho phân tích ảnh B, Ollama cho gợi ý thực đơn C và dịch vụ thư của A theo tài liệu phân hệ. Kiểm tra từng tích hợp trên staging trước khi mở cho người dùng.

## Push Android bằng Firebase Cloud Messaging

1. Trong Firebase của nhóm, đăng ký Android app `com.winnix.base`, bật Cloud Messaging API v1 và lấy `google-services.json`. Đặt tệp ngoài repo và truyền `-PNUTRIMATE_FIREBASE_CONFIG=<đường-dẫn-tuyệt-đối>` khi build cùng `NUTRIMATE_PRODUCT_URL`. Khi chưa cấu hình Firebase, bản Android vẫn dùng hộp thư trong ứng dụng.
2. Đặt `PUSH_PROVIDER=fcm` hoặc `PUSH_PROVIDER=both` nếu còn dùng ứng dụng Expo. Đặt `FCM_PROJECT_ID` trùng dự án Android. Cấu hình Application Default Credentials có quyền gửi FCM trong dự án. Dùng danh tính workload hoặc đặt tệp credentials ở máy chủ và trỏ qua `GOOGLE_APPLICATION_CREDENTIALS`. Giữ credentials phía máy chủ. API A chạy lịch nhắc mỗi 60 giây theo mặc định. Nếu chạy job riêng, đặt `SCHEDULER_INTERVAL_SECONDS=0` cho API và gọi `pnpm --filter @nutrimate/backend schedule:account` mỗi phút từ thư mục gốc.
3. Trên Android, vào **Thông báo → Thông báo trên Android** và bật. Android 13 trở lên yêu cầu cấp quyền hệ điều hành. Trên staging, tạo nhắc lịch và kiểm tra hệ điều hành hiển thị thông báo khi ứng dụng ở nền, bấm mở hộp thư, rồi kiểm tra sau khi tắt hoặc đăng xuất. Hộp thư giữ nhắc lịch khi thiết bị không xác minh được phiên đúng lúc nhận push.

## Phạm vi kiểm chứng phát hành

- Camera trên Pixel 3 Android 12 dùng phần cứng thật để kiểm khung hình và dừng phiên. Benchmark Lite/Full dùng cùng một ảnh chuẩn. Đối chiếu số lần squat/chống đẩy theo người tập được bỏ qua theo yêu cầu.
- Health Connect trên Pixel 3 được kiểm ở trạng thái thiếu provider. Cần thiết bị có provider và app nguồn để nghiệm thu cấp/thu hồi quyền, nhập buổi và đồng bộ cập nhật/xóa thật.
- Firebase HTTP v1, đăng ký thiết bị và kiểm quyền thông báo được kiểm bằng máy chủ thử. Bundle Core release với cấu hình giả lập giữ đủ bốn tài nguyên Firebase sau khi thu gọn. Cần dự án Firebase của nhóm để kiểm tra thông báo tới điện thoại qua dịch vụ thật.
- Caddy đã chạy HTTPS loopback với CA riêng, TLS 1.3, bốn API và MySQL có TLS. AAB kiểm thử dùng URL loopback. Phát hành công khai cần tên miền trỏ tới máy chủ, chứng chỉ công khai và khóa ký Android của nhóm.
