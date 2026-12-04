# Bàn giao C1–C3 · M4–M6

Ngày 2026-11-30. Sau lượt triển khai M4–M6 bỏ test, người dùng đã yêu cầu tái hiện runtime và sửa lỗi. Mã đã được kiểm tra lại trên API/MySQL/Chrome và build Android; kết quả hiện hành ở PROGRESS.md và `evidence/runtime-fixes-2026-11-30/`. Bản này mô tả bàn giao phần C, không phải biên bản nghiệm thu hệ thống đã tích hợp A/B/D thật.

## Trạng thái

| Mốc | Phần C đã cung cấp | Phần chưa thể hoàn tất |
| --- | --- | --- |
| M4 | Backend/web C3 đã kiểm tra runtime; Android đọc tuần/danh sách, refresh, đánh dấu mua, retry, review và snapshot archive; APK/unit test build bằng JDK 17/SDK 37 đã đạt | Chưa chạy app trên thiết bị với phiên thật; adb chưa có thiết bị |
| M5 | Bộ ghép production, đầu vào auth/CSRF/readers/writer, đầu ra reader B/D; hook CSRF web, Bearer Android, migration FK riêng có kiểm tra điều kiện | Checkout chưa có triển khai thật, migration nguồn A/B và điểm gọi của D; chưa có URL API/phiên thật |
| M6 | Tài liệu bàn giao/vận hành, log tái hiện trước/sau, kiểm tra hồi quy C và bản build Android | Chưa có báo cáo nghiệm thu của hệ thống tích hợp A/B/D thật |

## Ghép backend vào ứng dụng chung

`backend/planning/src/integration/member-c.ts` cung cấp `createMemberCModule(database, adapters, menuAi?)` (`menuAi` mặc định đọc từ biến môi trường `MENU_AI_*`); tất cả mô-đun dùng cùng Knex instance. Module trả `{ router, readers }`. Router gắn tại `/api/v1`, sau JSON parser. Có thể ghép trực tiếp vào composition root của nhóm, hoặc dùng entrypoint `pnpm --filter @nutrimate/backend start` sau build với `MEMBER_C_ADAPTER_MODULE`.

Biến `MEMBER_C_ADAPTER_MODULE` là đường dẫn tệp JavaScript ESM do deployment cung cấp, tương đối với working directory backend hoặc tuyệt đối. Không lấy giá trị này từ request. Tệp export hàm đồng bộ `createAdapters(database): MemberCAdapters`. Nếu cần kết nối B/D, export thêm `connectMemberC(readers): void`; hook được gọi trước khi server listen. Không có adapter hoặc thiếu các phương thức bắt buộc thì server không mở API tích hợp. Entrypoint development vẫn dùng fixture riêng như trước.

| Trường adapter | Chủ sở hữu / trách nhiệm |
| --- | --- |
| `authenticate` | A xác thực cookie/Bearer, đặt `req.auth.userId` UUID chữ thường; không lấy userId do client khai báo làm danh tính |
| `protectWrite` | A chặn cookie write thiếu/sai CSRF, xác nhận quyền phiên thiết bị với Bearer. Middleware kết thúc response hoặc gọi `next(error)` khi từ chối |
| `foods` | B thực hiện `FoodCatalogReader.get(userId, foodId, trx?)/search`, lọc quyền sở hữu/trạng thái, trả UUID và chuỗi decimal. Khi có trx, khóa các nguồn dinh dưỡng/quy đổi/nhãn và quyền qua cùng transaction đến commit |
| `goals` | A thực hiện `activeAt`, `timezoneFor` nếu có timezone hồ sơ; giữ `energyKcal: null` khi thiếu mục tiêu |
| `meals` | B thực hiện `readConfirmed`, chỉ trả dòng đã xác nhận của đúng người dùng; mỗi dòng có mealItemId riêng |
| `mealDrafts` | B thực hiện `createFromPlan`, bảo đảm idempotency theo user/requestId và chỉ tạo draft; không ghi bữa thực tế từ preview |

Các adapter đọc mục tiêu/nhật ký phải dùng `trx` khi C truyền vào; khóa nguồn trong cùng giao dịch, thứ tự plan → dữ liệu B. Khi B xác nhận draft, B mở giao dịch trên cùng database, gọi `readers.readForDraft(userId, planItemId, expectedPlanRevision, trx)` trước khi khóa/ghi nhật ký B. Revision cũ phải trả lỗi; không tự đổi sang nguồn mới. Mã C không sửa nhật ký B khi đổi món hoặc mua sắm.

