# Chạy NutriMate thống nhất

Web React và Android native cùng có các mục Hôm nay, Dinh dưỡng, Kế hoạch, Vận động và Tiến độ. Android dùng Kotlin, XML/ViewBinding và MVVM với luồng đăng nhập trực tiếp của A. Bốn mô-đun A–D chạy trong một tiến trình Express, dùng chung schema MySQL qua cấu hình `DB_*` và giữ quyền sở hữu nghiệp vụ theo phân hệ.

## Khởi động local

1. Cài dependency với `pnpm install --frozen-lockfile`, sử dụng Node theo `.node-version` và phiên bản pnpm trong `package.json`.
2. Tạo `backend/.env` từ `.env.example` với máy chủ MySQL và schema đang dùng. Có thể truyền đường dẫn tệp riêng qua `NUTRIMATE_ENV_FILE`.
3. Giữ nguyên schema hiện có. Schema cần các bảng của A–D và các bảng giáo án nếu dùng tính năng này. Khi chuẩn bị schema trống, dùng các migration có sẵn cùng ba tệp SQL trong `backend/nutrition/database`.
4. Cấu hình `backend/account/.env` theo mẫu nếu A cần thiết lập riêng, ví dụ Google, SMTP hoặc mô hình Ollama khác C. Đặt `JWT_SECRET` ổn định, tối thiểu 32 byte, và giữ `CURSOR_SECRET` ổn định trong `backend/.env` cho C/D.
5. Chạy `pnpm dev:product` hoặc `start.cmd`, sau đó mở `http://127.0.0.1:5173`. Nếu trùng cổng, đặt `NUTRIMATE_WEB_PORT` và `NUTRIMATE_API_PORT`. `GET /healthz` ở cổng API kiểm tra tiến trình, còn `GET /api/v1/ready` kiểm tra kết nối MySQL.

Android emulator gọi API qua `http://10.0.2.2:5173/` mặc định ở bản debug. Với cổng khác, ví dụ 5180, build bằng `gradlew.bat :app:assembleFullDebug -PNUTRIMATE_PRODUCT_URL=http://10.0.2.2:5180/` từ thư mục `android`. Trên thiết bị thật, có thể dùng `adb -s <thiết-bị> reverse tcp:5180 tcp:5180` rồi build bằng `-PNUTRIMATE_PRODUCT_URL=http://127.0.0.1:5180/`. Đăng nhập cùng tài khoản trên web và Android. Dùng flavor `full` cho Health Connect.

Ở mục **Vận động**, đặt mục tiêu, thời lượng buổi và ngày có thể tập. Chọn **Bắt đầu buổi tập** để đi theo giáo án và mở camera hoặc đồng hồ cho bước hiện tại trên Android. Web xem lịch, nhật ký, tổng kết và cho phép dùng đồng hồ đi bộ hoặc ghi bước bằng tay. Phần kcal lấy thời gian có dữ liệu từ camera hoặc đồng hồ theo bài, cân nặng hồ sơ và [Adult Compendium 2024](https://pacompendium.com/adult-compendium/).

## Giao dịch và dữ liệu dùng chung

- A xác thực và thu hồi phiên theo thiết bị. Trong backend sản phẩm, B/C/D dùng hàm xác thực do A cung cấp và ID liên mô-đun được chuẩn hóa UUID. Web dùng cookie phiên và xác nhận lệnh ghi qua header. Android dùng Bearer, bao gồm API camera và Health Connect qua `/native-workout/api/v1`.
- B và C cùng MySQL cho công thức, thực đơn và nhật ký liên kết. Khi xác nhận bữa từ thực đơn, server khóa kế hoạch theo phiên bản, kiểm quyền, tính khẩu phần từ snapshot và ghi bữa, nguyên liệu và liên kết trong một giao dịch. Gửi lại với cùng khẩu phần trả cùng bữa. C đọc mục tiêu theo ngày từ A qua hợp đồng nội bộ.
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

1. Build bằng `pnpm build`. Phần web ở `frontend/web/dist`. Backend cần source trong workspace và cấu hình trỏ tới schema MySQL của sản phẩm. Đặt `NODE_ENV=production`, `DB_SSL=true` và `DB_SSL_CA_FILE` nếu MySQL dùng CA riêng. Chứng chỉ MySQL cần khớp `DB_HOST`.
2. Đặt `COOKIE_SECURE=1`, `JWT_SECRET` và `CURSOR_SECRET` ổn định. Khởi động backend bằng `pnpm --filter @nutrimate/backend start`. Giới hạn truy cập trực tiếp cổng API và MySQL trong mạng triển khai.
3. Cấu hình `deploy/Caddyfile` với `NUTRIMATE_HOST`, đường dẫn tuyệt đối `NUTRIMATE_WEB_ROOT` và một upstream `API_ADDR`. Mở cổng 80/443 tới Caddy và trỏ DNS về máy chủ để cấp chứng chỉ cho tên miền. Chạy `caddy validate --config deploy/Caddyfile` với cùng cấu hình môi trường.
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

### Google local sau khi hợp nhất backend

Nếu Google Cloud vẫn đăng ký `http://localhost:8000/api/auth/google/callback`, giữ `GOOGLE_REDIRECT_URI` đó và đặt `GOOGLE_WEB_RETURN_URL=http://localhost:5173/account`. Khi chạy `pnpm dev:product`, tiến trình Express tự mở listener chỉ trên loopback tại cổng callback cũ, phục vụ duy nhất hai tuyến GET Google `callback` và `authorize` bằng account app dùng chung. Không cần chạy lại backend Python. Các API A–D tiếp tục ở cổng 3000; web ở 5173. Listener phụ không bật trong production hoặc khi callback đã cùng cổng API/web. Production dùng callback HTTPS qua reverse proxy và URI đã đăng ký tương ứng trong Google Cloud.

Nếu vừa gặp lỗi kết nối trong callback, mở lại trang đăng nhập và bắt đầu một lượt Google mới, thay vì sử dụng lại URL chứa mã xác minh cũ.
