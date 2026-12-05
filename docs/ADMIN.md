# Quản trị NutriMate

Khu vực `/admin` sử dụng giao diện web hiện có và API `/api/admin/*` trong Express sản phẩm. Khu vực quản trị có layout, sidebar, trang đăng nhập `/admin/login`, đăng xuất và menu mobile riêng. Tái sử dụng màu sắc, typography, card, biểu mẫu và modal của giao diện người dùng. Các màn người dùng A–D giữ cấu trúc điều hướng của main; tài khoản admin chuyển khu vực bằng nút biểu tượng quản trị trên thanh trên cùng, không thêm admin vào menu nghiệp vụ người dùng.

## Khởi động và cấp quyền

1. Dùng Node 24 và pnpm theo `packageManager`, chạy `pnpm install --frozen-lockfile`.
2. Cấu hình `backend/.env` và MySQL theo `PRODUCT_RELEASE.md`. Chạy `pnpm db:migrate`. Migration `009_admin` bổ sung quyền/trạng thái tài khoản, trạng thái/revision thực phẩm, bảng khóa phân quyền và nhật ký. Giữ nguyên bản ghi hiện có; tài khoản mặc định là `member`.
3. Với database mới, khởi tạo ba schema SQL B theo hướng dẫn sản phẩm. `001_food_catalog.sql` đã có hai cột quản trị cho database mới; database B đang tồn tại được migration 009 nâng cấp.
4. Người dùng đăng ký tài khoản bình thường. Người vận hành có quyền truy cập database cấp admin bằng `pnpm admin:grant user@example.com` tại thư mục repository. Lệnh chỉ nhận email tài khoản đã tồn tại và đang hoạt động, không tạo mật khẩu mặc định. Thao tác được ghi vào audit.
5. Chạy `pnpm dev:product`. Mở `http://localhost:5173/admin` hoặc `/admin/login` để đăng nhập vào khu vực riêng; nếu đã có phiên admin hợp lệ, mở thẳng dashboard. Cấp quyền bằng CLI cũng thu hồi phiên cũ; đăng nhập lại để nhận quyền quản trị.

Không có API công khai để tự cấp quyền. Đăng ký/Google tạo tài khoản `member`; quyền trong payload hoặc token không được dùng thay quyền hiện tại trong MySQL. Giữ `JWT_SECRET` ổn định và cấu hình HTTPS/cookie production theo tài liệu sản phẩm.

## Chức năng

| Màn hình | Khả năng |
| --- | --- |
| Tổng quan | Đếm tài khoản, thực phẩm, công thức, thực đơn, bữa ăn, nước, vận động và lịch nhắc; phiên còn hiệu lực, tài khoản bị khóa, push đang chờ/lỗi, trạng thái kết nối MySQL. |
| Tài khoản | Tìm email, lọc vai trò/trạng thái, phân trang; xem tên, ngày tạo, trạng thái liên kết Google và phiên theo thiết bị; cấp/hạ quyền, khóa/mở khóa, thu hồi mọi phiên của tài khoản khác. |
| Thực phẩm | Tìm/lọc/phân trang danh mục dùng chung; thêm/sửa tên, nhóm, kcal/P/C/F trên 100 g, nhiều khẩu phần theo gam; ngừng hoạt động và bật lại. Không sửa món riêng của thành viên. |
| Công thức | Tìm/lọc/phân trang; xem bản công bố/bản nháp, nguyên liệu, dinh dưỡng và hướng dẫn; lưu trữ công thức không phù hợp. Không ghi đè phiên bản lịch sử. |
| Bài tập | Tìm/lọc/phân trang; sửa tên, hướng dẫn, thứ tự và trạng thái hoạt động. Mã bài và cách đo được giữ để tương thích camera/giáo án. |
| Thư viện bài tập | Tạo/sửa/ngừng dùng bài và biến thể, chỉnh clip và nguồn. Danh mục dùng trong chương trình tập luyện. |
| Chương trình mẫu | Soạn bản nháp, công bố phiên bản, đọc lại nội dung đã công bố. Chương trình tham chiếu biến thể ngừng dùng tạm dừng gán mới. |
| Nhật ký quản trị | Tìm theo email người thực hiện, thao tác hoặc mã đối tượng; xem lý do và chi tiết thay đổi; phân trang. API chỉ cho đọc nhật ký. |

Các biểu mẫu yêu cầu lý do thay đổi. Danh sách có 20 bản ghi/trang. Tài khoản/thực phẩm không có thao tác xóa vĩnh viễn; khóa hoặc ngừng hoạt động giữ lịch sử tham chiếu. Công thức đã đưa vào thực đơn và snapshot bữa ăn không bị tính lại khi admin sửa danh mục.

