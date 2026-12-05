# NutriMate

Monorepo NutriMate gồm web React, app Android Kotlin native và một backend Express phục vụ bốn mô-đun A–D trên cùng schema MySQL.

## Thành phần

```text
frontend/
  web/         Web tích hợp A–D và màn hình kế hoạch của C
  account/     Ứng dụng Expo của A
  nutrition/   Web dinh dưỡng của B
  workout/     Web vận động của D
backend/
  account/     API tài khoản A
  nutrition/   API dinh dưỡng B
  planning/    API công thức, thực đơn và mua sắm C
  workout/     API vận động và tiến độ D
  db/          Migration MySQL và tiện ích cơ sở dữ liệu dùng chung
android/
  app/         Ứng dụng Kotlin, XML/ViewBinding và MVVM
docs/          Đặc tả, hợp đồng API và hướng dẫn triển khai
```

Chạy lệnh pnpm từ thư mục gốc. Để build cả các giao diện riêng, chạy `npm ci --prefix frontend/account` một lần rồi chạy `pnpm build:apps`.

## Chạy sản phẩm thống nhất

Dùng `pnpm dev:product` để chạy web và một tiến trình API A–D sau khi cấu hình MySQL. Xem [hướng dẫn NutriMate thống nhất](docs/PRODUCT_RELEASE.md) cho cài đặt, Android và triển khai HTTPS.

## Chạy local

Cần Node.js 24, pnpm 12 và một MySQL đã có schema NutriMate. Tạo `backend/.env` từ mẫu, điền cấu hình MySQL, `CURSOR_SECRET` và khóa AI nếu dùng. Sau đó:

```powershell
pnpm install
pnpm dev:product
```

Web chạy ở `http://localhost:5173`, API mặc định ở `http://127.0.0.1:3000`. Các lệnh chạy riêng vẫn đáp ứng mục đích phát triển theo phân hệ. `backend/product.js` là điểm ghép module của sản phẩm.

## Android

Mở thư mục `android/` bằng Android Studio với Android SDK Platform 37 và Build Tools 36.0.0. Dự án dùng JDK 25 cho Gradle daemon và đích JVM 17 cho mã Kotlin. Từ thư mục gốc, chạy `./android/gradlew -p android :app:assembleFullDebug` trên Linux/macOS hoặc `android\gradlew.bat -p android :app:assembleFullDebug` trên Windows. Bản debug gọi API qua `http://10.0.2.2:5173/` trên emulator. Để dùng URL khác, truyền `-PNUTRIMATE_PRODUCT_URL=<url>`.

## UI

Giao diện dùng kit fitness/wellness được gửi làm tham chiếu: dashboard sức khỏe, thẻ chỉ số, mục tiêu, nhật ký theo ngày và điều hướng thân thiện với màn hình nhỏ. Thành phần đã được chuyển thể theo nhận diện NutriMate.

## Tài liệu

- C1–C3 và hợp đồng module: `docs/DECISIONS.md`, `docs/INTEGRATION_HANDOFF.md`.
- Tích hợp chức năng và cách chạy từng dịch vụ: `docs/INTEGRATION_GUIDE.md`.
- Vận động/Health Connect: `backend/workout/README.md`.

## Quản trị hệ thống

Web có khu vực `/admin`: tổng quan, tài khoản/phiên/quyền, danh mục thực phẩm và khẩu phần, kiểm duyệt công thức, danh mục bài tập và nhật ký quản trị. Xem [hướng dẫn quản trị](docs/ADMIN.md) để nâng cấp database, cấp quyền bằng `pnpm admin:grant user@example.com` và chạy kiểm thử.

## Xác thực Gmail

Tài khoản đăng ký mới phải dùng `@gmail.com` và nhập mã email trước khi đăng nhập; Google OAuth đã xác thực email không cần mã bổ sung. Xem [cấu hình và quy trình xác thực Gmail](docs/EMAIL_VERIFICATION.md). Kiểm tra SMTP bằng `pnpm email:check`.
