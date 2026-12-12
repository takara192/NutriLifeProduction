# Nhật ký quyết định

## Đã xác nhận

- 2026-12-12. Người dùng duyệt refactor giao diện Android cho các luồng người dùng A–D hiện có và chọn chỉ dùng giao diện sáng. Điều hướng theo năm mục của web mobile, với Tài khoản và Thông báo ở thanh trên. Khu vực quản trị tiếp tục trên web.

- 2026-12-12. Người dùng phụ trách toàn bộ đồ án NutriMate (A–D), gồm các phân hệ và phần tích hợp Android, web, backend, CSDL, kiểm thử và báo cáo. Áp dụng phạm vi này thay cho ghi chú phân công riêng C hoặc D ở các mốc trước. Xem [ghi nhớ dự án](MEMORY.md).

- 2026-12-05. Tên chính thức của phạm vi D là **Vận động**, dùng thống nhất trong sản phẩm, API, mã nguồn, CSDL và báo cáo. Phiên bản chương trình mẫu và phiên bản bộ phân tích tiếp tục được ghi theo nghiệp vụ của từng đối tượng.

- 2026-12-05. Người dùng chốt đăng ký mới chỉ dùng `@gmail.com`, phải nhập mã xác thực gửi qua Gmail trước khi đăng nhập. Trường hợp Google OAuth đã xác nhận email thì không yêu cầu thêm mã NutriMate. Người dùng có Gmail gửi thư và Mật khẩu ứng dụng, sẽ điền thông tin SMTP trực tiếp trong cấu hình local, không gửi secret qua chat.

- 2026-12-04. Người dùng duyệt chuẩn hóa toàn bộ A–D. Sản phẩm khởi động một Express backend theo mô-đun, web React và Android native Kotlin/XML/ViewBinding theo MVVM. Giữ schema hiện có, phạm vi công việc này không có migration mới và kiểm tra tập trung vào build, khởi động.

- 2026-12-04. Người dùng duyệt cấu trúc `frontend/`, `backend/` và `android/`. Web tích hợp nằm trong `frontend/web/`, còn các giao diện riêng của A, B và D cùng nằm trong `frontend/`. Bốn API đặt trong các thư mục theo nghiệp vụ dưới `backend/`, với migration MySQL chung ở `backend/db/`. Dự án Kotlin và Gradle nằm ở `android/`.

- 2026-12-04. Người dùng yêu cầu đồng bộ toàn bộ backend về Node.js, Express và MySQL. A và D dùng cùng schema cấu hình `DB_*` với B/C. Giữ các tuyến API và payload tích hợp để web/Android tiếp tục dùng hợp đồng hiện hành. `users.id` giữ UUID dạng 32 ký tự của A. Adapter tích hợp chuẩn hóa sang UUID có dấu gạch như trước. Dữ liệu cũ được hỗ trợ nhập có chủ đích và bảo toàn ID.

- 2026-12-02. Người dùng duyệt cấu trúc **Hôm nay · Dinh dưỡng · Kế hoạch · Vận động · Tiến độ** và yêu cầu triển khai web/Android thống nhất theo phong cách web app dinh dưỡng hiện đại. Figma Community là tài liệu tham khảo về ngôn ngữ thị giác. Phạm vi D giữ Health Connect Mức A, còn Strava và quãng đường là mở rộng. Cách chạy sản phẩm và lựa chọn triển khai ghi tại [PRODUCT_RELEASE.md](PRODUCT_RELEASE.md).

- 2026-12-01. Người dùng (thành viên C) quyết định **thay gợi ý rule-based của V1 bằng gợi ý kết hợp AI và thuật toán**; thay quyết định "V1 rule-based; V2 có thể thêm AI". Đã chốt: (1) AI là luồng gợi ý chính của C2; (2) dùng mô hình chạy cục bộ, mặc định Ollama `qwen2.5:3b`; (3) chỉ gửi dữ liệu tối thiểu, ẩn danh: tên/nhãn công thức, kcal/P/C/F do backend tính, ngân sách bữa, nhãn sở thích và nhãn cần tránh; không gửi userId, goalVersionId, định danh cá nhân hay nhật ký chi tiết; (4) AI chọn/xếp hạng trong tập ứng viên do thuật toán lọc, kèm lý do, và được đề xuất ý tưởng món mới. Ý tưởng không có số liệu, không vào thực đơn; người dùng tự tạo công thức ở C1. Thuật toán vẫn lọc ràng buộc cứng, tính toàn bộ số liệu và là đường dự phòng khi AI tắt/lỗi/hết giờ. Thay đổi tiêu chí nghiệm thu C2 so với báo cáo nhóm; thành viên C cần thông báo nhóm.