`readers.readPlan(userId, week?, revision?)` phục vụ D; `readers.readForDraft(...)` phục vụ B. Chỉ gọi bằng userId lấy từ phiên đã xác thực của mô-đun gọi. Đây là API nội bộ, không có endpoint nhận userId tùy ý. `readPlan` giữ snapshot công thức/khẩu phần lịch sử; mục tiêu và bữa thực tế là dữ liệu A/B hiện hành. D dùng nguồn bữa thực tế B khi báo cáo đã ăn, không cộng kế hoạch thêm lần nữa. Endpoint HTTP xem tuần hiện có cũng hỗ trợ `?week=YYYY-MM-DD&revision=n`.

Shape tường minh là `PlanReadResult` trong `plan-service.ts`: `{ plan, weekStart, revision, items, days, historical }`. Ví dụ đang ở plan revision 5 nhưng đọc revision 3: `plan={id,weekStart,revision:5}`, top level `revision=3`, `historical=true`; items/days theo snapshot 3. Đọc hiện hành thì cả hai revision là 5 và historical=false. Chưa có plan thì plan=null, revision=null, items=[] và vẫn có days. Không có planId/planRevision ở top level; đây là làm rõ shape đang dùng, không đổi payload REST.

## FK khi A/B cung cấp migration

`backend/db/integration/member-c-foreign-keys.ts` nằm ngoài thư mục migration standalone. Sau khi hợp nhất migration thật `Users`/`Foods`, thêm một migration của chuỗi chung re-export `up`, `down`, `config` từ tệp này (bản build là `.js`). Thứ tự: A/B → bốn migration C (001–004) → FK tích hợp. Không chạy FK trước khi nguồn tồn tại, không tạo bảng giả A/B.

Migration 004 thêm `ShoppingItems.archivedSnapshotJson` nullable. Khi archive mới, C lưu status, computedQty, overrideQty, purchaseQty và contributions trước archive; API trả `archivedSnapshot`. Web/Android hiển thị snapshot này, còn computedQty hiện hành vẫn là 0. Archive có trước migration trả null vì không thể suy ra dấu PURCHASED đã mất; không backfill trạng thái giả. Snapshot gần nhất được giữ khi nguyên liệu xuất hiện lại, nhưng dòng hiện hành vẫn NEEDS_REVIEW.

Hàm `up` kiểm tra InnoDB, CHAR(36), collation `utf8mb4_0900_as_cs`, khóa unique ID và tham chiếu mồ côi trước khi thêm FK. FK chỉ thay đổi bảng C: Recipes, RecipeCreateRequests, WeeklyPlans, PlanRequests → Users; RecipeIngredients, ShoppingItems → Foods. Dùng RESTRICT để bảo toàn lịch sử. Dữ liệu demo có thể không có đối ứng A/B; phải đối soát dữ liệu trước, không xóa tự động hoặc tắt foreign_key_checks.

MySQL DDL implicit commit: lỗi trong lúc gắn FK có thể để lại một phần constraint. `up` bỏ qua constraint đúng tên/đích đã có để tiếp tục; `down` gỡ các constraint của C, không xóa bảng A/B. Chạy trong cửa sổ bảo trì có backup và ngừng lệnh ghi khi triển khai migration chung. Phiên này chưa chạy migration này trên DB nào.

## Kết nối web và Android

Web giữ API cùng origin và cookie do A quản lý. A gọi `configureApiWriteProtection` từ `frontend/web/src/recipes/api.ts` với hàm trả các header CSRF hiện hành, ví dụ `configureApiWriteProtection(() => auth.csrfHeaders())` khi ghép auth vào web. Tên header và cách lấy token do A cung cấp; C không tự tạo token. Hàm được gọi lại trước mỗi write để hỗ trợ xoay token. Xóa provider bằng `configureApiWriteProtection(undefined)` khi tháo tích hợp; logout và đổi tài khoản phải xóa dữ liệu màn hình cũ.

