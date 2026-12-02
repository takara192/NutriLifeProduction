# NutriMate

Monorepo nhóm cho dinh dưỡng, thực đơn, mua sắm, tài khoản và vận động. Web React, các API theo module và ứng dụng Android Kotlin dùng chung trong repository.

## Thành phần

- `front_end/`: web React/Vite cho công thức, thực đơn và mua sắm, kèm các app nutrition (`nutrition/`) và workout (`workout/`); Expo app tài khoản nằm trong `account/`.
- `back_end/`: API TypeScript/MySQL cho công thức, thực đơn và mua sắm; Express/MySQL cho dinh dưỡng; Express/SQLite cho vận động; FastAPI/SQLite cho tài khoản.
- `Android/`: ứng dụng Kotlin cho thực đơn tuần, mua sắm và nhật ký vận động/camera.
- `front_end/account/`: Expo app cho đăng nhập, hồ sơ, mục tiêu và lịch nhắc.
- `docs/`: đặc tả, hợp đồng API, bàn giao và bằng chứng hiện có từ các nhánh.

## Chạy sản phẩm thống nhất

Dùng `pnpm dev:product` để chạy một giao diện web, một tài khoản và bốn API sau khi cấu hình MySQL/Python. Xem [hướng dẫn NutriMate thống nhất](docs/PRODUCT_RELEASE.md) cho cài đặt, Android, kiểm tra luồng và triển khai HTTPS.

## Chạy riêng web và dịch vụ chính

Cần Node.js 24, pnpm 12 và Docker. Tạo `back_end/.env` từ mẫu, điền mật khẩu MySQL và khóa AI cần dùng. Sau đó:

```powershell
pnpm install
docker compose --env-file back_end/.env up -d --wait
pnpm db:setup:local
pnpm db:migrate
pnpm db:seed:c2-demo
pnpm dev
```

Web chạy ở `http://localhost:5173`, API chính ở `http://127.0.0.1:3000`. Các API dinh dưỡng, vận động và tài khoản có env/port riêng; xem `docs/INTEGRATION_GUIDE.md` để khởi chạy và nối chúng.

## Android

Mở thư mục `Android/` bằng Android Studio, cài Android SDK 37 và JDK 17 rồi chạy `:app:assembleDebug`. Màn chính nối tới thực đơn tuần, danh sách mua sắm và nhật ký vận động. Đặt API URL qua Gradle property `NUTRIMATE_API_BASE_URL`; emulator dùng địa chỉ host `10.0.2.2`.

## UI

Giao diện dùng kit fitness/wellness được gửi làm tham chiếu: dashboard sức khỏe, thẻ chỉ số, mục tiêu, nhật ký theo ngày và điều hướng thân thiện với màn hình nhỏ. Thành phần đã được chuyển thể theo nhận diện NutriMate.

## Tài liệu

- C1–C3 và hợp đồng module: `docs/DECISIONS.md`, `docs/INTEGRATION_HANDOFF.md`.
- Tích hợp chức năng và cách chạy từng dịch vụ: `docs/INTEGRATION_GUIDE.md`.
- Vận động/Health Connect: `back_end/workout/README.md`.