- 2026-11-30. Sau lượt rà soát, người dùng yêu cầu tái hiện runtime và sửa bug/xung đột; cho phép chạy các kiểm tra liên quan, thay chỉ đạo bỏ test của lượt triển khai trước. Người dùng xác nhận mở rộng `FoodReader.get(userId, foodId, trx?)`: khi có transaction, adapter B phải đọc và khóa dữ liệu nguồn/quyền qua transaction đó đến commit. C1 tính lại snapshot bên trong transaction lưu; preview vẫn chỉ đọc.

- 2026-11-30. Người dùng yêu cầu triển khai tiếp M4, M5 và M6, thay chỉ đạo dừng sau M4; bỏ qua giai đoạn test trong lượt này. Đây không phải xác nhận nghiệm thu hoặc cho phép dùng fixture production. Phần tích hợp thật vẫn phụ thuộc adapter/migration/phiên của A/B/D; trạng thái bàn giao ghi riêng phần đã triển khai và phần chưa có nguồn tích hợp.

- React + Node.js/Express + MySQL; app chung Android Kotlin theo báo cáo nhóm.
- 2026-11-30. Người dùng yêu cầu chuyển toàn bộ hệ thống đang triển khai sang MySQL. Quyết định này thay chuẩn SQL Server trước đây. Backend dùng Knex `client: 'mysql2'` và driver `mysql2`; các hợp đồng REST/reader về UUID và decimal vẫn giữ dạng chuỗi.
- Phân công ban đầu của thành viên C gồm C1–C3 từ giao diện đến CSDL và kiểm thử.
- Greenfield: không có mã nguồn cá nhân ban đầu.
- ~~V1 rule-based; V2 có thể thêm AI, không là yêu cầu nghiệm thu V1.~~ Thay bằng quyết định 2026-12-01 về gợi ý kết hợp AI và thuật toán.
- 2026-11-30. Đây là repository chung của nhóm. Frontend web và backend dùng TypeScript.
- 2026-11-30. A/B chưa có schema, API mẫu hoặc nhánh tích hợp. C dùng fixture qua adapter đọc nội bộ trong dev/test để phát triển trước. Hợp đồng thật sẽ chốt với A/B.
- 2026-11-30. Thành viên C xác nhận khi sửa công thức đã công bố và chọn **Lưu nháp**, bản đang công bố vẫn được hiển thị và chọn trong C2. Chỉ khi công bố bản sửa thành công thì bộ chọn dùng bản mới. Các mục thực đơn đã lưu tiếp tục đọc phiên bản đã tham chiếu.
- 2026-11-30. Thành viên C giữ vai trò đặt chuẩn tích hợp và giao quyền chốt các công cụ, kiểu dữ liệu và hợp đồng kỹ thuật đang mở. Nhóm dùng các chuẩn dưới đây khi cung cấp adapter cho C và phát triển tính năng dùng chung.

## Phạm vi V1 thành viên C dự kiến ngày 2026-11-30

| Chức năng | Web | Android |
| --- | --- | --- |
| Quản lý công thức | Có | Không |
| Tạo thực đơn tuần | Có | Không |
| Gợi ý thực đơn | Có | Không |
| Điều chỉnh thực đơn | Có | Không |
| Xem thực đơn tuần | Có | Có |
| Xem danh sách mua sắm | Có | Có |
| Đánh dấu đã mua | Có | Có |

## Chuẩn kỹ thuật V1

Workspace dùng Node 24 LTS, pnpm `12.23.0`, ESM/TypeScript và lockfile chung. Backend dùng Express 5. Web dùng React 19, Vite và React Router. Android giữ Gradle. MySQL với InnoDB là chuẩn dev/test và demo; Compose dùng dòng 8.4 LTS. Mã hiện tại đã được kiểm chứng trên MySQL Community Server 8.0.46 sẵn có; không hỗ trợ MySQL 5.7 hoặc MariaDB thay thế tùy ý.

