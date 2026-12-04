# Tích hợp các phân hệ NutriMate

Cả bốn API dùng Node.js/Express và cùng schema MySQL cấu hình qua `backend/.env`. Giao diện sản phẩm chung ở cổng 5173. Bảng dưới đây ghi các cổng mặc định của dịch vụ.

| Phân hệ | API | Dữ liệu |
| --- | --- | --- |
| A. Tài khoản, mục tiêu, lịch | 8000 | MySQL, migration 006 |
| B. Danh mục, nhận diện, nhật ký ăn/nước | 5000 | MySQL, SQL 001–003 trong `backend/nutrition/database/` |
| C. Công thức, thực đơn, mua sắm | 3000 | MySQL, migration 001–005 |
| D. Vận động, camera, báo cáo | 3002 | MySQL, migration 007 |

Dùng Node.js 24 và pnpm 12. Cài dependency bằng `pnpm install --frozen-lockfile`. Chuẩn bị MySQL và schema theo [hướng dẫn chạy NutriMate](PRODUCT_RELEASE.md). Dùng `pnpm dev:product` để khởi động web tích hợp và các API. Tùy chọn A riêng như Google, SMTP và mô hình AI có thể khai báo trong `backend/account/.env`.

Các lệnh chạy API riêng từ thư mục gốc gồm `pnpm dev:account:api`, `pnpm dev:nutrition:api`, `pnpm dev:workout:api` và `pnpm --filter @nutrimate/backend dev`. Khi chạy B/C/D với phiên thật, đặt `ACCOUNT_API_URL` trỏ đến A. Các frontend thành phần có thể chạy riêng để phát triển qua `pnpm dev:account:web`, `pnpm dev:nutrition:web` và `pnpm dev:workout:web`.

Android dùng Kotlin và mở giao diện tích hợp qua origin cấu hình bằng Gradle property `NUTRIMATE_PRODUCT_URL`. Dùng JDK 17 và Android SDK 37. Chọn `fullDebug` khi cần Health Connect. Emulator dùng `http://10.0.2.2:5173/` theo cấu hình mặc định của bản debug. Xem [hướng dẫn phát hành](PRODUCT_RELEASE.md) để cấu hình HTTPS và push.

Kiểm tra bằng `node scripts/account-a-smoke.mjs` và `node scripts/product-smoke.mjs` trên môi trường phát triển riêng. Bộ SQL dùng `pnpm test:sql`. Bộ MySQL riêng của A/D dùng `pnpm --filter @nutrimate/backend test:account` và `pnpm --filter @nutrimate/backend test:workout` với `NODE_ENV=test` và schema `NutriMateTest` riêng trên loopback. Các bộ A/D tạo lại bảng test của phân hệ tương ứng. Dùng schema riêng cho các phiên chạy đồng thời.
