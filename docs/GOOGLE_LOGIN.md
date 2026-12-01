# Đăng nhập Google cho NutriMate

Mã nguồn đã có nút Google trên màn hình đăng nhập/đăng ký Web và native. Tài khoản Google mới được tạo hồ sơ NutriMate riêng; sau đó người dùng hoàn tất wizard hồ sơ như bình thường. Khi chưa cấu hình OAuth, nút Google hiển thị nhưng bị tắt; đăng nhập mật khẩu vẫn dùng được.

## 1. Tạo OAuth client

Mở [Google Cloud Console](https://console.cloud.google.com/) bằng tài khoản của bạn:

1. Tạo hoặc chọn một project, ví dụ **NutriMate**.
2. Mở **Google Auth Platform**. Trong **Branding**, đặt tên ứng dụng NutriMate và khai báo email hỗ trợ/liên hệ của bạn.
3. Trong **Audience**, chọn đối tượng phù hợp. Nếu dùng External ở chế độ Testing, thêm các tài khoản Google dùng để thử vào **Test users**.
4. Trong **Clients**, tạo OAuth client loại **Web application**. Phần OAuth diễn ra tại backend chung của Web/native.
5. Thêm **Authorized redirect URI** chính xác:

```text
http://localhost:8000/api/auth/google/callback
```

6. Sao chép **Client ID** và **Client Secret** vào `back_end/.env`. Không đưa secret vào chat, frontend hoặc biến `EXPO_PUBLIC_...`.

Thiết lập tham chiếu theo [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect). Luồng chỉ xin `openid email` để xác minh danh tính; không xin quyền đọc Gmail.

## 2. Cấu hình `.env`

Thêm/sửa các dòng sau trong `back_end/.env` đã có, giữ nguyên cấu hình Ollama và cơ sở dữ liệu:

```dotenv
GOOGLE_CLIENT_ID=client-id-cua-ban.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=client-secret-cua-ban
GOOGLE_REDIRECT_URI=http://localhost:8000/api/auth/google/callback
GOOGLE_WEB_RETURN_URL=http://localhost:8000/
```

Đây là giá trị mẫu; phải thay hai dòng đầu bằng thông tin từ Google Cloud. Sau khi lưu, dừng server bằng Ctrl+C rồi chạy lại `start.cmd`. Tải lại trang **http://localhost:8000/**. Dùng cùng hostname `localhost` lúc bắt đầu và kết thúc; không đổi sang `127.0.0.1` giữa chừng. Backend từ chối bắt đầu OAuth khi hostname không khớp nơi nhận callback để tránh mất cookie liên kết trình duyệt.

Nếu dùng Web hot reload trên localhost:8081, cấu hình `GOOGLE_WEB_RETURN_URL=http://localhost:8081/`, `EXPO_PUBLIC_API_URL=http://localhost:8000` trong frontend và `WEB_ORIGINS=http://localhost:8081` ở backend. Redirect URI của Google vẫn là cổng 8000.

Khi triển khai thật, dùng HTTPS cho callback và Web return, đăng ký đúng URL trong Google Cloud, đặt `COOKIE_SECURE=1` và `JWT_SECRET` cố định ít nhất 32 byte. Backend không lấy URL callback từ tham số do người dùng gửi.

## 3. Tài khoản đã đăng ký bằng mật khẩu

Ứng dụng không tự gộp tài khoản chỉ vì email trùng. Làm như sau trên Web:

1. Đăng nhập NutriMate bằng mật khẩu hiện tại.
2. Mở **Bảo mật → Tài khoản Google → Liên kết tài khoản Google**.
3. Chọn Google có cùng email và hoàn tất đăng nhập.
4. Những lần sau có thể dùng Google trên cả Web và native với cùng dữ liệu cũ.

Google có email khác sẽ không được liên kết. Luồng liên kết cũng bị từ chối nếu phiên NutriMate khởi tạo nó đã bị thu hồi. Không có thao tác hủy liên kết trong phiên bản này.

Với tài khoản tạo lần đầu qua Google, ứng dụng không tạo mật khẩu mà người dùng biết. Để thiết lập mật khẩu NutriMate về sau, dùng **Quên mật khẩu** và nhận mã qua email; backend phải được cấu hình SMTP như README hướng dẫn.

## 4. Android và iOS

Google được mở trong trình duyệt hệ thống bằng `expo-web-browser`. Backend đổi mã Google, kiểm tra ID token và trả một mã NutriMate dùng một lần; app đổi mã bằng PKCE để nhận phiên Bearer. Secret của Google và Google ID token không được đưa vào URL mở app. Phiên NutriMate được lưu bằng SecureStore như đăng nhập mật khẩu.

- Cần bản dựng development/native đăng ký scheme `nutrimate`; không hỗ trợ đăng nhập Google trong Expo Go. [Hướng dẫn Expo về authentication](https://docs.expo.dev/guides/authentication/).
- Với điện thoại thật, backend OAuth cần URL HTTPS công khai hợp lệ được đăng ký trong Google Cloud. Cấu hình `EXPO_PUBLIC_API_URL` trỏ đến backend đó; callback và Web return cũng dùng địa chỉ triển khai của bạn. Không dùng IP LAN HTTP làm Google redirect URI.
- Mã trả về app dùng URL cố định `nutrimate://oauth/google`. Mã hết hạn sau 60 giây, chỉ đổi một lần và phải có verifier của app đã bắt đầu đăng nhập.
- Liên kết tài khoản mật khẩu với Google được thực hiện trên Web; sau khi liên kết, native có thể đăng nhập Google bình thường.

## 5. API và kiểm tra

| Endpoint dưới `/api` | Mục đích |
|---|---|
| `GET /auth/google/config` | Kiểm tra tính sẵn sàng, không trả client secret |
| `POST /auth/google/start` | Bắt đầu đăng nhập Web/mobile |
| `POST /auth/google/link/start` | Bắt đầu liên kết từ phiên Web đã đăng nhập |
| `GET /auth/google/authorize` | Gắn trình duyệt cho luồng mobile và mở Google |
| `GET /auth/google/callback` | Nhận code; kiểm tra state, nonce, chữ ký RS256, issuer, audience, hạn và email xác minh |
| `POST /auth/google/exchange` | Đổi mã native bằng PKCE lấy phiên NutriMate |
| `GET /auth/google/status` | Xem Google đã liên kết với tài khoản đang đăng nhập |

SQLite tạo bảng mới khi khởi động. SQL Server cần migration 011 sau migrations 001–010. Phần Google dùng cùng bảng Sessions nên đăng xuất, thu hồi thiết bị và chính sách đổi/đặt lại mật khẩu hiện tại vẫn áp dụng.

```powershell
py -3.11 -m pip install -r back_end/requirements.txt
py -3.11 -m pytest back_end/tests/test_google_auth.py -q
cd front_end
npm.cmd test
npm.cmd run build:web
```

Kiểm thử tự động dùng mã/token Google giả lập, với chữ ký RSA thật để kiểm tra xác minh và các trường hợp từ chối; không cần key và không gọi Google. Chưa thể kiểm tra tài khoản Google thật trước khi bạn tạo và cấu hình OAuth client. Native còn cần kiểm tra trên thiết bị/bản dựng thực tế; export bundle không thay thế bước này.

Kết quả ngày 01/12/2026: 24 kiểm thử Google OAuth đạt; các kiểm thử tài khoản/phiên hiện tại chạy kèm cũng đạt. Bảy kiểm thử liên kết frontend đạt. Export Web và Android thành công. Đã kiểm tra trực tiếp màn hình đăng nhập và logo Google trên localhost; nút đang tắt đúng trạng thái chưa có OAuth client. SQL Server migration đã được viết, chưa chạy trên SQL Server thực tế.
