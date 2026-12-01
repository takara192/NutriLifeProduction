# NutriLifeProduction

Repository của nhóm gồm bộ khung Android Kotlin (`Android/`), frontend React (`front_end/`) và backend Express (`back_end/`).

## Phần A — NutriMate

Toàn bộ mã nguồn bản chạy phần A được bổ sung trong [`module-a/`](module-a/README.md): tài khoản và phiên đăng nhập, Google OAuth, hồ sơ/mục tiêu, trợ lý Generative AI qua Ollama, lịch nhắc và thông báo.

Phần này hiện là ứng dụng độc lập dùng FastAPI và Expo/React Native, chưa được chuyển sang bộ khung Express/Kotlin. Các thư mục bộ khung được giữ nguyên để nhóm tiếp tục tích hợp.

Hướng dẫn chạy nằm trong [`module-a/README.md`](module-a/README.md), cấu hình Google ở [`module-a/docs/GOOGLE_LOGIN.md`](module-a/docs/GOOGLE_LOGIN.md), hợp đồng tích hợp ở [`module-a/docs/API_CONTRACT.md`](module-a/docs/API_CONTRACT.md).

Khóa thật, `.env`, cơ sở dữ liệu, dữ liệu người dùng, model Ollama và các thư mục build/dependency không được đưa vào Git. Tạo `.env` từ mẫu `.env.example` và cấu hình riêng trên máy chạy.
