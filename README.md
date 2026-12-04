# NutriMate

Monorepo nhóm cho dinh dưỡng, thực đơn, mua sắm, tài khoản và vận động. Web React, các API theo module và ứng dụng Android Kotlin dùng chung trong repository.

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
  app/         Ứng dụng Kotlin và WebView dùng chung
docs/          Đặc tả, hợp đồng API và hướng dẫn triển khai
```

Chạy lệnh pnpm từ thư mục gốc. Để build cả các giao diện riêng, chạy `npm ci --prefix frontend/account` một lần rồi chạy `pnpm build:apps`.

## Chạy sản phẩm thống nhất

Dùng `pnpm dev:product` để chạy một giao diện web, một tài khoản và bốn API sau khi cấu hình và chuẩn bị schema MySQL. Xem [hướng dẫn NutriMate thống nhất](docs/PRODUCT_RELEASE.md) cho cài đặt, chuyển dữ liệu cũ, Android và triển khai HTTPS.

## Chạy riêng web và dịch vụ chính

Cần Node.js 24, pnpm 12 và Docker. Tạo `backend/.env` từ mẫu, điền mật khẩu MySQL và khóa AI cần dùng. Sau đó:

```powershell
pnpm install
docker compose --env-file backend/.env up -d --wait
pnpm db:setup:local
pnpm db:migrate
pnpm db:seed:c2-demo
pnpm dev
```

Web chạy ở `http://localhost:5173`, API chính ở `http://127.0.0.1:3000`. Các API dinh dưỡng, vận động và tài khoản có env/port riêng; xem `docs/INTEGRATION_GUIDE.md` để khởi chạy và nối chúng.

## Android

Mở thư mục `android/` bằng Android Studio với Android SDK Platform 37 và Build Tools 36.0.0. Dự án dùng JDK 25 cho Gradle daemon và đích JVM 17 cho mã Kotlin. Từ thư mục gốc, chạy `./android/gradlew -p android :app:assembleFullDebug` trên Linux/macOS hoặc `android\gradlew.bat -p android :app:assembleFullDebug` trên Windows. WebView mặc định mở cổng 5173 trên host `10.0.2.2` của emulator. Để dùng URL khác, truyền `-PNUTRIMATE_PRODUCT_URL=<url>`.

## UI

Giao diện dùng kit fitness/wellness được gửi làm tham chiếu: dashboard sức khỏe, thẻ chỉ số, mục tiêu, nhật ký theo ngày và điều hướng thân thiện với màn hình nhỏ. Thành phần đã được chuyển thể theo nhận diện NutriMate.

## Tài liệu

- C1–C3 và hợp đồng module: `docs/DECISIONS.md`, `docs/INTEGRATION_HANDOFF.md`.
- Tích hợp chức năng và cách chạy từng dịch vụ: `docs/INTEGRATION_GUIDE.md`.
- Vận động/Health Connect: `backend/workout/README.md`.
