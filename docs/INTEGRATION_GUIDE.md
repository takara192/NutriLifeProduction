# Tích hợp các nhánh NutriMate

## Thành phần và cổng local

| Module | Web/app | API | Dữ liệu |
| --- | --- | --- | --- |
| Công thức, thực đơn, mua sắm | `front_end/`, port 5173 | `back_end/src/`, port 3000 | MySQL |
| Danh mục món, AI ảnh, nhật ký ăn/nước | `front_end/nutrition/`, port 5175 | `back_end/nutrition/`, port 5000 | MySQL |
| Nhật ký tập, camera, báo cáo | `front_end/workout/`, port 5174 | `back_end/workout/`, port 3002 | SQLite |
| Đăng nhập, hồ sơ, mục tiêu, nhắc lịch | `front_end/account/`, Expo web port 8081 | `back_end/account/`, port 8000 | SQLite mặc định |
| Native Android | `Android/` Kotlin | thực đơn/mua sắm và vận động | qua API module tương ứng |

Mỗi web module có Vite config riêng. Khi chạy `pnpm dev`, chỉ khởi động web chính và API C1–C3. Có thể mở thêm từng module bằng `pnpm dev:nutrition:web`, `pnpm dev:workout:web` và `pnpm --filter @nutrimate/web dev:account`.

## Cài đặt

1. Dùng Node.js 24, pnpm 12, Python 3.11, JDK 17 và Android SDK 37.
2. Chạy `pnpm install` ở root để cài các workspace TypeScript/React.
3. Tạo `back_end/.env` từ `back_end/.env.example`. Dùng MySQL cục bộ qua `docker compose --env-file back_end/.env up -d --wait`, rồi `pnpm db:setup:local`, `pnpm db:migrate`.
4. Nạp các migration của nhật ký dinh dưỡng trên database vừa tạo: `back_end/nutrition/database/001_food_catalog.sql`, `002_meal_ai_drafts.sql`, `003_meal_diary.sql` theo đúng thứ tự.
5. Với module tài khoản, cài `py -3.11 -m pip install -r back_end/account/requirements.txt -r back_end/account/requirements-dev.txt`, sao chép `back_end/account/.env.example` thành `back_end/account/.env` và cấu hình Google/SMTP nếu cần.
6. Với Expo, chạy `npm.cmd ci` trong `front_end/account`, tạo `.env.local` từ `.env.example` và đặt `EXPO_PUBLIC_API_URL`.

## Chạy các dịch vụ

Từ root, các lệnh sau chạy tiến trình riêng:

```powershell
pnpm dev
pnpm dev:nutrition:api
pnpm dev:nutrition:web
pnpm dev:workout:api
pnpm dev:workout:web
```

Chạy tài khoản/API trong PowerShell:

```powershell
Copy-Item back_end/account/.env.example back_end/account/.env
cd back_end/account
py -3.11 -m uvicorn nutrimate.main:app --host 127.0.0.1 --port 8000
```

Mở Expo web bằng `npm.cmd run web` từ `front_end/account`. Mở Android project bằng Android Studio và chọn `coreDebug` hoặc `fullDebug`.

## Cấu hình Android

- Emulator trỏ API host qua `http://10.0.2.2:<port>/`.
- `coreDebug` giữ hỗ trợ thiết bị Android cũ hơn và không đóng gói Health Connect.
- `fullDebug` bật tích hợp Health Connect; cần provider trên thiết bị. Danh sách nguồn được phép mặc định rỗng.
- API thực đơn/mua sắm dùng `NUTRIMATE_API_BASE_URL`; API vận động dùng URL cấu hình trong `Android/app/build.gradle.kts`.

## Trạng thái nối module

Các nhánh `dat`, `feat/hoang-nutrimate-module-a`, `ft/tri` và `hiếu` được giữ trong cùng repository. FE/API của các module được tách cổng và thư mục để tránh ghi đè do mỗi nhánh có runtime/DB riêng. Chế độ demo dùng danh tính riêng theo module. Adapter đăng nhập thật dùng chung cho A/B/C/D và migration liên kết một schema MySQL chưa có trong các nhánh này; chưa cấu hình production bằng tài khoản fixture. Các khối mã Health Connect, AI và nhắc lịch cần thiết bị/dịch vụ ngoài để kiểm tra thực tế.