## Phân quyền và tính nhất quán

- Guest trả 401, thành viên thường trả 403 ở mọi endpoint admin. Backend đọc lại quyền trong DB; ẩn menu chỉ là điều hướng.
- Cookie ghi dữ liệu cần `X-NutriMate-Client: web`, từ chối `Sec-Fetch-Site: cross-site`. Android/Bearer vẫn sử dụng hợp đồng phiên A.
- Khóa tài khoản chặn cả đăng nhập mật khẩu, tạo phiên Google và xác minh phiên A–D; thu hồi các phiên đang tồn tại. Scheduler bỏ qua tài khoản bị khóa. Mở khóa không khôi phục phiên cũ. Yêu cầu đã gửi tới dịch vụ ngoài trước lúc khóa có thể đã được xử lý.
- Đổi vai trò thu hồi phiên. Không tự khóa/tự hạ quyền và không được loại quản trị viên hoạt động cuối cùng. Lệnh quản trị khóa singleton `admin_lock`, xác thực lại phiên/quyền trong giao dịch để tránh hai admin hạ quyền nhau đồng thời.
- Sửa user/food/recipe kiểm revision; bài tập kiểm nội dung trước sửa. Dữ liệu cũ trả 409, người dùng cần tải lại. Ghi dữ liệu và audit trong cùng giao dịch.
- Snapshot nguyên liệu mới lấy revision danh mục mới. Thực phẩm ngừng hoạt động không được chọn ở B/C; lịch sử vẫn đọc snapshot đã lưu.
- Không trả password hash, session token/digest, Google secret, push token hoặc cấu hình bí mật trong API admin.
- Báo cáo tổng quan là số bản ghi toàn hệ thống; không phải xác nhận tình trạng Google, SMTP, Ollama hay FCM. Giáo án và các buổi đã lưu giữ snapshot theo hợp đồng D.

## API

Tất cả đường dẫn dưới `/api/admin` yêu cầu admin:

| Method | Đường dẫn | Mục đích |
| --- | --- | --- |
| GET | `/overview` | Tổng quan và kết nối DB |
| GET | `/users`, `/users/:id` | Danh sách, phiên tài khoản |
| PATCH | `/users/:id` | `{role, is_active, revision, reason}` |
| POST | `/users/:id/revoke-sessions` | `{reason}` |
| GET / POST | `/foods` | Danh sách / tạo thực phẩm chung |
| PUT | `/foods/:id` | Cập nhật thực phẩm và khẩu phần, có revision |
| GET | `/recipes`, `/recipes/:id` | Danh sách / xem nội dung hiện tại |
| POST | `/recipes/:id/archive` | `{revision, reason}` |
| GET | `/exercises` | Danh mục bài tập |
| PUT | `/exercises/:id` | Nội dung, trạng thái, thứ tự, previous và reason |
| GET / POST / PUT | `/workout/exercises` và `/workout/exercises/:code` | Thư viện bài tập, quyền Admin, revision và lý do thay đổi |
| GET / POST / PUT | `/workout/programs` và các đường dẫn bản nháp/phiên bản/công bố | Soạn, xem, cập nhật và công bố chương trình tập luyện, ghi audit chung |
| GET | `/audit` | Nhật ký chỉ đọc |

Danh sách nhận `page`, `q`, `status=all|active|inactive`; tài khoản nhận thêm `role=all|member|admin`. Công thức diễn giải active/inactive là chưa/đã lưu trữ. Định nghĩa payload thực phẩm và bài tập được kiểm bằng Zod trong `backend/admin/routes.js`.

## Kiểm thử

`pnpm test:admin` sử dụng `backend/.env.test`. Cần database riêng trên loopback, `NODE_ENV=test` và tên dạng `NutriMateTest_admin...`. Tạo schema rỗng trước; bộ test tự tạo dữ liệu tổng hợp. Guard từ chối database khác. Không trỏ test vào database đang sử dụng.

Bộ test bao phủ guest/member, chống tự nâng quyền khi đăng ký, CSRF, payload sai, khóa/mở khóa/Google session, scheduler, thu hồi phiên, tự khóa/hạ quyền, thay đổi đồng thời, thực phẩm riêng, revision, danh mục B/C, kiểm duyệt công thức, bài tập và audit. Hướng dẫn vận hành không chứa email hoặc mật khẩu thật của người dùng.