| Hạng mục | Chuẩn dùng chung |
| --- | --- |
| Quản lý package | `pnpm` cho các package TypeScript. |
| Truy cập MySQL | Knex.js `3.3.0` với `client: 'mysql2'`, driver `mysql2` `3.24.6` khai báo trực tiếp. V1 dùng query builder và Repository Pattern, không dùng ORM. [Cấu hình Knex](https://knexjs.org/guide/#configuration-options) |
| Kiến trúc | Modular Monolith kết hợp Layered Architecture. Mỗi mô-đun có controller, service và repository. Service điều phối nghiệp vụ và ranh giới giao dịch. Repository truy vấn và ánh xạ dữ liệu. |
| Pool và cấu hình | Một Knex instance mỗi tiến trình, pool do Knex quản lý. Kết nối dùng `utf8mb4`, session `utf8mb4_0900_as_cs`, timezone UTC, isolation `READ COMMITTED`, strict SQL mode. `DB_SSL=true` bắt buộc ở production và xác minh chứng chỉ; `DB_SSL_CA_FILE` nhận đường dẫn CA tùy chọn. [Hướng dẫn pool Knex](https://knexjs.org/guide/#pool), [MySQL2 SSL](https://sidorares.github.io/node-mysql2/docs/examples/connections/create-connection#createconnectionconfig--ssl) |
| Raw SQL và giao dịch | Truyền riêng giá trị bằng bindings, ví dụ `knex.raw('select ? as value', [value])`. Tên cột hoặc kiểu sắp xếp lấy từ danh sách cho phép. Mọi truy vấn thuộc một thao tác ghi nguyên tử dùng cùng `trx`. [Raw bindings](https://knexjs.org/guide/raw.html#raw-parameter-binding), [Knex transactions](https://knexjs.org/guide/transactions.html) |
| Migration và seed | Knex Migration quản lý thay đổi schema có phiên bản. Knex Seed nạp dữ liệu dev/test khi được gọi. Seed chạy lặp được vì `seed:run` mặc định thực thi lại toàn bộ seed trong cấu hình được chọn. F-GEN/F-INT hiện là fixture TypeScript và có thể cấp dữ liệu cho SQL seed khi có schema. [Knex migrations và seeds](https://knexjs.org/guide/migrations.html) |

### Cơ sở tương thích

- Node.js `24.21.0`, pnpm `12.23.0`, Knex `3.3.0` và MySQL2 `3.24.6` dùng lockfile chung. Driver giữ `DECIMAL` dưới dạng chuỗi, không bật `decimalNumbers`. DATE đọc thành `YYYY-MM-DD`; DATETIME(3) đọc UTC. [MySQL2 về decimal](https://sidorares.github.io/node-mysql2/docs/documentation)
- Các migration MySQL đặt `transaction: false` vì DDL gây implicit commit; rollback schema dùng hàm `down` có thứ tự FK. Giao dịch DML của nghiệp vụ vẫn nguyên tử trên InnoDB. Không dùng migration MySQL mới trên database SQL Server cũ. [MySQL implicit commit](https://dev.mysql.com/doc/refman/8.0/en/implicit-commit.html)
- Khóa đọc/ghi bằng `FOR SHARE`/`FOR UPDATE`; thứ tự plan → item/history → shopping giữ nguyên. Khóa idempotency được reserve bằng upsert không đổi payload, rồi đọc dưới khóa trong cùng transaction. Khi trùng tuần do hai request khác nhau, trả `409 WEEK_ALREADY_EXISTS`. Chỉ retry toàn bộ transaction khi MySQL trả `ER_LOCK_DEADLOCK`, tối đa 3 lần; không retry lỗi kết nối có kết quả ghi chưa chắc chắn.

## Hợp đồng tích hợp V1

- MySQL dùng database được chọn bởi `DB_NAME`, không có tiền tố `dbo`, và một chuỗi migration theo thứ tự phụ thuộc. ID liên mô-đun là UUID chuẩn dạng chuỗi chữ thường trong TypeScript/REST và `CHAR(36)` trong MySQL. Các bảng InnoDB dùng `utf8mb4_0900_as_cs`; A cung cấp `Users(id)` và B cung cấp `Foods(id)` cùng kiểu/charset/collation để thêm FK. Giữ đúng chữ hoa/thường tên bảng trên Linux. C sẽ thêm FK khi các migration nguồn được tích hợp, không tự sửa bảng A/B.
- Mọi lượng, dinh dưỡng và mục tiêu kcal mà adapter cấp cho C dùng chuỗi decimal dạng `"120.000000"` hoặc `null` nếu thiếu. Phần nguyên tối đa 12 chữ số, phần lẻ tối đa 6 chữ số. `DECIMAL(18,6)` lưu các kết quả làm tròn half-up, service C dùng `decimal.js`. ID và số decimal qua REST đều giữ dạng chuỗi. Revision là số nguyên dương.
- A sở hữu phiên theo thiết bị và gắn `{ userId }` vào `req.auth` sau khi xác thực. Web dùng cookie `HttpOnly`, `Secure`, `SameSite` với CSRF cho lệnh ghi. Android gửi token phiên qua `Authorization: Bearer`. C kiểm quyền sở hữu từ định danh đã xác thực.
- REST dùng `/api/v1`. Lỗi chung trả `code` và `message`, lỗi trường có `errors[]`, xung đột revision trả `currentRevision` khi người dùng có quyền. Create C1 dùng `requestId` UUID. Các thao tác cập nhật dùng `expectedRevision` hoặc revision cụ thể của tài nguyên theo đặc tả.
- Ngày nghiệp vụ là `YYYY-MM-DD` theo timezone hồ sơ, mặc định `Asia/Ho_Chi_Minh`. Timestamp kỹ thuật dùng UTC ISO 8601. Lịch C2 bắt đầu thứ Hai, có một kế hoạch trên mỗi tài khoản/tuần. Mặc định gợi ý sáng/trưa/tối theo 25/35/40 và cho thêm bữa phụ thủ công.
- B cung cấp `FoodCatalogReader` cho C1, gồm `get(userId, foodId, trx?)` và `search(userId, query, limit)`. Khi C1 ghi, `get` dùng transaction được truyền vào và khóa nguồn/quyền, gồm dinh dưỡng, quy đổi và nhãn, đến commit. Các adapter `GoalReader` và `MealReader` cho C2 theo hợp đồng TypeScript hiện có. `MealReader` trả dòng món đã xác nhận với `source` là `null` hoặc `{ planItemId, planRevision }`. C và B kiểm tra cùng nguồn kế hoạch trong giao dịch khi xác nhận nháp từ thực đơn. [Hợp đồng dữ liệu](SPEC_C_V2.md#26-hợp-đồng-tích-hợp-tối-thiểu-abcd)

### Hợp đồng C2 đã triển khai ở M3

- A cấp `GoalReader.timezoneFor(userId)` khi có timezone IANA trong hồ sơ. Nếu hồ sơ có thành phần cần tránh mà chưa đặt kcal, A vẫn trả `ActiveGoal` với `energyKcal: null`. `preferences` và `avoidedTags` dùng mã nhãn cùng miền với `FoodSnapshot.tags` của B, so sánh sau khi chuẩn hóa chữ hoa. Thành phần và nhãn để kiểm tra C2 lấy từ phiên bản công thức đã công bố.
- `activeAt` và `readConfirmed` nhận tham số `Knex.Transaction` tùy chọn. Khi được cung cấp, adapter truy vấn qua transaction đó và giữ dữ liệu liên quan đến khi ghi xong. B xác nhận nháp có nguồn C bằng `PlanService.readForDraft(userId, planItemId, expectedPlanRevision, trx)` trước khi khóa và ghi bảng của B. Nếu revision đã đổi, B yêu cầu người dùng lấy lại nguồn rồi xác nhận. Mỗi dòng bữa trả ID riêng để C đối chiếu, kể cả các dòng trong cùng bữa.
- C2 giữ một kế hoạch trên mỗi tài khoản/tuần. Cho lưu tuần chưa đủ bữa và tối đa 200 món đang hoạt động mỗi tuần. Lệnh tạo tuần và thêm món dùng `requestId`. Sửa/bỏ dùng `expectedPlanRevision`, với DELETE truyền trên query string. Món đã ghi ở B được giữ, còn món chưa ghi có thể đổi số phần trên chính phiên bản đã ghim nếu ràng buộc hiện tại vẫn hợp lệ.
- Gợi ý cả tuần áp dụng khi chưa có kế hoạch đã lưu. Với tuần đã lưu, gợi ý cho từng món chưa ghi hoặc ô bữa đang trống. Xác nhận gợi ý kiểm tra lại mục tiêu, bữa đã ghi, tập phiên bản công thức đang công bố, revision liên quan và phương án; từ 2026-12-01 phương án hợp lệ khi thuộc tập ứng viên tính lại (không gọi lại AI). Nếu đổi lựa chọn, lệnh lập tay vẫn kiểm tra quyền, ngày, khẩu phần và thành phần cần tránh.
- C3 dùng `WeeklyPlans.revision` làm phiên bản nguồn. Danh sách cũ có `sourceRevision` lệch `planRevision` sẽ được xem là cần làm mới tại M4. Luồng ghi C3 khóa thực đơn trước, rồi danh sách. D gọi `readPlan(userId, week, revision?)` để truy xuất phiên bản kế hoạch. Khi xem lịch sử, phiên bản ghim của món được phục dựng, còn mục tiêu và nhật ký khi đọc lấy từ A/B hiện hành.

## Còn lại khi tích hợp

1. A và B cung cấp adapter và migration thật theo hợp đồng V1. D tích hợp nguồn thực đơn/lịch sử ở M5.
2. Mốc demo, mẫu báo cáo trường, nguồn món mẫu thật và phạm vi lịch nhắc hoặc mở nháp B trên app sẽ cập nhật theo phân công.