Android nhận API origin qua Gradle property `NUTRIMATE_API_BASE_URL`, ví dụ cấu hình trong `~/.gradle/gradle.properties` hoặc truyền `-PNUTRIMATE_API_BASE_URL=https://<máy-chủ-thật>/`. URL phải là HTTPS origin kết thúc `/`, không chứa tài khoản/query/fragment. Giá trị mặc định api.example.com chỉ giữ khả năng cấu hình source; không phải máy chủ đang hoạt động. Không đặt token trong Gradle/BuildConfig hoặc Git.

A inject `ApiSession`, gọi `update(token)` sau login/khôi phục phiên và `update(null)` khi logout. Store này chỉ giữ token trong bộ nhớ; A chịu trách nhiệm lưu/khôi phục phiên theo cơ chế của A. Interceptor đọc token mới nhất cho mỗi request cùng origin API, không gắn Bearer vào origin ảnh khác; 401 chỉ xóa token đã dùng nếu vẫn còn là phiên hiện hành. A điều hướng về đăng nhập và xóa back stack/màn hình cũ khi hết phiên hoặc đổi tài khoản. Logging HTTP chỉ ở mức BASIC, che các header phiên.

Android C3 dùng ViewModel giữ request qua tái tạo view, khóa thao tác khi đang gửi, tải lại sau 409 và không tự replay lệnh ghi. Nếu ghi thành công nhưng đọc lại thất bại, người dùng tải lại danh sách trước khi ghi tiếp. Dòng NEEDS_REVIEW hiển thị lượng tính cũ/mới và có thể xác nhận về PENDING hoặc PURCHASED. Lượng hiển thị tối đa 6 chữ số thập phân; số nguyên liệu archived được thông báo ngay trong danh sách.

## Vận hành và bàn giao M6

1. Cấp database MySQL riêng, TLS production và biến môi trường theo README; backup trước migration trên DB có dữ liệu. Chạy migration qua chuỗi chung đã phối hợp A/B, không dùng lệnh setup dev cho production.
2. Build backend/web bằng Node 24 và pnpm theo lockfile. Cấp module adapter thật, đặt `MEMBER_C_ADAPTER_MODULE`, khởi động API. Dùng reverse proxy HTTPS cho API và web; SPA fallback trả index.html cho route web, giữ `/api/v1` chuyển tới Express. Readiness hiện chỉ phản ánh kết nối DB, không chứng minh migration hay adapter hoạt động đúng.
3. Gợi ý C2 dùng AI cục bộ: chạy Ollama trên máy chủ nội bộ (không công khai cổng 11434), tải mô hình, đặt `MENU_AI_PROVIDER=ollama`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `MENU_AI_TIMEOUT_MS` theo `backend/.env.example`. `createMemberCModule` đọc cấu hình này mặc định; `MENU_AI_PROVIDER=off` hoặc AI lỗi thì gợi ý chạy bằng thuật toán. Reverse proxy cần cho phép request gợi ý kéo dài tới thời gian timeout đã đặt.
4. Cấu hình URL Android và kết nối `ApiSession` với auth A; build bằng JDK 17, SDK 37. Bản debug đã build/xác minh chữ ký trong lượt sửa runtime; đường dẫn và giới hạn chạy thiết bị nằm trong PROGRESS.md.
5. Luồng trình diễn có sẵn: C tạo/công bố công thức → tạo tuần → refresh mua sắm → B tạo/xác nhận draft → C đổi món chưa ghi → refresh thấy NEEDS_REVIEW → D đọc nguồn lịch sử. Số liệu F-GEN/F-INT trong spec là fixture tổng hợp, không dùng làm dữ liệu dinh dưỡng production.
6. Bàn giao source, cấu hình mẫu và danh sách phần chờ ở đầu tài liệu. Không đính kèm token, mật khẩu hoặc dữ liệu người dùng thật. Nếu nghiệm thu được yêu cầu lại, dùng ma trận SPEC_C_V2 mục 20–21 và 29; actual/pass/fail còn để trống cho bản thay đổi này.

Lượt sửa runtime đã chạy unit, SQL integration, E2E web và build/unit test Android trên môi trường riêng. Nguồn A/B trong API web vẫn là adapter development; kiểm tra khóa C1 dùng bảng fixture trong DB test, không phải bảng thật của B. Chưa có thiết bị hoặc phiên thật A/B/D để nghiệm thu production; xem kết quả và giới hạn cụ thể trong PROGRESS.md.
