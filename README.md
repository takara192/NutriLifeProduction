# NutriLifeProduction — NutriMate phần A

Mã nguồn được sắp xếp theo các thư mục mẫu của repository:

```text
Android/                  Bộ khung Android Kotlin của nhóm
front_end/                Giao diện Expo / React Native, hỗ trợ Web
back_end/
  nutrimate/              API FastAPI, xác thực, AI và lịch nhắc
  tests/                  Kiểm thử backend
  migrations/             Migration SQL Server
  .env.example            Cấu hình mẫu, không chứa khóa thật
docs/                     Tài liệu phần A và hợp đồng tích hợp
start.cmd                 Chạy ứng dụng Web + API trên Windows
```

Phần A gồm tài khoản/đăng nhập Google/đăng xuất, hồ sơ và mục tiêu, trợ lý Generative AI qua Ollama, lịch nhắc và thông báo. Backend hiện dùng Python FastAPI; giao diện dùng Expo/React Native. Bộ khung `Android/` vẫn là Kotlin riêng. Hướng kiến trúc Express trong `agent.md` chưa được chuyển đổi trong bản này.

## Chạy trên Windows

Cần Python 3.11 và Node.js/npm. Mở PowerShell tại thư mục repository:

```powershell
py -3.11 -m pip install -r back_end/requirements.txt -r back_end/requirements-dev.txt
Copy-Item back_end/.env.example back_end/.env
cd front_end
npm.cmd ci
npm.cmd run build:web
cd ..
.\start.cmd
```

Chỉ sao chép `.env` khi chưa có. Điền cấu hình riêng trong `back_end/.env`, rồi khởi động lại server. Mở http://localhost:8000; tài liệu API tại http://localhost:8000/docs. SQLite và log nằm trong `back_end/data/` khi chạy bằng `start.cmd`. Sau khi sửa giao diện, chạy lại `npm.cmd run build:web` trong `front_end/` và khởi động lại API.

Để dùng Generative AI, cài Ollama, tải model bằng `ollama pull qwen3:0.6b`, rồi đặt trong `back_end/.env`:

```dotenv
AI_PROVIDER=ollama
OLLAMA_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:0.6b
```

Google cần OAuth Client ID/Secret riêng: xem [hướng dẫn Google](docs/GOOGLE_LOGIN.md). Khóa thật, `.env`, dữ liệu người dùng, model, dependency và build được loại khỏi Git; mỗi máy cần cài và cấu hình riêng.

## Phát triển và kiểm tra

Chạy API riêng từ `back_end/`:

```powershell
cd back_end
py -3.11 -m uvicorn nutrimate.main:app --host 127.0.0.1 --port 8000
```

Để phát triển Web, chạy `npm.cmd run web` trong `front_end/`; đặt `EXPO_PUBLIC_API_URL=http://localhost:8000` trong `front_end/.env.local` và `WEB_ORIGINS=http://localhost:8081` trong `back_end/.env`. Với Google, đặt thêm `GOOGLE_WEB_RETURN_URL=http://localhost:8081/`.

Kiểm thử từ thư mục repository:

```powershell
py -3.11 -m pytest -q
node --test front_end/notification-links.test.mjs front_end/google-links.test.mjs
```

Xem [chi tiết phần A](docs/MODULE_A.md), [bàn giao/nghiệm thu](docs/ACCEPTANCE_A.md) và [hợp đồng tích hợp](docs/API_CONTRACT.md). SQL Server, SMTP, push và Google thật cần cấu hình dịch vụ và kiểm tra trên môi trường tương ứng.
