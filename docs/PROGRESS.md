# Tiến độ thực hiện

## Cập nhật 2026-12-12 · Kiểm tra trước khi đưa mã nguồn lên GitHub

- FastAPI có 32 kiểm thử đạt. Một kiểm thử tích hợp được bỏ qua vì cần cơ sở dữ liệu SQL Server đã chạy migration và được bật riêng cho kiểm thử. Hai kiểm thử xử lý liên kết Strava trên Expo đều đạt.

## Cập nhật 2026-12-12 · Rà lại biểu đồ tuần tự trong báo cáo

- Vẽ lại Hình 2.35, 2.59, 2.63 và 2.68 trong dự án Visual Paradigm dùng chung. Hình tra cứu thực phẩm dùng khẩu phần từ phản hồi tìm kiếm. Hình lập kế hoạch và buổi tập thể hiện vai trò của các hàm FastAPI và lớp `Db`. Hình camera theo luồng Expo Android, thu khung lặp vào phần xử lý tại thiết bị và chỉ gửi kết quả khi người dùng xác nhận hiệp.
- Kiểm tra ảnh xuất trước khi thay vào báo cáo Word, mở lại dự án Visual Paradigm có đủ 80 biểu đồ và xác nhận ảnh xuất lại khớp. Kết xuất lại báo cáo 98 trang, kiểm tra bốn hình và các trang diễn giải tiếp theo, đồng thời cập nhật 166 trường tham chiếu trang.

## Cập nhật 2026-12-12 · Thực nghiệm và hoàn thiện báo cáo NutriMate

- Chạy web và APK Expo SDK 54 trên Android Emulator API 37 với backend Express và bản sao MySQL 8.4.13 dành riêng cho thử nghiệm. Xác minh đăng nhập web/Android, mục tiêu lưu qua tải lại, nước ghi từ hai nền tảng (375 ml và 125 ml), bữa ăn tạo từ web hiển thị trên Android, thực đơn tuần dùng chung, trạng thái đã mua và hoàn tất buổi tập ở chế độ Thông thường. Kiểm tra được trang tổng quan quản trị.
- Thống kê trong phân hệ Vận động đọc được buổi đã hoàn tất trên web và Android. Tab Tiến độ chung của Expo vẫn hiện 0 trong cấu hình Express thử nghiệm; đã ghi nhận hiện tượng và cấu hình chạy trong báo cáo.
- FastAPI trả HTTP 200 tại `/healthz` và HTTP 503 tại `/api/v1/ready` do môi trường thiếu kết nối SQL Server. Lệnh `python -m pytest -q api` trong `backend` có 32 kiểm thử đạt và 1 kiểm thử tích hợp SQL Server bị bỏ qua. Chưa xác minh được luồng giao diện trên FastAPI với SQL Server.
- Hoàn thiện Chương 3, Kết luận và Tài liệu tham khảo trong báo cáo chính. Đưa ảnh chụp từ phiên chạy cục bộ vào mục 3.4 và bổ sung ba sơ đồ cấu trúc mã nguồn vào dự án Visual Paradigm dùng chung.

## Cập nhật 2026-12-12 · Hoàn thiện luồng chính trên FastAPI và Expo

- Nối luồng từ thực đơn sang bản nháp và nhật ký ăn uống trên Expo. Cho sửa bữa đã ghi, giữ riêng dữ liệu của thực đơn và giá trị dinh dưỡng của nguyên liệu đã chụp. Bản nháp từng xác nhận hiển thị đúng trạng thái nếu bữa đã bị xóa.
- FastAPI chia năng lượng còn lại của ngày cho các bữa đủ điều kiện. Expo hiển thị tổng theo ngày, gợi ý cho từng bữa, cho đổi món trước khi ghi và xem đóng góp nguyên liệu khi mua sắm.
- Tiến độ chung đọc cả buổi có hướng dẫn và nhật ký cũ. Web mở đúng chi tiết buổi tập từ báo cáo. Expo lưu hàng chờ offline theo tài khoản và máy chủ, thử đồng bộ khi có thể, hỗ trợ chỉnh kế hoạch trước hoặc sau khi bắt đầu, sửa số xác nhận từng hiệp và xem chi tiết tiến độ.
- Hộp thư Expo mở được phân hệ tương ứng từ chi tiết thông báo. Lượt này chỉ rà mã và cú pháp theo yêu cầu, chưa chạy ứng dụng, migration, bộ kiểm thử hay kiểm tra trên thiết bị.

## Cập nhật 2026-12-12 · Giao diện Android NutriMate

- Áp dụng giao diện sáng cho cả Core và Full. Đồng bộ nhận diện NutriMate, thẻ, nút, trường nhập, hộp thoại và bộ chọn ngày với web mobile. Khung chính có năm tab ở đáy, Tài khoản và Thông báo ở thanh trên. Nút Quay lại từ màn chi tiết đưa về mục liên quan.
- Tổ chức lại Hôm nay, tài khoản, Dinh dưỡng, thực đơn, mua sắm và Tiến độ theo nhóm thao tác. Đồng bộ giao diện Vận động, thực đơn dạng lịch, camera, đồng hồ và Health Connect. Thay đổi ở Android, dùng các hợp đồng API và schema hiện hành.
- Xác minh Core và Full Debug bằng `gradlew.bat :app:assembleCoreDebug :app:assembleFullDebug :app:testCoreDebugUnitTest :app:testFullDebugUnitTest`. Mỗi variant có 46 unit test đạt. Kiểm tra UI trên emulator API 37 bằng dữ liệu kiểm thử và ADB reverse, gồm đăng nhập, chuyển tab, ghi nước, mở danh sách mua sắm, hồ sơ, thông báo và quay lại từ màn con. Khi thiết bị bật giao diện tối ở chiều rộng 320 dp và cỡ chữ 1,3×, giao diện app vẫn sáng và có đủ năm mục điều hướng.
- Chạy `pnpm dev:product` dừng do thiếu `backend/.env` cho MySQL. Chưa nghiệm thu giao dịch với hệ thống thật, dữ liệu chéo Android/web hoặc camera, push và Health Connect trên thiết bị thật. Luồng đặt lại mật khẩu Android hiện nhận mã nhập tay. Web còn có luồng mở liên kết đặt lại. Việc bổ sung deep link Android để đối chiếu hành vi được để lại như hạng mục riêng.

## Cập nhật 2026-12-12 · Phạm vi phụ trách

Người dùng xác nhận phụ trách toàn bộ NutriMate (A–D) và phần tích hợp. Đã cập nhật hai tệp hướng dẫn agent, [ghi nhớ dự án](MEMORY.md), ngữ cảnh và nhật ký quyết định. Các trạng thái triển khai và kiểm chứng phía dưới thuộc các mốc đã ghi.

## Trạng thái bàn giao

| Mốc | Trạng thái hiện tại |
| --- | --- |
| M0 · Khảo sát | Hoàn tất đối chiếu repository, đặc tả và báo cáo nhóm. |
| M1 · Nền tảng | Workspace TypeScript, pnpm, React/Vite, Express đã chuyển sang MySQL/MySQL2 theo yêu cầu mới. Migration/seed và giao dịch đã kiểm chứng trên MySQL 8.0.46. |
| M2 · Công thức C1 | Web/API/repository và migration chạy trên MySQL; SQL suite xác minh dinh dưỡng, nháp/công bố/lưu trữ và phiên bản bất biến với adapter dev/test. |
| M3 · Thực đơn C2 | Web/API/MySQL đã kiểm thử lại, gồm revision/history, idempotency và cạnh tranh xác nhận B. Android giữ API hiện có; APK đã build/xác minh chữ ký ở lượt trước. |
| M4 · Mua sắm C3 | Đã sửa và kiểm tra runtime web/API/MySQL, bảo toàn snapshot archive; APK debug và 12 unit test Android đạt. Chưa chạy app trên thiết bị với phiên thật. |
| M5 · Tích hợp | Đã có composition C1–C3, reader B/D, CSRF/Bearer và FK opt-in. FoodReader.get(..., trx?) đã được người dùng xác nhận; kiểm tra khóa nguồn C1 qua fixture MySQL đạt. Chưa có adapter/migration/điểm gọi thật A/B/D. |
| M6 · Nghiệm thu | Đã lưu log tái hiện/sửa trước–sau, unit/SQL/UI/build và bàn giao. Chưa nghiệm thu toàn hệ thống tích hợp A/B/D thật. |

## Bản bàn giao hiện hành — 2026-11-30

> Đây là snapshot ưu tiên cho phiên Codex tiếp theo. Các nhật ký có ngày phía dưới giữ lại lịch sử; nếu chúng nói SQL Server còn là blocker thì thông tin đó đã cũ. Chuẩn hiện hành là MySQL theo [DECISIONS.md](DECISIONS.md), và phần kiểm thử MySQL cuối tài liệu là bằng chứng mới nhất.

> **Chỉ đạo hiện hành:** người dùng yêu cầu tái hiện runtime và sửa bug/xung đột, thay chỉ đạo bỏ test của lượt trước; đã xác nhận bổ sung FoodReader.get(..., trx?). Đã sửa các phát hiện và kiểm tra lại trên môi trường riêng. M5/M6 vẫn chưa thể được coi là tích hợp/nghiệm thu với module thật A/B/D.

> **Kết quả mới nhất:** R01–R11 đã được xử lý; build phát hiện thêm R12 (Gradle URI) và đã sửa. [CONSISTENCY_REVIEW.md](CONSISTENCY_REVIEW.md) có bảng đối chiếu trước/sau. Bằng chứng mới nằm ở [runtime-fixes-2026-11-30](evidence/runtime-fixes-2026-11-30/); các nhật ký SQL Server/bỏ test phía dưới là lịch sử.

### Chức năng đã hoàn thành

- **M1, workspace và nền tảng:** workspace pnpm cho React/Vite và Express/TypeScript; cấu hình Knex/MySQL, migration/seed, adapter dev/test và fixture tổng hợp.
- **M2, C1 công thức:** API/web tạo, tìm, xem, lưu nháp, công bố và lưu trữ công thức; tính dinh dưỡng phía backend, giữ snapshot/version và quyền sở hữu. Lưu nháp của bản sửa không thay bản công bố đang dùng.
- **M3, C2 thực đơn:** lập tay hoặc gợi ý rule-based cho tuần, preview rồi xác nhận, sửa/bỏ món theo revision, lịch sử và idempotency; có luồng nháp “Ghi đã ăn” cho adapter B.
- **M4, C3 mua sắm:** gộp nguyên liệu, refresh/revision, override, trạng thái/review và snapshot archive. Đã sửa query tuần mặc định, mất draft khi 422 và phản hồi mutation tuần cũ. Web/API/MySQL đã chạy hồi quy; Android đã build và chạy unit test, còn chờ thiết bị/phiên thật.
- Backend C1–C3 đã chuyển từ SQL Server sang MySQL. Ba migration gốc đã kiểm chứng khi chuyển nền tảng; migration 004 mới thêm snapshot archive và đã chạy up/down cùng SQL suite. Không có dữ liệu SQL Server cũ để xuất/nhập. REST decimal/UUID giữ dạng chuỗi, phản hồi mua sắm bổ sung archivedSnapshot nullable.

### File đã tạo hoặc chỉnh sửa

- **Workspace/vận hành:** `.gitignore`, `.node-version`, `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `compose.yaml`, `README.md`.
- **Backend:** `back_end/package.json`, `.env.example`, `.env.test.example`, `tsconfig.json`, `tsconfig.build.json`; `back_end/db/**`, `back_end/dev/**`, `back_end/scripts/**`, `back_end/src/**`, `back_end/test/**`. Điểm chính: `src/config.ts`, `src/db/transaction.ts`, `src/db/decimal-columns.ts`, `src/modules/recipes/**`, `src/modules/weekly-plans/**`, `src/modules/shopping/**`, `db/migrations/001_create_recipes.ts`, `002_create_weekly_plans.ts`, `003_create_shopping_lists.ts`.
- **Web:** `front_end/package.json`, `index.html`, `vite.config.ts`, `tsconfig.json`, `src/main.tsx`, `src/main.css`, `src/recipes/**`, `src/weekly-plans/**`, `src/shopping/**`.
- **Android:** `data/remote/weeklyplan/WeeklyPlanApi.kt`, `ui/weeklyplan/{WeeklyPlanFragment,WeeklyPlanViewModel}.kt`, `ui/shopping/{ShoppingListFragment,ShoppingListViewModel}.kt`, `ui/main/MainFragment.kt` dưới `Android/app/src/main/java/com/winnix/base/`; tài nguyên `res/layout/{fragment_main,fragment_weekly_plan,item_weekly_plan_day,fragment_shopping_list}.xml`, `res/navigation/nav_graph.xml`, `res/values/{weekly_plan_strings,shopping_strings}.xml`.
- **Tài liệu/bằng chứng:** `README.md`, `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SPEC_C_V2.md`, tài liệu này và `docs/evidence/mysql-2026-11-30/**`. Danh sách chi tiết theo milestone vẫn có trong các nhật ký bên dưới.

### Quyết định kỹ thuật mới đã xác nhận

- Ngày 2026-11-30, người dùng yêu cầu dùng **MySQL cho toàn bộ phần đang triển khai**. Chuẩn: MySQL/InnoDB, Knex `mysql2`, MySQL2 `3.24.6`, MySQL 8.x; Compose dùng dòng MySQL 8.4 LTS. Không dùng migration MySQL trên database SQL Server cũ.
- IDs liên mô-đun là UUID dạng chuỗi ở API và `CHAR(36)` ở DB; bảng C dùng `utf8mb4_0900_as_cs`, `DECIMAL(18,6)` được giữ dạng chuỗi, `DATE` là ngày nghiệp vụ và `DATETIME(3)` lưu UTC. Dữ liệu dinh dưỡng và mua sắm được tính ở backend.
- Production bắt buộc TLS và kiểm tra chứng chỉ/hostname. Transaction nghiệp vụ dùng InnoDB; chỉ retry deadlock `ER_LOCK_DEADLOCK`, tối đa ba lần. Migration DDL tắt transaction do MySQL implicit commit.
- Phạm vi sở hữu vẫn là C1–C3. Adapter A/B hiện chỉ dành cho dev/test; chưa tự tạo hoặc thay đổi nghiệp vụ/bảng của A/B/D. Hợp đồng tích hợp và chi tiết khóa nằm trong [DECISIONS.md](DECISIONS.md).

### Kiểm thử hiện hành sau sửa runtime

| Kiểm tra | Kết quả |
| --- | --- |
| Node 24.21.0 / pnpm 12.23.0: typecheck và build | Đạt backend/web; log `evidence/runtime-fixes-2026-11-30/typecheck-build.log`. |
| Unit backend | 20/20 đạt; `unit.log`. |
| SQL trên MySQL 8.0.46 riêng cổng 3308 | 8/8 test (gồm parent và 4 ca con hồi quy), 4 tệp SQL; `sql-all.log`. Hai dòng lỗi trigger cố ý thuộc ca rollback, không phải suite fail. |
| Chrome → API → MySQL thật | 6 nhóm đạt: route tài liệu, tuần mặc định, giữ draft 422, race refresh, race update, archive snapshot/UI 6 số lẻ. Chỉ trì hoãn response thật cho race; `ui-before.log`, `ui-after.log`, `shopping-after.png`. |
| Android JDK 17 / SDK 37 | AssembleDebug + testDebugUnitTest đạt, 12 test hiện có; APK qua chữ ký v2. Log `android-before.log`, `android-after.log`. Chưa có thiết bị trong adb. |

### Bằng chứng trước lượt sửa runtime (lịch sử)

| Lệnh/kiểm tra | Kết quả đã ghi nhận |
| --- | --- |
| `pnpm install --frozen-lockfile --store-dir .pnpm-store` | Cài theo lockfile đạt; policy kiểm chứng 160/160 package. Graph cài đặt không còn Tedious. |
| `pnpm -r run typecheck`; `pnpm -r run build` | Đạt cho backend và web. [Log](evidence/mysql-2026-11-30/typecheck-build.log). |
| `pnpm test` | **20/20 đạt.** [Log](evidence/mysql-2026-11-30/unit.log). |
| `pnpm test:sql` | **3/3 suite đạt trên MySQL Community Server 8.0.46 thật**, instance test riêng ở cổng 3307. Bao gồm C1, C2/C3, migration, decimal, seed, transaction và race. Hai dòng `Unhandled request error: Error` là trigger cố ý để xác nhận rollback/HTTP 500; suite vẫn đạt. [Log](evidence/mysql-2026-11-30/mysql-integration.log). |
| `pnpm db:setup:local`, `pnpm db:migrate` chạy hai lần, `pnpm db:seed:c2-demo` chạy hai lần | Đạt; migration lần hai không áp dụng thêm, seed lặp không nhân bản công thức demo. [Log migration lặp](evidence/mysql-2026-11-30/migration-repeat.log). |
| Chrome + Vite + API + MySQL, không intercept HTTP | **5 nhóm E2E đạt**: tạo tuần 21 món, refresh/override/đã mua, stale/review, viewport 390 px, cách ly hai tài khoản và tìm kiếm Unicode; không có lỗi runtime trình duyệt. [Log](evidence/mysql-2026-11-30/web-e2e.log), [ảnh](evidence/mysql-2026-11-30/shopping-mobile.png). |
| Android | Build APK và xác minh chữ ký v2 đã đạt ở lượt M4 trước; chưa có thiết bị/emulator nên chưa xác minh đăng nhập/phiên Bearer và API thật trên app. Không chạy lại APK trong lượt chuyển MySQL. |
| Compose/TLS production | Compose YAML đã parse; chưa chạy container do máy không có Docker. Cấu hình TLS có unit test nhưng chưa thử với chứng chỉ production thật. |
| Dọn kiểm chứng | Test DB đã rollback các bảng C; instance MySQL kiểm thử và API/Vite đã dừng. Service MySQL80 hiện có trên cổng 3306 không bị thay đổi. [Log](evidence/mysql-2026-11-30/environment-cleanup.log). |

### Lỗi chưa xử lý, giới hạn và blocker

- Các phát hiện R01–R12 đã được sửa/làm rõ và các ca thực chạy hiện hành đạt. Không tuyên bố không còn lỗi ngoài phạm vi các ca đã chạy. Archive cũ chưa có snapshot không thể phục dựng trạng thái mua đã mất.
- Chưa có adapter, middleware, migration nguồn thực tế của A/B và điểm gọi phía D trong checkout. C đã cung cấp reader/type PlanReadResult. FK C tới `Users(id)`/`Foods(id)` và kiểm thử với auth thật chỉ làm sau khi có migration/adapter của chủ sở hữu. Adapter A/B hiện là dev/test, không dùng làm production.
- Android chưa chạy trên thiết bị với phiên thật. Đã tìm và dùng SDK trong thư mục tạm, build bằng JDK 17, nhưng adb chưa có thiết bị. API URL vẫn mặc định mẫu; A chưa cấp login/restore/phiên thật để ghép với ApiSession.
- Chưa chạy Compose MySQL 8.4; DB đã xác minh là 8.0.46. Chưa xác minh TLS với chứng chỉ production. Chưa có quy trình/chạy chuyển dữ liệu từ SQL Server cũ sang MySQL; migration hiện tạo schema mới.
- Môi trường kiểm chứng dùng cấu hình tạm ngoài repo; `back_end/.env` và `.env.test` không được giữ trong repo. Khi chạy lại, tạo từ file `.example` với database test riêng và thông tin truy cập được cấp; không đưa secret vào Git/log.

### Công việc còn dang dở và nhiệm vụ phiên tiếp theo

1. **M4:** cung cấp HTTPS API URL và nối login/restore/logout của A với `ApiSession`; chạy app trên thiết bị khi có thiết bị/phiên thật. APK build mới đã đạt.
2. **M5:** A/B cung cấp triển khai `MemberCAdapters` và migration nguồn, D nhận `MemberCReaders` qua composition chung hoặc `connectMemberC`; đưa FK opt-in vào chuỗi migration chung sau đối soát dữ liệu. Xem `INTEGRATION_HANDOFF.md`.
3. **M6:** dùng tài liệu bàn giao và bằng chứng runtime mới; nghiệm thu tích hợp sau khi có module thật A/B/D. Giữ các ca hồi quy để chạy lại khi ghép nguồn thật.

**Bắt đầu phiên mới tại đây:** dùng snapshot này và `INTEGRATION_HANDOFF.md`. Yêu cầu runtime đã thay chỉ đạo bỏ test; các lỗi trong báo cáo rà soát đã được sửa/kiểm tra. Công việc còn lại là adapter/migration/phiên thật A/B/D, đặc biệt B phải tuân khóa nguồn qua trx của FoodReader; không dùng fixture production hoặc coi test adapter dev là nghiệm thu nguồn thật.

Thành viên C phụ trách C1–C3 và đã ủy quyền chốt các công cụ, kiểu dữ liệu và hợp đồng kỹ thuật còn mở. Đọc [AGENTS.md](../AGENTS.md), [ngữ cảnh dự án](PROJECT_CONTEXT.md), [quyết định V1](DECISIONS.md), [kế hoạch](IMPLEMENTATION_PLAN.md) và các mục C3 được dẫn trong phần bàn giao. Nhật ký M0–M2 bên dưới mô tả trạng thái tại thời điểm thực hiện.

**Chuẩn hiện hành từ yêu cầu mới ngày 2026-11-30: MySQL/InnoDB, Knex và MySQL2.** Các nhật ký SQL Server và log cũ bên dưới được giữ làm lịch sử kiểm chứng; không dùng để cấu hình hoặc đánh giá bản MySQL hiện tại.

## Mẫu cập nhật sau mỗi nhiệm vụ
- Ngày / nhiệm vụ / milestone:
- File thay đổi:
- Quyết định hoặc giả định mới:
- Lệnh đã chạy, kết quả thực tế:
- Blocker / rủi ro:
- Việc tiếp theo:

## 2026-11-30 — M0 · Khảo sát repository và bàn giao C1–C3

- Đã đọc `agent.md`, năm tệp Markdown bàn giao và đối chiếu hai PDF trong `docs/`. Repository hiện có `agent.md` viết thường. Không tìm thấy `AGENTS.md` ở thư mục dự án hoặc thư mục cha.
- `main` đang ở `4000aa2` và cùng commit với `origin/main` theo ref cục bộ. Trước khảo sát đã có thay đổi ở `agent.md`, `.vscode/` và `docs/`. `front_end/` và `back_end/` mỗi thư mục có một `readme.txt` rỗng. `Android/` có khung `BaseAndroid` với màn hình và API mẫu, Kotlin, Gradle, Hilt, Room, Retrofit và test mẫu. Chưa thấy React, Express, migration SQL Server hay hiện thực C1–C3 trong checkout. Tệp duy nhất sửa trong nhiệm vụ là `docs/PROGRESS.md`.
- Đã xác nhận từ `DECISIONS.md` phạm vi C1–C3 end-to-end, xây mới nghiệp vụ, stack React/Express/SQL Server và Android Kotlin cho app chung, gợi ý V1 theo quy tắc. Kiến trúc, schema, hợp đồng API và các tham số gợi ý chi tiết vẫn theo đề xuất trong đặc tả.
- Luồng nghiệp vụ để bảo toàn qua các mốc. C1 lưu phiên bản công thức và ảnh chụp định lượng/dinh dưỡng. C2 dùng phiên bản đó để tạo mục thực đơn, xem trước rồi xác nhận theo revision. B xác nhận bữa thực tế độc lập và trả dữ liệu đã ghi theo dòng món. C3 tính từ kế hoạch đã xác nhận, lưu lượng chỉnh riêng và đánh dấu xem lại khi nguồn hoặc lượng thay đổi.
- Rủi ro ưu tiên. A cần thống nhất auth, kiểu ID, timezone, mục tiêu hiệu lực và ý nghĩa dữ liệu cần tránh. B cần chốt danh mục và quyền đọc, quy đổi, độ đầy đủ của nhãn, liên kết `MealItem`–`PlanItem` và chính sách xác nhận đồng thời với đổi món. Bảng 2.31 của báo cáo nhóm minh họa một `planItemId` cho cả yêu cầu, còn mục 2.6.1 và báo cáo C v2 yêu cầu đối chiếu theo dòng khi một bữa có nhiều món. D cần chốt cách đọc kế hoạch hiện tại và lịch sử theo revision cho báo cáo.
- Điểm cần chốt nội bộ C. Khi sửa một công thức `ACTIVE` rồi lưu nháp, cần xác định bản đang công bố có tiếp tục xuất hiện trong bộ chọn hay không. B và C cần thống nhất đơn vị chuẩn ổn định theo từng thực phẩm để khóa gộp mua sắm nhất quán giữa các phiên bản công thức.
- Thứ tự bàn giao từng đề xuất ở M0, đã được thay bằng thứ tự tại `IMPLEMENTATION_PLAN.md`. M1 chốt quy ước repo, auth, ID, DB và hợp đồng A/B tối thiểu cho C1. M2 hoàn tất C1. M3 làm lịch tuần, lập tay, revision và lịch sử. M4 làm gợi ý theo quy tắc và kết nối nháp B. M5 làm C3 và kiểm thử hòa giải/refresh đồng thời. M6 tích hợp A/B/D và thu bằng chứng nghiệm thu. Phạm vi Android và lịch nhắc có thể xác nhận riêng với nhóm, không chặn C1 web.
- Kiểm chứng thực tế. Đã dùng `git status`, `git ls-files`, `rg --files`, `pdftotext` và `pdftoppm` để kiểm tra checkout và đối chiếu tài liệu. Đã kiểm tra số học fixture bằng Python `Decimal`: F-GEN có 21 mục, 1,5 phần/mục, 12.600 kcal/tuần và 3.150 g mỗi nguyên liệu. F-INT có 300 kcal đã ghi và lượng mua 3 → 4 quả khi đổi P2. Đây là kiểm tra dữ liệu thiết kế. Chưa có suite ứng dụng C để chạy và chưa kiểm chứng bản build Android.

## 2026-11-30 — M1 · Xác nhận phạm vi và chuẩn bị adapter phát triển

- Người dùng xác nhận đây là repository chung, web/backend dùng TypeScript và C phát triển với fixture khi A/B chưa có schema, API mẫu hoặc nhánh tích hợp. Phạm vi Android dự kiến của C gồm xem thực đơn tuần, xem danh sách mua sắm và đánh dấu đã mua. Web đảm nhiệm đủ bảy mục trong bảng tại `docs/DECISIONS.md`.
- `AGENTS.md` hiện là tệp chỉ dẫn tại root. Trạng thái xóa `agent.md` đã có trước khi bắt đầu nhiệm vụ này.
- Thêm `FoodReader` tại `back_end/src/modules/recipes/food-reader.ts` và `GoalReader`, `MealReader` tại `back_end/src/modules/weekly-plans/planning-readers.ts`. Đây là dạng dữ liệu nội bộ để C phát triển. Kiểu ID được truyền vào interface; giá trị thập phân dùng chuỗi và dữ liệu thiếu dùng `null`. Quy ước này chưa chốt kiểu SQL hay định dạng HTTP của nhóm.
- Thêm F-GEN và F-INT trong `back_end/test/fixtures/member-c.ts`, kèm ba ca kiểm tra ở `back_end/test/member-c-fixtures.test.ts`. Fixture sử dụng dữ liệu tổng hợp, nằm trong cây test và chưa được nối vào runtime Express.
- `node --test --test-isolation=none back_end/test/member-c-fixtures.test.ts` trên Node v24.21.0 chạy đạt 3/3 ca. Kiểm tra được mục tiêu theo ngày, dữ liệu và hệ số nguyên liệu, phạm vi tài khoản, cùng dữ liệu nguồn bữa trước/sau khi chỉnh khẩu phần. Chưa chạy kiểm tra kiểu bằng `tsc`, test API hoặc kết nối SQL Server.
- M1 còn mở ở cấu hình workspace, package manager, driver/ORM, runner migration/test và hợp đồng auth/ID thật. Hành vi giữ bản công bố khi có bản nháp chỉnh sửa cần xác nhận trước khi chốt vòng đời C1. Phần lịch và mua sắm Android sẽ dùng cùng API với web khi triển khai C2–C3.

## 2026-11-30 — M1 · Kiểm tra stack SQL Server đề xuất và cập nhật C1

- Cập nhật `docs/DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PROJECT_CONTEXT.md`, `docs/SPEC_C_V2.md` và tệp tiến độ này. Stack pnpm, Knex, Tedious, Repository Pattern và Modular Monolith kết hợp Layered Architecture đang chờ nhóm duyệt. Mã nguồn và cấu hình phụ thuộc trong repository không đổi trong lượt này.
- Người dùng xác nhận **Lưu nháp** khi đang sửa công thức đã công bố giữ bản công bố hiện tại trong bộ chọn C2. Bản mới dùng cho lần chọn tiếp theo sau khi công bố thành công. Các mục đã lưu giữ tham chiếu cũ. Thêm ca nghiệm thu C1-06 vào đặc tả.
- Kiểm tra tài liệu và mã nguồn chính thức của pnpm, Knex và Tedious. `corepack pnpm@12.23.0 install` cài được Knex `3.3.0` và Tedious `20.4.3` trong workspace tạm trên Node `24.21.0`. Smoke test chạy bằng Node xác nhận nạp driver qua dialect `mssql`, khởi tạo pool, chuyển cấu hình TLS, biên dịch SQL có bindings, biên dịch `DECIMAL(18,6)` và tạo mẫu migration/seed `.ts`. Kiểm tra cũng xác nhận dialect MSSQL từ chối `.onConflict()`.
- Chạy lại `node --test --test-isolation=none back_end/test/member-c-fixtures.test.ts`, đạt 3/3 ca. Đã kiểm tra liên kết Markdown nội bộ trong năm tài liệu cập nhật.
- Chưa có SQL Server thử nghiệm được chỉ định. Kết nối thật, truy vấn, commit/rollback, migration, seed và đọc/ghi `DECIMAL` qua driver cần chạy trên môi trường mục tiêu. Danh sách quyết định cần chốt và các bước nghiệm thu nằm trong `docs/IMPLEMENTATION_PLAN.md`.

## 2026-11-30 — M1 · Đề xuất cấu hình thực tế cho đồ án

- Phương án đưa ra để nhóm duyệt. Dùng Node 24 LTS và bộ pnpm/Knex/Tedious đã thử ở mốc trước làm điểm xuất phát. Một pnpm workspace ở root giữ `front_end/` và `back_end/`. Web dùng React 19, Vite và TypeScript. Backend dùng Express 5, TypeScript ESM `NodeNext`, `tsc` và `node:test`. Knex chạy migration/seed từ một cây JavaScript đã biên dịch. Android chạy Gradle riêng.
- Đề xuất SQL Server 2022 Developer cho dev/test và demo. Dùng Docker Compose trên máy x86-64 hoặc một máy chủ x86-64 có database riêng cho từng môi trường/người dùng. Thử một pool Knex với `min: 0, max: 5`, cấu hình qua biến môi trường và xác thực chứng chỉ khi kết nối máy chủ. Một thư mục migration theo thứ tự phụ thuộc và seed có thể chạy lặp trên dữ liệu thử.
- Đề xuất dữ liệu và tích hợp. Dùng schema `dbo`, UUID dạng chuỗi trên REST và `UNIQUEIDENTIFIER` trong SQL Server nếu A/B thống nhất. Dùng `DECIMAL(18,6)` và chuỗi thập phân ở biên repository/API, `DATE` theo lịch người dùng, timestamp UTC. REST dùng `/api/v1`, mã lỗi có cấu trúc và revision khi sửa. A sở hữu phiên SQL theo thiết bị và cung cấp `req.auth.userId` cho mô-đun. B cung cấp tra cứu nguyên liệu và dòng bữa xác nhận có tham chiếu phiên bản kế hoạch.
- Chạy lại `node --test --test-isolation=none back_end/test/member-c-fixtures.test.ts`, đạt 3/3 ca. Trong workspace tạm, Knex CLI nạp được `knexfile.js` dạng ESM và tạo mẫu qua `migrate:make` và `seed:make`. Chưa chạy trên SQL Server thật. Chỉ thay đổi `docs/PROGRESS.md` trong repository ở lượt này. Các đề xuất chưa được chuyển thành quyết định chung.

## 2026-11-30 — M1 · Triển khai nền tảng workspace

- Triển khai trong checkout cục bộ theo yêu cầu của thành viên C. `package.json`, `pnpm-workspace.yaml` và `pnpm-lock.yaml` quản lý hai package TypeScript. Tạo web React/Vite và API Express. Vite proxy `/api` tới backend và trang web hiển thị trạng thái API/SQL Server. Android tiếp tục dùng workspace Gradle của dự án.
- `back_end/src/config.ts` kiểm tra cấu hình môi trường và thiết lập pool Knex/Tedious. `compose.yaml` dùng image SQL Server 2022 Developer đã ghim theo digest. `back_end/db/` có lệnh chuẩn bị database dev/test, runner migration và seed. `back_end/test/sql/` có migration/seed kiểm thử độc lập với schema A/B. Cấu hình mẫu và hướng dẫn vận hành ở `README.md` và `back_end/.env*.example`.
- Đã chạy kiểm tra từ lockfile bằng `pnpm install --offline --frozen-lockfile`. `pnpm typecheck`, `pnpm build` đều đạt ở cả hai package. `pnpm test` đạt 5/5 ca. Kiểm tra thấy build backend chỉ chứa `src/` và `db/`, fixture A/B nằm trong cây test.
- Kiểm chứng trên SQL Server 2022 Developer `16.0.4325.4` từ đúng digest trong `compose.yaml`, chạy tạm qua Bubblewrap trên x86-64 vì máy không có Docker Compose. YAML đã được kiểm tra cú pháp. SQL Server, API và web thử nghiệm đã dừng sau kiểm chứng.
- Script chuẩn bị DB tạo được `NutriMateDev` và `NutriMateTest`. `pnpm db:migrate` và `pnpm db:seed` chạy thành công với cấu hình app. Ở M1 các thư mục migration/seed nghiệp vụ chưa có tệp. `pnpm test:sql` chạy thành công hai lần liên tiếp trên DB riêng, bao gồm truy vấn có binding, migration lên/xuống, seed hai lần, commit/rollback nhiều lệnh và đọc ghi chính xác `999999999999.999999`.
- `pnpm dev` khởi động cả web lẫn API. Đã gọi `/api/v1/ready` qua proxy Vite và nhận `200`. Khi dừng SQL Server, API readiness trả `503`, liveness vẫn trả `200`.
- Nền tảng M1 đã kiểm chứng cục bộ. Nhóm cần xác nhận áp dụng chung và chốt hợp đồng auth, kiểu ID cùng bảng `Users`/`Foods` trước khi gắn khóa ngoại và tích hợp dữ liệu thật. M2 sẽ triển khai nghiệp vụ C1.

## 2026-11-30 — M2 · Hoàn thành công thức món ăn C1

- Thành viên C đặt chuẩn tích hợp và giao quyền quyết định phần kỹ thuật còn mở. Chốt Node 24, pnpm, React/Vite, Express, Knex/Tedious, schema `dbo`, UUID dạng chuỗi, decimal dạng chuỗi, `/api/v1`, `req.auth.userId` và các reader A/B. Cập nhật `AGENTS.md`, `DECISIONS.md`, `PROJECT_CONTEXT.md`, `IMPLEMENTATION_PLAN.md`, `SPEC_C_V2.md` và hướng dẫn tại `README.md`.
- Migration C1 tạo `Recipes`, `RecipeVersions`, `RecipeIngredients` và `RecipeCreateRequests`. API có tra cứu danh mục, danh sách, chi tiết, lịch sử phiên bản, preview, tạo, lưu nháp, công bố và lưu trữ. Knex ghi và đọc decimal tường minh. Version và snapshot bất biến. Khi lưu nháp, `publishedVersionId` giữ nguyên. Ghi chính thức kiểm quyền, revision và requestId, rồi cập nhật trong giao dịch.
- React có danh sách tìm kiếm/lọc/phân trang, trang chi tiết và phiên bản, biểu mẫu chọn nguyên liệu và bảng dinh dưỡng. Adapter và phiên demo nằm trong `back_end/dev/`, chạy trên loopback. `pnpm db:seed:c1-demo` nạp hai công thức mẫu, đã kiểm tra chạy lặp.
- `pnpm typecheck`, `pnpm build` đạt cho cả hai package. `pnpm test` đạt 7/7. Trên SQL Server 2022 Developer thật, bộ tích hợp M1 và C1 đạt 2/2. C1 kiểm được lỗi trường, ngăn đọc/sửa chéo tài khoản, replay đồng thời cùng requestId, từ chối preview cũ, hai lần sửa cùng revision, bảo toàn bản công bố và lịch sử khi lưu trữ, cùng migration/rollback.
- Chromium chạy thành công từ Vite qua API và SQL Server cho luồng đăng nhập demo, xem mẫu, tìm nguyên liệu, tạo, preview, công bố, lưu nháp, công bố lại, lưu trữ và đổi tài khoản. Đã kiểm tra trang chi tiết ở 390 px. Trong lúc thử đã sửa cấu hình `UNIQUE` thành constraint để SQL Server chấp nhận FK kết hợp. Bỏ Node `--watch` ở lệnh backend dev sau khi kiểm tra thấy watcher lỗi lúc dừng tiến trình. Vite vẫn tải lại web khi sửa giao diện.
- Mốc tiếp theo là M3 gồm toàn bộ C2. A/B triển khai adapter thật theo chuẩn đã chốt. FK tới `dbo.Users(id)` và `dbo.Foods(id)` nằm ở đợt tích hợp khi có migration nguồn. M2 chỉ tạo bảng thuộc C.

## 2026-11-30 — M3 · Thực đơn tuần C2

### Chức năng đã hoàn thành

- Web `/weekly-plans` có lịch bảy ngày, lập tay, gợi ý cả tuần theo mục tiêu, xem tổng dự kiến, thêm/đổi/bỏ món, chỉnh khẩu phần, xem lịch sử theo revision và mở bản nháp nhật ký B. Lịch chuyển sang bố cục theo ngày trên màn hình nhỏ.
- Android có màn hình chỉ đọc. `WeeklyPlanApi` dùng Retrofit chung để gọi `GET /api/v1/weekly-plans` và hiển thị ngày, bữa, khẩu phần và tổng dinh dưỡng.
- SQL Server lưu `WeeklyPlans`, `PlanItems`, `PlanItemHistory` và `PlanRequests`. C2 cung cấp `PlanService.readForDraft` cho B và `readPlan` cho D. Phiên, mục tiêu, nháp và bữa xác nhận demo chạy bằng adapter dev. Thực đơn demo được lưu trong SQL Server.
- Đã đối chiếu mục 6–8, 12, 14–17 và 24–29 trong đặc tả với sơ đồ tuần tự C.3, ERD C.9 và Bảng 2.33 trong hai PDF.

### Các file đã tạo hoặc chỉnh sửa ở M3

| Khu vực | Tạo mới | Chỉnh sửa |
| --- | --- | --- |
| SQL và backend | `back_end/db/migrations/002_create_weekly_plans.ts`, `back_end/src/db/decimal-columns.ts`. Trong `back_end/src/modules/weekly-plans/`: `planning-input.ts`, `planning-rules.ts`, `plan-repository.ts`, `plan-service.ts`, `plan-controller.ts`. | `back_end/src/modules/weekly-plans/planning-readers.ts`. Trong `back_end/src/modules/recipes/`: `recipe-input.ts`, `recipe-repository.ts`. |
| Demo | `back_end/dev/plan-fixtures.ts` | `back_end/dev/recipe-api.ts`, `back_end/dev/seed.ts`, `back_end/dev/seed-recipes.ts`, `package.json`, `back_end/package.json`. |
| Web | Trong `front_end/src/weekly-plans/`: `weekly-plans-page.tsx`, `item-editor.tsx`, `types.ts`, `demo-meal-draft.tsx`. | `front_end/src/main.tsx`, `front_end/src/main.css`, `front_end/src/recipes/shared.tsx`. |
| Android Kotlin | Dưới `Android/app/src/main/java/com/winnix/base/`: `data/remote/weeklyplan/WeeklyPlanApi.kt`, `ui/weeklyplan/WeeklyPlanFragment.kt`, `ui/weeklyplan/WeeklyPlanViewModel.kt`. | `Android/app/src/main/java/com/winnix/base/ui/main/MainFragment.kt`. |
| Tài nguyên Android | Dưới `Android/app/src/main/res/`: `layout/fragment_weekly_plan.xml`, `layout/item_weekly_plan_day.xml`, `values/weekly_plan_strings.xml`. | `Android/app/src/main/res/layout/fragment_main.xml`, `Android/app/src/main/res/navigation/nav_graph.xml`. |
| Kiểm thử và tài liệu | `back_end/test/planning-rules.test.ts`, `back_end/test/sql/weekly-plans.test.ts`. | `README.md`, `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/SPEC_C_V2.md`, `docs/PROGRESS.md`. |

### Quyết định kỹ thuật mới

- Giữ một kế hoạch mỗi tài khoản mỗi tuần, từ thứ Hai đến Chủ nhật theo timezone hồ sơ. Cho lưu tuần chưa đủ bữa, tối đa 200 món đang hoạt động. Giữ ID món và `recipeVersionId` khi xem lại lịch sử. Mục tiêu và nhật ký vẫn đọc từ A/B hiện hành khi xem revision cũ.
- Giữ các quy ước V1 dùng cho M4. REST dưới `/api/v1`, lấy chủ sở hữu từ `req.auth.userId`, UUID chữ thường và giá trị decimal dạng chuỗi. SQL Server dùng `dbo`, `DATE` cho ngày nghiệp vụ và `DECIMAL(18,6)` cho định lượng. Dùng `decimal.js` và làm tròn half-up ở ngưỡng lưu.
- Tạo tuần và thêm món chống lặp bằng `requestId` trong cùng giao dịch ghi. Sửa/bỏ dùng `expectedPlanRevision`. Các luồng ghi khóa kế hoạch trước, kiểm phiên bản rồi ghi lịch sử và tăng revision. Gợi ý kiểm lại `sourceToken` khi xác nhận.
- Ngân sách điều chỉnh bằng mục tiêu ngày trừ kcal bữa đã xác nhận và kcal các món dự kiến chưa ghi còn giữ. C2 đối chiếu từng dòng món B. Món đã ghi giữ nguyên trong kế hoạch. Lập tay vẫn khả dụng khi thiếu mục tiêu.
- Khi B xác nhận nháp, gọi `PlanService.readForDraft(userId, planItemId, expectedPlanRevision, trx)` trước khi khóa và ghi bảng B. D đọc tuần theo `readPlan(userId, week, revision?)`. C3 so `ShoppingLists.sourceRevision` với `WeeklyPlans.revision` để xác định cần làm mới. Chi tiết tại [hợp đồng C2](DECISIONS.md#hợp-đồng-c2-đã-triển-khai-ở-m3).

### Kết quả kiểm thử thực tế

| Kiểm tra | Kết quả |
| --- | --- |
| `pnpm typecheck`, `pnpm build` | Đạt cả backend và web tại M3. |
| `pnpm test` | 11/11. F-GEN sinh 21 món, 1,5 phần mỗi món và 12.600 kcal dự kiến cả tuần. |
| Tích hợp HTTP trên SQL Server 2022 Developer `16.0.4325.4` | 3/3 trên database test riêng. Có migration/rollback, thay mục tiêu giữa tuần, thành phần cần tránh, hai lệnh sửa đồng thời, replay, gợi ý cũ trả `409`, nháp B và cạnh tranh xác nhận B với sửa C. Ca rollback chủ động gây lỗi giữa giao dịch. |
| Chromium qua Vite, API và SQL Server | Đạt luồng C1 và C2, gồm xem trước rồi lưu, gợi ý/hủy/điều chỉnh, nháp B với khẩu phần thực tế khác, lịch sử, xung đột revision, bỏ món, lập tay, hai tài khoản và giao diện ở 390 px. Seed `pnpm db:seed:c2-demo` chạy lặp thành công. |
| Android `bash ./gradlew :app:assembleDebug` | Đạt với JDK 17 và SDK Platform 37.0. `apksigner verify` xác minh chữ ký APK trong `Android/app/build/outputs/apk/debug/`. Đây là kiểm tra build và đóng gói. |

Môi trường SQL Server thử nghiệm dùng image đã ghim trong `compose.yaml`, chạy tạm trên loopback. Web, API và SQL Server tạm đã dừng sau khi kiểm thử. Cấu hình `back_end/.env.test` theo mẫu để chạy `pnpm test:sql` trên database test riêng. [Hướng dẫn kiểm thử](../README.md#kiểm-tra)

Lượt bàn giao ngày 2026-11-30 đã chạy lại kiểm tra kiểu và 11/11 ca của `pnpm test` trên Node `24.21.0`. Số liệu build, Chromium, SQL Server và APK trong bảng là kết quả đã ghi nhận ở lượt triển khai M3. Lượt bàn giao cập nhật `docs/PROGRESS.md`.

### Lỗi chưa xử lý và giới hạn kiểm chứng

- Chưa phát hiện lỗi chức năng C2 còn mở trong các ca M3 đã chạy. Android còn thiếu bằng chứng chạy trên thiết bị với phiên Bearer và API thật. Gradle báo cảnh báo deprecation của cấu hình sẵn có nhưng đã tạo APK thành công.
- Sandbox của lượt bàn giao chặn ghi cache Corepack mặc định bằng lỗi `EROFS`. Đã chạy lại thành công với `COREPACK_HOME=/tmp/nutrimate-stack.bjbfffW8/corepack`. Nếu cache tạm đã hết vòng đời, dùng một thư mục có quyền ghi cho Corepack và cài pnpm theo phiên bản ghim trong `package.json`.

### Công việc còn dang dở

- M4 đã có hiện thực C3; typecheck/build/unit test và APK build/signature verification đạt. Còn thiếu SQL Server integration và API/UI end-to-end; APK chưa chạy trên thiết bị. Chi tiết và bước tiếp theo ở nhật ký M4 phía dưới.
- M5 cần nối middleware của A, `FoodCatalogReader`, `GoalReader`, `MealReader`, `MealDraftWriter`, khóa ngoại tới `dbo.Users(id)` và `dbo.Foods(id)` khi có migration nguồn, nguồn đọc cho D và phiên thật trên Android. Entrypoint production hiện khởi động với health/readiness. Router C1/C2 được gắn trong composition dev. Fixture nằm trong `back_end/dev/`.
- M6 cần chạy nghiệm thu sau khi tích hợp, lưu kết quả và ảnh màn hình, cập nhật báo cáo. Phạm vi V1 vẫn dùng gợi ý theo quy tắc.

## 2026-11-30 — M4 · Triển khai C3 mua sắm

### Đã triển khai

- Thêm migration `003_create_shopping_lists.ts` cho `ShoppingLists` và `ShoppingItems`. Lưu `computedQty`, `overrideQty`, lượng trước khi đổi, trạng thái, fingerprint và JSON đóng góp theo từng món. Không tạo FK sang `dbo.Foods` vì migration B chưa có trong checkout; quyền đọc vẫn qua chủ sở hữu của `WeeklyPlan`.
- Thêm `ShoppingService`: đọc và báo `STALE` khi revision nguồn lệch; refresh khóa kế hoạch rồi danh sách, đọc `PlanItems` và snapshot `RecipeVersions` đã ghim, tính bằng decimal, gộp theo `foodId` và đơn vị chuẩn, giữ đơn vị gốc khi thiếu hệ số. Fingerprint chỉ phụ thuộc các đóng góp của dòng. Refresh không tăng revision khi dữ liệu đã đồng bộ và không đổi; thay đổi nguồn/lượng chuyển dòng sang `NEEDS_REVIEW`; dòng hết nhu cầu thành `ARCHIVED`.
- Nối ba route C3 trong router C2 và composition dev. Lệnh chỉnh lượng/trạng thái kiểm chủ sở hữu, revision list, trạng thái đồng bộ và không cho sửa dòng archived. Cập nhật `expectedListRevision` sau mỗi lần ghi.
- Thêm trang web `/shopping`, truy vết từng món, lọc trạng thái, chỉnh hoặc xóa override, đánh dấu mua và khóa thao tác khi `STALE`. Có liên kết từ tuần hiện hành sang danh sách của tuần đó.
- Thêm API/DTO và màn Android để xem danh sách, làm mới từ thực đơn và đánh dấu/bỏ đánh dấu đã mua. Android chỉ cho thao tác khi list đồng bộ.
- Thêm test số học F-GEN, F-INT và tách đơn vị; mở rộng SQL integration C2 để kiểm trạng thái stale, giữ override, hòa giải `NEEDS_REVIEW`, đóng góp và cách ly người dùng.

### Kiểm tra đã thực hiện trong lượt này

| Lệnh | Kết quả thực tế |
| --- | --- |
| `git diff --check` | Đạt; Git chỉ cảnh báo line ending CRLF của một số tệp Android đã có thay đổi từ trước. |
| `node --check` trên các tệp backend/test TypeScript mới và đã sửa | Đạt kiểm tra cú pháp cho migration, service, route và test. |
| PowerShell `[xml]` trên navigation/layout/strings Android liên quan | Đạt phân tích cú pháp XML. |
| `pnpm install --frozen-lockfile --trust-lockfile --store-dir .pnpm-store` | Đạt với pnpm 12.23.0; cài dependency theo lockfile. Runtime hiện là Node 26.13.1, repo yêu cầu Node 24.x. |
| `pnpm typecheck` | Đạt backend và web sau khi sửa TS1294 ở constructor `ShoppingService`. |
| `pnpm build` | Đạt backend và web; Vite 8.4.0 tạo bundle production. |
| `pnpm test` | Đạt 14/14, gồm F-GEN/F-INT và tách đơn vị C3. |
| `pnpm test:sql` | Không đạt 0/3: không có `back_end/.env.test`, thiếu `DB_HOST`; không có Docker/Podman/SQL Server cục bộ và 127.0.0.1:1433 không lắng nghe. Không có database test riêng để chạy integration. |
| Android `:app:assembleDebug` qua Gradle Wrapper 9.8.2 | Lần đầu chưa build được do thiếu SDK. Đã cài SDK Platform 37.0/Build Tools trong thư mục tạm và build thành công từ bản sao mã nguồn ASCII bằng Java 25; APK debug được `apksigner verify` xác nhận dùng APK Signature Scheme v2. Chưa có xác minh chạy trên thiết bị. |
| Lệnh lint | Workspace chưa khai báo script lint. |

### File tạo/chỉnh sửa thuộc phần M4

- Backend: `back_end/db/migrations/003_create_shopping_lists.ts`; `back_end/src/modules/shopping/shopping-rules.ts`; `back_end/src/modules/shopping/shopping-service.ts`; `back_end/src/modules/weekly-plans/plan-controller.ts`; `back_end/dev/recipe-api.ts`; `back_end/test/shopping-rules.test.ts`; `back_end/test/sql/weekly-plans.test.ts`.
- Web: `front_end/src/shopping/shopping-page.tsx`; `front_end/src/main.tsx`; `front_end/src/main.css`; `front_end/src/weekly-plans/weekly-plans-page.tsx`.
- Android: `Android/app/src/main/java/com/winnix/base/data/remote/weeklyplan/WeeklyPlanApi.kt`; `Android/app/src/main/java/com/winnix/base/ui/shopping/ShoppingListFragment.kt`; `Android/app/src/main/java/com/winnix/base/ui/shopping/ShoppingListViewModel.kt`; `Android/app/src/main/java/com/winnix/base/ui/weeklyplan/WeeklyPlanFragment.kt`; `Android/app/src/main/java/com/winnix/base/ui/weeklyplan/WeeklyPlanViewModel.kt`; `Android/app/src/main/java/com/winnix/base/ui/main/MainFragment.kt`; `Android/app/src/main/res/layout/fragment_shopping_list.xml`; `Android/app/src/main/res/layout/fragment_weekly_plan.xml`; `Android/app/src/main/res/layout/item_weekly_plan_day.xml`; `Android/app/src/main/res/layout/fragment_main.xml`; `Android/app/src/main/res/navigation/nav_graph.xml`; `Android/app/src/main/res/values/shopping_strings.xml`; `Android/app/src/main/res/values/weekly_plan_strings.xml`.
- Hỗ trợ môi trường/tài liệu: `.gitignore` (loại `.gradle/` và `.pnpm-store/` khỏi Git); `docs/PROGRESS.md`. Android SDK, APK và Gradle cache dùng khi kiểm tra nằm trong thư mục tạm ngoài repository.

### Quyết định kỹ thuật mới

- Không có quyết định nhóm mới được xác nhận trong M4; không cập nhật `docs/DECISIONS.md`.
- Lựa chọn triển khai M4 theo hợp đồng hiện có: danh sách mua dùng `WeeklyPlans.revision` làm `sourceRevision`; refresh khóa kế hoạch trước rồi danh sách; lượng tính và override lưu riêng; chỉ gộp cùng `foodId` khi đơn vị có thể quy đổi; thiếu conversion giữ đơn vị riêng; thay đổi đóng góp chuyển dòng sang `NEEDS_REVIEW`. Migration chưa thêm FK tới `dbo.Foods`, vì migration B không có trong checkout. Đây là lựa chọn triển khai có giới hạn hiện tại, không phải thay đổi hợp đồng nhóm.
- Để vượt hạn chế đường dẫn Unicode/SDK trên máy, Android build chạy trên bản sao tạm của source tree; không thay đổi thiết lập build trong repo vì lý do môi trường này.

### Kết quả kiểm thử thực tế

| Lệnh/kiểm tra | Kết quả |
| --- | --- |
| `pnpm typecheck` | Đạt cho backend và web. |
| `pnpm build` | Đạt cho backend và web; Vite tạo production bundle. |
| `pnpm test` | Đạt 14/14 unit test, gồm F-GEN, F-INT và đơn vị C3. |
| `pnpm test:sql` | 0/3 chạy được. Cả ba test dừng ở bước đọc config do thiếu `DB_HOST` (`back_end/.env.test` không tồn tại); chưa chạy assertion/migration trên SQL Server. Máy không có SQL Server service, Docker/Podman, WSL hoặc listener `127.0.0.1:1433`. Đây là thiếu môi trường, chưa xác định là lỗi assertion của test. |
| Android `:app:assembleDebug` (Gradle Wrapper 9.8.2) | `BUILD SUCCESSFUL`; SDK Platform 37.0. APK debug trong thư mục tạm được `apksigner verify --verbose` xác minh: 1 signer, APK Signature Scheme v2. Dùng Java `25.0.5.1`, chưa dùng đúng JDK 17 và chưa cài/chạy APK trên thiết bị/emulator. |
| `git diff --check` | Đạt; có cảnh báo Git về LF/CRLF trên ba tệp Android đã sửa (`MainFragment.kt`, `fragment_main.xml`, `nav_graph.xml`). |
| Lint | Chưa chạy: workspace không khai báo script lint. |

Các lệnh pnpm chạy với Node `26.13.1`; `package.json` yêu cầu Node `24.x`, pnpm phát cảnh báo unsupported engine. Trước đây `node --check` với các tệp backend/test liên quan và PowerShell XML parse các tài nguyên Android đều đạt.

### Lỗi chưa xử lý và blocker

- Chưa có SQL Server 2022 Developer cùng database test riêng `NutriMateTest`; không thể xác minh migration C3, rollback/concurrency và các ca SQL integration. Không tạo `.env.test` giả và không dùng DB development/production thay cho DB test.
- Chưa chạy API/UI end-to-end cho luồng mua sắm trên SQL Server; UI acceptance của M4 vì vậy chưa được xác nhận đầy đủ.
- APK đã build nhưng chưa có bằng chứng chạy trên thiết bị/emulator. Build được xác minh với Java 25 thay vì JDK 17; cần lặp lại bằng toolchain dự án nếu môi trường kế tiếp có sẵn.
- Mismatch Node 26/24 là cảnh báo môi trường; typecheck/build/unit test vẫn đạt trên Node 26, nhưng nên lặp lại trên Node 24.

### Công việc còn dang dở và nhiệm vụ phiên tiếp theo

1. Giữ phạm vi tại M4. Kiểm tra trạng thái repo và tài liệu; không xóa/ghi đè các thay đổi đang có. Khi mở phiên mới, đọc phần bàn giao này cùng `AGENTS.md`, `docs/PROJECT_CONTEXT.md`, `docs/DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md` và các mục C3/acceptance 20–21, 23–29 trong `docs/SPEC_C_V2.md`.
2. Chuẩn bị SQL Server 2022 Developer và database riêng, sạch `NutriMateTest`; tạo `back_end/.env.test` cục bộ theo `back_end/.env.test.example` (file này bị ignore, không commit secret), rồi chạy `pnpm test:sql`. Ghi kết quả migration, test và cleanup thật vào đây.
3. Nếu SQL suite đạt, chạy API/UI end-to-end trên DB test, đặc biệt refresh, giữ override/PURCHASED khi nguồn không đổi, `NEEDS_REVIEW` khi nguồn đổi, `STALE`/revision race và cách ly hai người dùng. Chạy APK trên emulator/thiết bị nếu có; dùng Node 24 và JDK 17 nếu môi trường hỗ trợ.
4. Sửa lỗi phát hiện, chạy lại typecheck/build/unit/SQL test và `git diff --check`; cập nhật trạng thái M4 theo bằng chứng. Nếu vẫn không thể có SQL Server hoặc môi trường thiết bị, giữ trạng thái M4 chưa nghiệm thu và báo blocker cụ thể.
5. Người dùng đã chỉ đạo mới nhất: hoàn thành M4 thì dừng, **không làm M5**. Vì vậy dù M4 đạt sau này, không bắt đầu M5 nếu chưa có chỉ đạo mới.

Tại thời điểm bàn giao, M4 có hiện thực C3 và các kiểm tra typecheck/build/unit/APK đạt nhưng **chưa hoàn tất nghiệm thu** do blocker SQL/API/UI nêu trên. M5 chưa bắt đầu. Worktree còn các thay đổi/untracked khác ngoài danh sách M4 (bao gồm `agent.md` bị xóa và các tệp của workspace); phiên tiếp theo phải giữ nguyên, rà lại `git status` trước khi sửa.

## 2026-11-30 — M4 · Tiếp tục kiểm chứng và sửa lỗi C3

### Phạm vi và thay đổi

- Đã đọc `AGENTS.md`, bốn tài liệu ngữ cảnh, các mục C3 và acceptance trong `SPEC_C_V2.md`; kiểm tra cấu trúc repo và Git trước khi sửa. Giữ các thay đổi có sẵn, gồm trạng thái xóa `agent.md`. Tiếp tục M4, không bắt đầu M5, không thay đổi hợp đồng A/B/D hoặc `DECISIONS.md`.
- Tái hiện lỗi làm tròn: ba đóng góp `1 / 3` trước đây cho tổng `0.999999`. Tách `deriveShoppingGroups` và `reconcileShoppingItem` thành hàm thuần mà `ShoppingService` dùng trực tiếp. Cộng bằng decimal trước khi làm tròn tổng về 6 chữ số; ca này hiện trả `1.000000`. Giữ số lượng đóng góp hiển thị ở scale 6, nên tổng các số đã làm tròn để hiển thị có thể lệch tổng được tính chính xác ở chữ số cuối.
- Bổ sung test chạy trên thuật toán thật cho F-GEN 21 món → 3 nhóm × 3.150 g, F-INT 3 → 4 quả, `150 g + 0,2 kg`, đơn vị thiếu conversion, giới hạn decimal, fingerprint ổn định khi đổi thứ tự hoặc món không liên quan, thay nguồn cùng lượng và trạng thái `NEEDS_REVIEW`/khôi phục. Chuẩn hóa ID danh sách sang chữ thường khi đọc và refresh.
- Sửa web mua sắm: thông báo lỗi cập nhật không bị xóa khi tự tải lại; có loading, 401, lỗi mạng và retry; hủy/bỏ phản hồi tải cũ khi chuyển tuần; cảnh báo dòng archived ngay ở bộ lọc mặc định; đếm số món riêng và dùng ingredientId để tránh trùng React key; nhập override đến 6 chữ số thập phân.
- Mở rộng SQL suite C2/C3: refresh không đổi không tăng revision, giữ PURCHASED/override, review bắt buộc, validation, hai chỉnh cùng revision, cạnh tranh refresh/chỉnh lượng, cách ly hai tài khoản, revision kế hoạch cũ, gom g/kg, đổi nguyên liệu không liên quan, archive/restore và rollback list/item khi trigger chủ động gây lỗi. **Các assertion SQL mới chưa chạy được** vì thiếu môi trường bên dưới.

### File thay đổi trong lượt này

- `back_end/src/modules/shopping/shopping-rules.ts`, `back_end/src/modules/shopping/shopping-service.ts`.
- `back_end/test/shopping-rules.test.ts`, `back_end/test/sql/weekly-plans.test.ts`.
- `front_end/src/shopping/shopping-page.tsx`.
- `README.md`, `docs/PROGRESS.md`; log và ảnh trong `docs/evidence/m4-2026-11-30/`.

### Kết quả thực chạy

| Kiểm tra | Kết quả thực tế |
| --- | --- |
| Runtime | Tải Node `24.21.0` vào thư mục tạm, so SHA-256 với `SHASUMS256.txt` từ nodejs.org trước khi giải nén. Dùng pnpm `12.23.0` đã có trong thư mục công cụ tạm. Không đổi runtime toàn máy hoặc lockfile. |
| `pnpm typecheck`, `pnpm build` | Đạt backend và web trên Node 24.21.0. |
| `pnpm test` | Đạt **18/18**; trong đó 7 test C3. [Log kiểm tra](evidence/m4-2026-11-30/checks.log). |
| Chrome + Vite + Playwright, API intercept bằng dữ liệu tổng hợp | Đạt 6 nhóm UI smoke: review/override đến 6 chữ số, giữ lỗi 422, 409 và khóa STALE/refresh, archived và bố cục 390 px, 401/lỗi mạng/retry, phản hồi tuần cũ không ghi đè tuần mới. Không phát hiện lỗi runtime/React key. Đây là kiểm tra giao diện với API giả lập, **không thay thế API/UI E2E trên SQL Server**. [Log UI](evidence/m4-2026-11-30/ui-smoke.log), [ảnh 390 px](evidence/m4-2026-11-30/shopping-mobile-api-fixture.png). Script chạy trong `%TEMP%/nutrimate-c3-ui/shopping-smoke.mjs`; Playwright chỉ cài trong thư mục tạm, không thêm dependency vào workspace. |
| `pnpm test:sql` | Thất bại khi khởi tạo config: **0/3**, thiếu `DB_HOST` do `back_end/.env.test` chưa tồn tại. Chưa kết nối DB, chưa chạy migration/assertion/rollback trong lượt này. [Log blocker](evidence/m4-2026-11-30/sql-blocker.log). |
| Android `gradlew.bat :app:assembleDebug --no-daemon --console=plain` | **BUILD SUCCESSFUL**, dùng Temurin `17.0.21.1`, SDK Platform 37, Gradle Wrapper 9.8.2. Build từ bản sao source ASCII mới trong `%TEMP%/nutrimate-c3-jdk17-4c8a383751d34b20aeee52480dc3f61e`. Có cảnh báo deprecation/cấu hình Android sẵn có. Không sửa source hoặc cấu hình Android trong repository. |
| `apksigner verify --verbose app-debug.apk` | Đạt; 1 signer, APK Signature Scheme v2. SHA-256 APK: `25b352eda2b7f1c41f801f70171061c9f02564bd3a80cdf43a1c14716254e1fc`. APK trong `app/build/outputs/apk/debug/` của bản sao tạm nêu trên. |
| `adb devices` | Không có thiết bị/emulator. Chưa cài/chạy APK hoặc xác minh phiên Bearer. ADB daemon và Vite tạm được dừng sau kiểm tra. |
| `git diff --check` | Đạt; Git cảnh báo LF/CRLF ở ba tệp Android đã thay đổi trước lượt này. |

### Blocker và bước tiếp theo

- Máy chưa có SQL Server engine/service, Docker/Podman hoặc WSL hoạt động; không có listener ở `127.0.0.1:1433`. Thư mục Microsoft SQL Server hiện chỉ có log bootstrap installer; không phải server đã cài. Không có `.env.test` hoặc cấu hình DB được cấp. Không tạo cấu hình giả hay dùng DB dev/production để thay cho DB test.
- Các hạn chế runtime Node 26/JDK 25 của lượt trước đã được kiểm tra lại bằng Node 24/JDK 17. M4 **vẫn chưa nghiệm thu**: còn SQL integration, API/UI E2E trên SQL và chạy app trên thiết bị. UI smoke dùng API giả lập chỉ xác minh hành vi giao diện.
- Bước tiếp theo: cấp SQL Server 2022 Developer và DB riêng sạch `NutriMateTest`, cấu hình cục bộ `back_end/.env.test` theo mẫu rồi chạy `pnpm test:sql`; sửa các lỗi thực tế nếu có. Sau đó chạy luồng UI trên API/SQL thật, lưu bằng chứng và xác minh app trên thiết bị khi có môi trường. Chỉ đánh dấu M4 hoàn tất khi đủ bằng chứng; tiếp tục giữ M5 chưa bắt đầu.

## 2026-11-30 — Chuyển toàn bộ backend C1–C3 sang MySQL

### Yêu cầu đã xác nhận và phạm vi

- Người dùng yêu cầu “chuyển tất cả sang sử dụng mysql”. Đây là xác nhận thay nền tảng SQL Server trước đây; đã cập nhật `DECISIONS.md`, tài liệu ngữ cảnh, kế hoạch, đặc tả Markdown và README theo MySQL. Các PDF và nhật ký trước giữ nguyên làm nguồn lịch sử.
- Chuyển toàn bộ phần backend hiện có, migration, test SQL, cấu hình môi trường, dependency và Compose. Web/Android tiếp tục gọi cùng REST API; không thay đổi nghiệp vụ, payload hoặc tự tạo/sửa bảng của A/B/D. Không triển khai M5.
- Phạm vi dữ liệu là database MySQL mới để phát triển/kiểm chứng. Không có nguồn dữ liệu SQL Server thật được cung cấp để xuất/nhập; không tuyên bố đã chuyển dữ liệu cũ. Service MySQL80 có sẵn trên cổng 3306 và dữ liệu của người dùng không bị chỉnh sửa; kiểm tra dùng instance riêng trên loopback cổng 3307 với data directory trong `%TEMP%`.

### Hiện thực

- Knex chuyển sang `client: 'mysql2'`, ghim `mysql2` `3.24.6`; bỏ Tedious và 62 snapshot dependency không còn dùng khỏi lockfile. Knex vẫn khai báo Tedious như một optional peer trong metadata gốc, nhưng không còn cài/nối driver đó. `pnpm install --frozen-lockfile` xác minh supply-chain policy và cài thành công graph mới.
- Kết nối giữ DECIMAL dạng chuỗi (`decimalNumbers=false`), DATE dạng ngày thuần, DATETIME đọc UTC, Unicode `utf8mb4`. Pool đặt session UTC, `READ COMMITTED`, strict SQL mode và collation `utf8mb4_0900_as_cs`. Handshake dùng charset `utf8mb4`, sau đó đặt collation session để tránh lỗi mã collation lớn hơn giới hạn handshake của driver. TLS production bật xác minh CA và hostname; cấu hình được unit test, chưa kiểm chứng với chứng chỉ production thật.
- Ba migration C và migration kiểm chứng chuyển sang InnoDB, `CHAR(36)`, `DATETIME(3)`, `DECIMAL(18,6)`, `VARCHAR`/`LONGTEXT`, FK không có tiền tố `dbo` và CHECK theo MySQL. JSON snapshot/phản hồi dùng LONGTEXT để tránh giới hạn 64 KiB của TEXT. Tắt transaction ở migration vì MySQL DDL implicit commit; rollback schema thực hiện bằng `down`. Các giao dịch DML nghiệp vụ vẫn nguyên tử.
- Thay SQL đặc thù bằng `CAST`, `JSON_EXTRACT`, timestamp UTC và `FOR SHARE`/`FOR UPDATE`. Giữ thứ tự khóa plan → item/history → shopping. Tìm kiếm tên dùng bindings, `LOWER` và escape `!` để giữ tìm kiếm tiếng Việt không phân biệt hoa/thường và coi `%`, `_`, `!`, dấu gạch chéo, payload SQL như ký tự thường.
- Idempotency C1/C2 reserve khóa bằng upsert không đổi payload, đọc response dưới khóa rồi lưu kết quả trong cùng transaction. `PlanRequests.responseJson` nullable trong lúc reserve chưa commit. Hai request khác ID cùng tuần bị chặn bởi unique key và trả `409 WEEK_ALREADY_EXISTS`. Deadlock InnoDB chỉ retry toàn bộ transaction tối đa 3 lần; không retry validation, duplicate-key, timeout hoặc lỗi kết nối không rõ kết quả.
- Cập nhật `db:setup:local` tạo database bằng MySQL, `.env*.example` dùng cổng 3306/`DB_SSL`; Compose dùng MySQL 8.4 và volume `mysql-data`. Đây là volume mới, không chuyển hoặc xóa volume DB cũ.

### File thay đổi

- Cấu hình/dependency: `back_end/package.json`, `pnpm-lock.yaml`, `compose.yaml`, `back_end/.env.example`, `back_end/.env.test.example`, `back_end/src/config.ts`, `back_end/src/server.ts`, `back_end/db/setup-local.ts`.
- Dữ liệu/nghiệp vụ C: `back_end/src/db/decimal-columns.ts`, thêm `back_end/src/db/transaction.ts`; `back_end/src/modules/recipes/recipe-repository.ts`, `back_end/src/modules/weekly-plans/plan-repository.ts`, `back_end/src/modules/shopping/shopping-service.ts`; ba file trong `back_end/db/migrations/`.
- Test: `back_end/test/config.test.ts`, thêm `back_end/test/transaction.test.ts`, ba suite trong `back_end/test/sql/` và `back_end/test/sql/migrations/001_m1_quantities.ts`.
- Tài liệu: `README.md`, `docs/DECISIONS.md`, `docs/PROJECT_CONTEXT.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SPEC_C_V2.md`, `docs/PROGRESS.md`; log/ảnh mới ở `docs/evidence/mysql-2026-11-30/`.

### Kết quả thực chạy

| Lệnh/kiểm tra | Kết quả |
| --- | --- |
| Môi trường | Windows x64, Node `24.21.0`, pnpm `12.23.0`, Knex `3.3.0`, MySQL2 `3.24.6`, MySQL Community Server `8.0.46`, instance riêng cổng 3307. |
| `pnpm install --frozen-lockfile --store-dir .pnpm-store` | Đạt; policy kiểm chứng 160/160 package; graph không còn nối Tedious. Không nâng các dependency khác của web/backend. |
| `pnpm typecheck`, `pnpm build` | Đạt cả backend và web. [Log](evidence/mysql-2026-11-30/typecheck-build.log). |
| `pnpm test` | **20/20 đạt**, gồm hai test mới về retry deadlock và không retry lỗi có kết quả ghi không chắc chắn. [Log](evidence/mysql-2026-11-30/unit.log). |
| `pnpm test:sql` | **3/3 đạt trên MySQL thật**: M1 bindings/decimal tối đa/strict overflow/UTC/isolation/migration/seed/DML rollback; C1 quyền hai tài khoản, Unicode/literal search, replay đồng thời, snapshot; C2/C3 lịch sử, reserve idempotency đồng thời, stale source, refresh/edit race, plan/refresh race, override, archive/restore và rollback khi trigger gây lỗi. [Log SQL](evidence/mysql-2026-11-30/mysql-integration.log). Hai dòng `Unhandled request error: Error` là hai ca cố ý gây lỗi trigger để xác minh HTTP 500 và rollback. |
| `pnpm db:setup:local` | Đạt trên instance riêng; giữ nguyên database đã có. |
| `pnpm db:migrate` và chạy lại | Lần đầu áp dụng 3 migration; chạy lại áp dụng 0, không tạo lại schema. [Log chạy lại](evidence/mysql-2026-11-30/migration-repeat.log). |
| `pnpm db:seed:c2-demo` hai lần | Cả hai lần đạt; không tạo trùng ba công thức mẫu. |
| Chrome + Vite + API + MySQL | **5 nhóm E2E đạt**, không intercept/mock HTTP: đăng nhập demo, gợi ý và lưu 21 món; refresh/override/PURCHASED và giữ revision khi không đổi; đổi số phần → STALE → NEEDS_REVIEW → xóa override; hiển thị 390 px; U2 đọc/sửa U1 trả 404 và tìm công thức tiếng Việt. Dữ liệu A/B vẫn là adapter dev theo phạm vi hiện hành. [Log E2E](evidence/mysql-2026-11-30/web-e2e.log), [ảnh mobile](evidence/mysql-2026-11-30/shopping-mobile.png). |
| Compose | Kiểm tra cú pháp YAML. Chưa chạy container MySQL 8.4 vì máy không có Docker; bản DB đã chạy kiểm chứng là MySQL 8.0.46. |
| Schema và dọn môi trường | Xác minh không còn bảng ứng dụng C1–C3 trong DB test sau `down`; lưu kiểu cột/engine/collation của DB dev ở [schema](evidence/mysql-2026-11-30/database-schema.json). Dừng instance thử và chuyển cấu hình tạm ra ngoài repo; service MySQL80 cổng 3306 vẫn Running. [Log](evidence/mysql-2026-11-30/environment-cleanup.log). |
| `git diff --check` | Đạt; chỉ có cảnh báo LF/CRLF ở ba tệp Android đã thay đổi từ trước. Các thay đổi/untracked có sẵn được giữ nguyên. |
| Android | Không sửa mã Android vì REST contract giữ nguyên. Build JDK 17 và chữ ký ở lượt trước còn là bằng chứng build; lượt này không chạy lại APK/thiết bị. |

### Giới hạn và bàn giao

- Blocker thiếu SQL Server của M4 đã được thay bằng kết quả SQL/API/UI thật trên MySQL. Còn thiếu xác minh Android trên thiết bị với phiên thật và adapter/migration A/B/D cho M5. Không đánh dấu nghiệm thu toàn bộ M4 hoặc bắt đầu M5 trong lượt chuyển nền tảng này.
- Chuẩn FK liên mô-đun mới là `CHAR(36)` cùng charset/collation, database chọn qua `DB_NAME`; cần A/B triển khai theo `DECISIONS.md`. Không chạy migration MySQL này lên database SQL Server cũ.
- Cấu hình `.env`/`.env.test` chứa mật khẩu ngẫu nhiên chỉ phục vụ instance kiểm chứng, bị ignore và không được lưu vào Git/log. Khi dọn môi trường, bản cấu hình kiểm chứng được giữ ngoài repo trong data directory tạm; tệp env tạm trong repo chỉ được xóa nếu nội dung vẫn đúng bản đã tạo. Để dùng MySQL đang có, tạo cấu hình từ `.env*.example` với tài khoản được cấp.
- API, Vite và instance MySQL kiểm chứng được dừng sau khi kiểm tra; không dừng hoặc thay cấu hình service MySQL80 của người dùng. Các log cũ trước lượt chuyển vẫn giữ nguyên ngày và nội dung để tránh ghi lại lịch sử sai.

## 2026-11-30 — M4 · Kiểm tra điều kiện chạy Android

- Đọc lại hướng dẫn repo, snapshot tiến độ, kế hoạch, quyết định và các mục C3/kiểm thử/REST trong đặc tả. Rà cấu trúc Android và trạng thái Git; giữ nguyên mọi thay đổi code hiện có.
- Kiểm tra môi trường bằng `Get-Command adb`, `ANDROID_HOME`, `ANDROID_SDK_ROOT` và `%LOCALAPPDATA%\Android\Sdk`: không tìm thấy `adb`, biến SDK hoặc SDK tại vị trí mặc định. Không thể chạy `adb devices`, cài APK, hoặc kiểm tra trên emulator/thiết bị trong môi trường hiện tại.
- Rà `Android/app/build.gradle.kts` và `NetworkModule.kt`: `BASE_URL` vẫn là `https://api.example.com/`; chưa có cấu hình/interceptor `Authorization: Bearer`. `WeeklyPlanApi` và màn hình C2/C3 đã có các lệnh đọc/làm mới/đánh dấu mua, nhưng xác minh với phiên thật cần URL API và adapter phiên của A. Không tự đặt URL/token giả hoặc bật adapter mock cho production.
- Kiểm tra `back_end/.env.test`: không tồn tại. Dịch vụ `MySQL80` đang chạy, nhưng không có cấu hình DB test riêng được cấp; không chạy SQL suite lên database không xác định. Không chạy build Android vì SDK chưa được cấu hình.
- **Kết quả:** M4 vẫn chưa nghiệm thu; blocker là thiếu SDK/thiết bị, API base URL và phiên Bearer thật. M5 vẫn chờ migration/adapter A/B và nguồn đọc D; không có thay đổi hợp đồng hay bảng liên mô-đun nào được thực hiện. Tiếp tục từ đây khi các điều kiện đó sẵn sàng.
- Kiểm tra tài liệu: `git diff --check` không báo lỗi whitespace; Git chỉ in cảnh báo LF/CRLF trên ba tệp Android đã sửa sẵn trước đó.

## 2026-11-30 — M4–M6 · Triển khai không chạy test

### Chỉ đạo và phạm vi

- Người dùng yêu cầu hoàn thiện M4 rồi triển khai cả M5/M6, bỏ qua giai đoạn test; thay chỉ đạo dừng tại M4. Giữ quyền sở hữu C1–C3 và hợp đồng V1; không tự triển khai auth, hồ sơ, Foods hay nhật ký của A/B/D.
- **M4:** bổ sung cấu hình HTTPS origin bằng Gradle property, `ApiSession` giữ Bearer trong bộ nhớ cho A cấp/thu hồi; interceptor chỉ gắn token cùng origin API, xóa phiên hiện hành khi 401 và không log body/header phiên. Request mua sắm chuyển sang ViewModel/SavedStateHandle; giữ qua tái tạo view, khóa gửi đồng thời, có retry/401/409 và không tự replay write. Hiển thị lượng cũ/mới, xác nhận NEEDS_REVIEW về PENDING hoặc PURCHASED, lượng tới 6 số lẻ và số dòng archived.
- **M5:** thêm `createMemberCModule` nhận đầy đủ adapter thật, ghép C1/C2/C3 sau auth và write protection; xuất reader có validation cho B/D. Loader production nhận module ESM `createAdapters(database)` và hook `connectMemberC(readers)`; thiếu cấu hình/adapter bắt buộc sẽ dừng khởi động. Web có hook cấp header CSRF mỗi write. Chuẩn bị FK Users/Foods riêng ngoài thư mục migration standalone, kiểm tra kiểu/collation/unique/orphan và bảo toàn lịch sử bằng RESTRICT. Chưa áp dụng FK trên database nào.
- **M6:** tạo `INTEGRATION_HANDOFF.md`, cập nhật README, kế hoạch, quyết định được người dùng xác nhận và snapshot tiến độ. Tài liệu có cách ghép auth/readers/writer, transaction xác nhận B, dữ liệu lịch sử D, FK, cấu hình Android, triển khai và giới hạn nghiệm thu.

### File tạo/sửa trong lượt này

- Android: `app/build.gradle.kts`, `app/src/main/java/com/winnix/base/app/di/NetworkModule.kt`, thêm `data/remote/weeklyplan/ApiSession.kt`, sửa `WeeklyPlanApi.kt`, `ui/shopping/ShoppingListViewModel.kt`, `ShoppingListFragment.kt`, `res/layout/fragment_shopping_list.xml`, `res/values/shopping_strings.xml`.
- Backend: thêm `src/integration/member-c.ts`, `src/integration/load-api.ts`, `db/integration/member-c-foreign-keys.ts`; sửa `src/main.ts`, `src/server.ts`, `src/auth.ts`, `.env.example`.
- Web: `front_end/src/recipes/api.ts`.
- Tài liệu: `docs/INTEGRATION_HANDOFF.md`, `docs/DECISIONS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PROGRESS.md`, `README.md`. Giữ nguyên các thay đổi/untracked có sẵn, gồm `agent.md` bị xóa.

### Lệnh và kết quả thực tế

| Lệnh | Kết quả |
| --- | --- |
| Backend: `node node_modules/typescript/bin/tsc -p tsconfig.build.json` | Exit 0, biên dịch cả source và mã FK opt-in. Chạy lại sau khi hoàn thiện facade B/D vẫn exit 0. |
| Web: `node node_modules/typescript/bin/tsc --noEmit` rồi `node node_modules/vite/bin/vite.js build` | Exit 0, Vite 8.4.0 tạo bundle production (32 modules). |
| `node --version` | `v26.13.1`; chưa biên dịch lại bằng Node 24 chuẩn dự án trong lượt này. |
| `git diff --check` | Exit 0 cho tracked diff; cảnh báo LF/CRLF ở các tệp Android. Phần lớn source workspace vẫn untracked như ban đầu. |
| Unit/SQL/UI/E2E/thiết bị | **Không chạy theo yêu cầu người dùng.** Không tạo kết quả pass/fail mới. |
| Android build / migration / API production | Chưa chạy: Android SDK chưa cấu hình; không có module adapter thật hoặc cấu hình DB tích hợp. Không có APK mới. |

### Trạng thái và phần còn lại

- Phần C đã có mã bổ sung M4, bộ ghép M5 và hồ sơ bàn giao M6. Không tuyên bố tích hợp toàn hệ thống hoặc nghiệm thu hoàn tất: checkout chưa có middleware/adapter/migration thật của A/B và điểm gọi của D. Không dùng fixture để thay thế các phần thiếu trong production.
- Cần chủ sở hữu cung cấp `MemberCAdapters`, bảng `Users`/`Foods` đúng chuẩn và kết nối B/D; A ghép auth web/Android, URL HTTPS và login/restore/logout với `ApiSession`. Sau đó mới có thể vận hành bằng dữ liệu thật. Những phụ thuộc này không được giải quyết bằng việc bỏ qua test.
- Mã Android và FK mới chưa được thực thi, và kết quả build TypeScript không chứng minh hành vi auth/transaction/E2E. Các log test trước đó được giữ nguyên, không áp dụng làm bằng chứng nghiệm thu cho thay đổi mới.

## 2026-11-30 — Rà soát xung đột code và tài liệu

- Yêu cầu: kiểm tra code và docs để tìm nội dung xung đột. Đã đọc hướng dẫn/ngữ cảnh, rà source backend/web/Android C, config và migration, khai báo test cùng toàn bộ Markdown trong docs. Trích chữ hai PDF gốc bằng pypdf; render và xem sơ đồ C.9/C.10 bằng pypdfium2 để đối chiếu mô hình. Không thay đổi PDF hoặc nhật ký bằng chứng cũ.
- Phát hiện: 11 điểm (7 P2 liên quan chức năng/hợp đồng, 4 P3 lệch tài liệu). Chi tiết nguồn, tình huống và đề xuất nằm trong `CONSISTENCY_REVIEW.md`. Các vấn đề chính: query week rỗng, nguồn công thức đọc ngoài transaction, mất dấu PURCHASED khi archive, mất input khi 422, phản hồi mutation cũ chưa được chặn, shape reader D và ví dụ REST sai kiểu decimal.
- Chỉ tạo `docs/CONSISTENCY_REVIEW.md` và cập nhật `docs/PROGRESS.md`. Chưa sửa code hoặc đổi hợp đồng A/B/D. Các hướng sửa cần thay hợp đồng được ghi dưới dạng đề xuất.
- Công cụ thực dùng: git status/diff, rg/Get-Content, pypdf để trích chữ 31/63 trang và pypdfium2 render hai trang sơ đồ C. Thử import PyMuPDF không có module fitz, đã dùng các thư viện PDF khác có sẵn; không cài thêm dependency.
- Không chạy test, build, API hoặc migration trong lượt này. Tình huống lỗi là kết luận từ đọc tĩnh, không ghi pass/fail hoặc tuyên bố đã tái hiện runtime. Việc tiếp theo: xử lý các phát hiện theo thứ tự được ghi trong báo cáo khi có yêu cầu sửa.

## 2026-11-30 — Tái hiện runtime và sửa R01–R12

### Yêu cầu và xác nhận

- Người dùng yêu cầu tái hiện runtime và sửa bug/xung đột. Sau khi được hỏi theo AGENTS.md, người dùng xác nhận bổ sung `FoodReader.get(userId, foodId, trx?)`; adapter B phải đọc/khóa nguồn và quyền trong transaction được cấp đến commit. Đã ghi xác nhận vào DECISIONS.md. Giữ phạm vi C, không thêm/sửa bảng hoặc nghiệp vụ A/B/D.
- Đã kiểm tra Git/ngữ cảnh trước khi sửa và giữ các thay đổi/untracked có sẵn. Tìm thấy Node 24, SDK 37 và JDK 17 dùng được, dù SDK/adb không có trong PATH của các lượt trước. Không tiếp tục dùng nhận định “không có SDK” làm blocker build.

### Tái hiện trước sửa

- Chrome → API development → MySQL riêng: /shopping mặc định trả 422; draft override sai bị mất sau 422; response refresh/update tuần A được trì hoãn làm tuần B hiện lượng 111 của A thay vì 222. Không dùng payload HTTP giả lập.
- SQL hồi quy trên schema sạch: R02 không nhận trx trong FoodReader.get; R03 không có dấu PURCHASED trước archive. R06/R07 chạy HTTP/facade xác nhận shape lồng plan và decimal bắt buộc string để sửa tài liệu đúng mã đang dùng.
- Android build phát hiện thêm R12: Gradle Kotlin DSL báo Unresolved reference net ở `java.net.URI(...)`.

### Sửa code và tài liệu

- C1: FoodReader nhận trx tùy chọn; service truyền prepare callback vào transaction repository, tính lại snapshot/kiểm sourceToken và ghi trong cùng transaction. Create giữ reserve idempotency trước prepare; update khóa/revision trước prepare. Preview vẫn chỉ đọc. Adapter demo có nguồn bất biến; adapter B thật phải triển khai khóa theo hợp đồng mới.
- C3: migration `004_preserve_archived_shopping_snapshot.ts` thêm LONGTEXT nullable; lưu status, lượng tính/chỉnh/mua và contributions trước archive. Refresh không đổi giữ snapshot; restore vẫn NEEDS_REVIEW. Không bịa dữ liệu cho archive cũ. Web và DTO/UI Android hiển thị snapshot cũ, lượng tới 6 số lẻ.
- Web: bỏ week query khi rỗng; state mua sắm tách theo key tuần, callback sau unmount bị bỏ qua; giữ draft số lượng ở trang, 422 không tải lại/xóa form. Các lỗi có kết quả ghi chưa chắc chắn vẫn tải lại nguồn, không tự replay write.
- Reader D: thêm type PlanReadResult, giữ nguyên shape REST/facade và ghi rõ revision hiện hành/snapshot trong spec/handoff. Sửa decimal trong ví dụ, route web, schema/index, quyết định V1 và phạm vi dev/test.
- Android: import java.net.URI và dùng URI(...), sửa lỗi script Gradle; build lại thành công. Không sửa mã A/B/D hoặc bật HTTP/mock ở production.

### File sửa/thêm

- Backend: `src/modules/recipes/{food-reader,recipe-nutrition,recipe-service,recipe-repository}.ts`, `src/modules/shopping/shopping-service.ts`, `src/modules/weekly-plans/plan-service.ts`; thêm `db/migrations/004_preserve_archived_shopping_snapshot.ts` và `test/sql/regressions.test.ts`.
- Web: `front_end/src/shopping/shopping-page.tsx`; thêm `front_end/scripts/shopping-regressions.mjs`.
- Android: `app/build.gradle.kts`, `data/remote/weeklyplan/WeeklyPlanApi.kt`, `ui/shopping/ShoppingListFragment.kt`, `res/values/shopping_strings.xml`.
- Tài liệu: README, PROJECT_CONTEXT, DECISIONS, SPEC_C_V2, IMPLEMENTATION_PLAN, INTEGRATION_HANDOFF, CONSISTENCY_REVIEW, PROGRESS và `docs/evidence/runtime-fixes-2026-11-30/`. Không thay PDF hoặc log lịch sử.

### Kiểm chứng thực chạy

| Lệnh/kiểm tra | Kết quả |
| --- | --- |
| Node 24.21.0, pnpm 12.23.0 | Dùng công cụ tạm đã có. Vài lần gọi pnpm ban đầu lỗi đường dẫn launcher/PATH; đã dùng pnpm.mjs và đưa .bin/Node 24 vào PATH của tiến trình kiểm tra. Không đổi PATH toàn máy. |
| `node --test --test-isolation=none "back_end/test/*.test.ts"` | 20/20 đạt. |
| `node --env-file=<tmp>/test.env --test --test-isolation=none "back_end/test/sql/*.test.ts"` | 8/8 đạt trên MySQL 8.0.46 riêng cổng 3308, 4 tệp SQL. Ca hồi quy C1 xác minh writer nguồn bị chặn đến commit và tạo/sửa đều nhận trx; C3 archive/restore và no-op refresh đạt. Hai lỗi trigger in log là cố ý để xác minh rollback. |
| `pnpm typecheck`, `pnpm build` | Đạt backend/web trên Node 24. |
| `node front_end/scripts/shopping-regressions.mjs` với EXPECT_FIXED=true | 6 nhóm đạt: route cũ/route đúng, tuần mặc định HTTP 200, giữ input sau 422, hai race giữ tuần mới, archive UI có dấu mua/đóng góp và 6 số lẻ. Đã xem ảnh shopping-after.png. |
| `gradlew.bat :app:assembleDebug :app:testDebugUnitTest --no-daemon --console=plain` | BUILD SUCCESSFUL từ bản sao ASCII `%TEMP%/nutrimate-runtime-android-5bb92c7ed60b497d973049536bf7a039`, Temurin 17.0.21, SDK 37. XML kết quả: 12 test hiện có, 0 failure. Có cảnh báo Gradle/sourceSets và native strip không chặn build. |
| `apksigner verify --verbose` | Đạt, v2, 1 signer; hash APK trong android-verification.log. Không có thiết bị trong adb; chưa chạy APK với phiên thật. |
| Chạy lại migration sau 004 | 0 migration mới. |
| Dọn môi trường | DB test không còn bảng ứng dụng/fixture sau down; dừng API 3008, Vite 5178, MySQL 3308 bằng SHUTDOWN và ADB daemon đã mở. MySQL80 của người dùng vẫn Running; config/mật khẩu/data kiểm tra giữ ngoài repo trong thư mục tạm. |
| `git diff --check` | Đạt với tracked diff; cảnh báo LF/CRLF Android. Nhiều source/docs vẫn untracked như trước lượt sửa. |

### Trạng thái và giới hạn còn lại

- R01–R11 đã xử lý và R12 mới đã sửa; báo cáo rà soát có bảng trước/sau. Cần áp dụng migration 004 trước khi dùng API mới với database hiện có. Archive cũ thiếu dấu mua không thể khôi phục từ dữ liệu đang có.
- Bảng nguồn khóa trong ca C1 là fixture riêng của test, không phải schema B. A/B/D thật, FK liên mô-đun và phiên Android vẫn chờ chủ sở hữu cung cấp; kết quả dev/test không phải nghiệm thu production. Chưa chạy Compose 8.4 hoặc TLS production; DB thực chạy là MySQL 8.0.46.

## 2026-12-01 — C2 · Gợi ý kết hợp AI cục bộ và thuật toán

### Yêu cầu và xác nhận

- Người dùng yêu cầu gợi ý thực đơn dùng AI kết hợp thuật toán và dữ liệu dinh dưỡng; chọn thay luôn V1, mô hình cục bộ, dữ liệu tối thiểu ẩn danh, AI được đề xuất món mới. Ghi tại DECISIONS.md 2026-12-01. Đây là đổi tiêu chí nghiệm thu C2 so với báo cáo nhóm, cần thông báo nhóm.

### Thay đổi

- Backend: `planning-rules.ts` tách `weekCandidates` (tối đa 4 công thức/ô, khẩu phần tốt nhất), `pickByRule`, `matchesSlotCandidates`; bỏ thuật toán greedy cũ. Thêm `menu-ai.ts` (client Ollama `/api/chat` ép JSON schema, prompt ẩn danh, kiểm tra đầu ra, dự phòng). `plan-service.ts` gọi AI ở preview tuần và gợi ý từng món; xác nhận tuần kiểm tập ứng viên thay vì so khớp kết quả. Cấu hình `MENU_AI_PROVIDER`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `MENU_AI_TIMEOUT_MS` trong `config.ts`; nối ở `member-c.ts` và `dev/recipe-api.ts`.
- Web: nhãn AI và lý do trên món, ghi chú giới hạn, khung ý tưởng món mới dẫn sang tạo công thức, trạng thái chờ.
- Test: `test/menu-ai.test.ts` (6 ca, model giả chỉ trong test), tách `test/fixtures/planning.ts`.
- Tài liệu: DECISIONS, PROJECT_CONTEXT, SPEC_C_V2 (1.4, 23, 24.3, C2-14…C2-17), README, AGENTS, `.env.example`.

### Kiểm chứng thực chạy (Ubuntu, Node 24.21.0, MySQL Community 26.10.0 cục bộ)

| Lệnh/kiểm tra | Kết quả |
| --- | --- |
| `pnpm typecheck`, `pnpm build` | Đạt backend/web. |
| `pnpm test` | 26/26 đạt (20 cũ + 6 AI). |
| `pnpm test:sql` | 8/8 đạt; hai log lỗi trigger là cố ý. |
| Ollama 0.40.19 (cài trong `~/.local/ollama`, không sudo, checksum SHA-256 khớp), `qwen2.5:3b`, CPU | Preview tuần demo: 200, `ai.status=USED`; lần đầu 106 giây khi gửi mọi ô, sau khi chỉ gửi ô ≥ 2 ứng viên còn 42 giây. Lưu tuần AI với sourceToken: 201. Gợi ý một món: 200 sau 25 giây. |
| `git diff --check` | Đạt. |

### Giới hạn còn lại

- Mô hình 3B trên CPU: lý do còn chung chung, ý tưởng có thể chưa hợp loại bữa; ý tưởng chưa kiểm thành phần cần tránh (giao diện ghi rõ). GPU GT 1030 2 GB không dùng được.
- Chưa có test SQL/HTTP cho preview AI với mô hình giả; ca thật chạy thủ công trên DB dev (đã lưu tuần 2026-12-14 của Demo 1 trong `NutriMateDev`). Chưa chạy Android cho phần này (Android chỉ xem thực đơn).
- Rà soát tài liệu sau commit: đồng bộ thêm SPEC (mục mở đầu, API 435–436, 24, 24.1, 25.3, 26.1, kết luận), IMPLEMENTATION_PLAN, INTEGRATION_HANDOFF (cấu hình AI khi vận hành) và DECISIONS (cách kiểm phương án). PDF gốc và các mục lịch sử trong PROGRESS/CONSISTENCY_REVIEW giữ nguyên.

## 2026-12-01 — Tích hợp nhánh nhóm

- Đã fetch các nhánh `dat`, `feat/hoang-nutrimate-module-a`, `ft/tri` và `hiếu` từ `origin`.
- Tích hợp phần C (công thức/thực đơn/mua sắm), A (tài khoản/hồ sơ/mục tiêu/nhắc lịch), B (danh mục/AI/nhật ký ăn-nước), D (vận động/camera/Health Connect) cùng Android Kotlin vào nhánh tích hợp.
- Do các nhánh có runtime, framework và DB khác nhau, tổ chức workspace thành bốn service/API với cổng riêng, web riêng cho workout/nutrition, Expo cho tài khoản và Android Kotlin cho thực đơn/mua sắm/vận động. Xem `docs/INTEGRATION_GUIDE.md`.
- Gộp navigation Android để từ màn hình chính mở thực đơn tuần và workout; màn thực đơn đã liên kết danh sách mua sắm.
- Thêm điều hướng dev trên web chính tới nutrition, workout và Expo; đồng bộ mô tả cấu hình/run command và loại `.env`, SQLite, `.venv`, cache/build khỏi Git.
- `pnpm install --lockfile-only --ignore-scripts` hoàn tất bằng pnpm 12.23.0; môi trường hiện tại dùng Node 22.17.0 trong khi workspace yêu cầu Node 24.x. Chưa chạy build hoặc test cho lượt tích hợp này.
- Figma community file không mở được từ trình duyệt tích hợp; giao diện được giữ theo hướng wellness/fitness trong mô tả link (thẻ tiến độ, chỉ số sức khỏe, bề mặt sáng, điều hướng responsive), không xác nhận pixel-perfect với file gốc.
- Production vẫn cần một adapter auth/session chung và migration/schema chia sẻ A/B/C/D; các demo token không phải đăng nhập production. Các integration thật của Ollama, Google/SMTP, Health Connect phụ thuộc cấu hình ngoài.

## 2026-12-02 — NutriMate dùng chung web và Android

- Người dùng duyệt năm mục Hôm nay, Dinh dưỡng, Kế hoạch, Vận động và Tiến độ. Web dùng khung React responsive và giữ các màn hiện có trong cùng điều hướng. Android Kotlin hiển thị các màn chung qua WebView chỉ trên origin đã cấu hình, rồi mở màn native cho vận động và Health Connect. Giữ quy tắc sở hữu buổi, bản nháp và kết quả camera.
- Các API xác thực bằng phiên A và dùng cùng ID đã chuẩn hóa. B/C cùng MySQL. Migration 005 thêm nháp và liên kết bữa từ thực đơn. Xác nhận kiểm tra revision, ghi snapshot và chống trùng trong một giao dịch. Sửa đường dẫn danh mục B để checkout sạch có dữ liệu fallback cho chế độ cục bộ riêng.
- Tiến độ đọc báo cáo tuần, so sánh dinh dưỡng với kế hoạch và mục tiêu hiệu lực. Bổ sung tổng hợp theo bài và hỏi đáp về buổi nội bộ, trả liên kết có kiểm quyền. Giữ cấu hình chính sách Health Connect và báo cáo theo nguồn hiện tại.
- Đã chạy build/typecheck web/backend và build độc lập B/D. Kết quả 26 test C, 8 test SQL, 39 test API vận động, 9 test web vận động, 42 test Android mỗi flavor, không lỗi. Playwright Edge kiểm tra đăng nhập web, điều hướng, hỏi đáp, ảnh bìa và không tràn ngang ở 390 px. Smoke HTTP với MySQL và hai tài khoản xác nhận luồng kế hoạch → bữa, chống ghi trùng khi gửi đồng thời, buổi tập → báo cáo → dẫn chứng, từ chối truy cập chéo và thu hồi phiên.
- Emulator Android API 37 đã chạy bằng `adb reverse` cổng 5180. Đã kiểm tra đăng nhập, mở Workout Kotlin bằng phiên từ ứng dụng và xác nhận trên Android khẩu phần 0,75 của bữa tạo qua web. Nhật ký phía web trả đúng một bữa, 75 g và 97,5 kcal. Thực đơn trả đúng trạng thái đã ghi. Thiết bị vật lý không được dùng cho lượt smoke này.
- Preview chạy local cổng 5180. Hướng dẫn cài đặt, chạy đồng bộ và mẫu cấu hình triển khai HTTPS tại [PRODUCT_RELEASE.md](PRODUCT_RELEASE.md). Dữ liệu dev vẫn cô lập theo tài khoản. Chưa chuyển kho A/D hoặc ánh xạ danh tính của dữ liệu demo cũ. API A đọc từ kho riêng, còn giao dịch xác nhận bữa B/C dùng một MySQL.
- Triển khai lên môi trường thật, push của Android Kotlin, xác nhận nhà cung cấp bên ngoài và bộ mẫu camera/app nguồn Health Connect còn cần cấu hình hoặc dữ liệu thực tế. Không đưa kết quả smoke bằng tài khoản thử vào hồ sơ người dùng thật.

## 2026-12-02 — Kiểm thử phát hành trên Pixel 3 và HTTPS

- Camera trên Pixel 3 Android 12/API 31 đã xử lý khung hình từ phần cứng ở cả sáu bài. Ca chuẩn bị kiểm tra chưa đếm trước khi đủ điều kiện, hủy trả khóa điều khiển và có tùy chọn âm thanh. Benchmark Lite/Full dùng ảnh tĩnh chuẩn với 30 lượt mỗi cấu hình. Người dùng yêu cầu bỏ ca đếm tay theo hiệp squat/chống đẩy. Kết quả đo tại [pixel-3.json](evidence/release-2026-12-02/pixel-3.json).
- Health Connect hiển thị hướng dẫn cài provider, vô hiệu thao tác cấp quyền, xem trước và nhập, báo cáo lọc nguồn ngoài trả 0 và API ghi `UNAVAILABLE`. Nhật ký và timer vẫn hoạt động. Cả 7 ca phần cứng, mô hình và luồng Android tích hợp đã chạy đạt qua hai bộ kiểm thử. Ca lưu chín bài dùng tín hiệu giả lập qua Android và API test. Cần provider và app nguồn thật để kiểm thao tác nhập, cập nhật, xóa và thay đổi quyền.
- Push Android dùng FCM HTTP v1 và phiên A. Máy khách đăng ký theo lựa chọn người dùng, cập nhật token, xác minh nhắc lịch còn chưa đọc rồi mở hộp thư từ thông báo. Máy chủ tiếp tục hỗ trợ Expo và hộp thư. Đã kiểm hợp đồng gửi FCM với phản hồi mô phỏng, thiết bị không hợp lệ, gửi lại và quyền truy cập. `python -m pytest -q` ở A đạt 190, bỏ qua một ca Gemini gọi dịch vụ thật. `:app:testFullDebugUnitTest` đạt 42. Nhóm chưa có dự án Firebase nên đường gửi thật tới điện thoại còn chờ.
- Caddy phục vụ bản build web và bốn API qua `https://127.0.0.1:5443`. CA thử được cấp cho tiến trình kiểm tra, xác minh TLS 1.3 và cookie `Secure`, `HttpOnly`, `SameSite=Lax`. B và C kết nối MySQL staging qua TLS có xác minh tên máy chủ. Smoke qua HTTPS bao phủ lập thực đơn → ghi bữa, chống ghi trùng đồng thời, ghi vận động → báo cáo → dẫn chứng, phân quyền và thu hồi phiên.
- Bản Android Full release đóng gói AAB dùng URL HTTPS loopback. Phát hành công khai còn cần hạ tầng, tên miền, chứng chỉ và khóa ký của nhóm. Các bước cấu hình HTTPS và FCM ở [PRODUCT_RELEASE.md](PRODUCT_RELEASE.md).

## 2026-12-02 — Component NutriMate trên điện thoại

- Người dùng yêu cầu component tự thiết kế cho Android native và WebView, bỏ qua chạy test lượt này. Overlay Kotlin dùng cho nhật ký vận động, camera, đồng hồ, Health Connect và tùy chọn thông báo. Lịch ngày, giờ 24 giờ, danh sách lựa chọn và phản hồi thao tác dùng cùng màu và kiểu nút của NutriMate.
- React dùng overlay chung cho xác nhận, biểu mẫu chọn món, lịch ngày, giờ và danh sách. Áp dụng cho tài khoản, lịch nhắc, dinh dưỡng, thực đơn, công thức, mua sắm và vận động. Nút Quay lại trong WebView đóng lớp đang mở trước khi điều hướng. Khi rời hoặc tải lại trang Vận động, bản nháp vẫn dùng cơ chế lưu cục bộ của tính năng.
- Quyền camera, thông báo và Health Connect tiếp tục đi qua luồng cấp quyền của Android. TypeScript và build Vite đạt. Android biên dịch Core/Full debug và đóng gói Full Debug APK dùng backend cục bộ qua USB. Không chạy test trên máy thật, emulator hoặc trình duyệt trong lượt này.

## 2026-12-03 — Chạy NutriMate local trên Ubuntu

- Khởi động web thống nhất tại `http://127.0.0.1:5173` và bốn API ở các cổng `8000`, `5000`, `3010` và `3002`. API kế hoạch dùng `3010` vì `3000` đã có dịch vụ. Lệnh chạy là `NUTRIMATE_PLAN_PORT=3010 node --env-file=back_end/.env.product.local scripts/dev-product.mjs`.
- `pnpm install --frozen-lockfile` và cài dependency API tài khoản bằng Python 3.11 hoàn tất. Dùng MySQL local có sẵn, tạo schema dev riêng `NutriMateProductLocal`, nạp SQL B 001–003 và chạy `DB_NAME=NutriMateProductLocal pnpm db:migrate` (5 migration). SQLite A/D dùng thư mục dev riêng. Cấu hình local và dữ liệu nằm trong đường dẫn Git ignore.
- Web và health endpoint dinh dưỡng trả HTTP 200. `pnpm test` đạt 26/26. `node scripts/product-smoke.mjs` đạt cả ba nhóm: phiên và quyền, thực đơn đến nhật ký ăn, vận động đến báo cáo. Script tạo hai tài khoản thử trong môi trường dev riêng. Ollama chạy local và `/api/tags` trả về `qwen2.5:3b`; chưa chạy lại một lượt sinh gợi ý, nhận diện ảnh Gemini hay Android.

## 2026-12-03 — Truy cập MySQL từ Workbench

- Tạo `nutrimate_viewer`@`127.0.0.1` với quyền `SELECT, SHOW VIEW` trên `NutriMateProductLocal` để xem dữ liệu qua MySQL Workbench. Lưu thông số và mật khẩu ngẫu nhiên trong `back_end/.env.workbench.local` (Git ignore, quyền file 0600).
- Xác minh kết nối TCP bằng tài khoản này qua MySQL2: `CURRENT_USER()` trả `nutrimate_viewer@127.0.0.1`, `SHOW TABLES` thấy 21 bảng. MySQL cục bộ dùng cổng 3306. Chưa kiểm tra giao diện MySQL Workbench vì ứng dụng không có trong môi trường này.

## 2026-12-03 — Chẩn đoán đăng ký tài khoản local

- `curl` xác nhận web cổng 5173 và OpenAPI tài khoản cổng 8000 trả 200. Gửi mật khẩu thử 9 ký tự qua `POST /api/auth/register` trên cổng 5173 trả 422 với lỗi trường `password`. Form web đặt `minLength={8}`, còn API yêu cầu 10–128 ký tự. Giao diện chỉ hiển thị thông báo validation chung.
- FastAPI `TestClient` với SQLite tạm xác nhận mật khẩu 10 ký tự đăng ký trả 202 và đăng nhập trả 200. Đăng ký lại cùng email trả cùng phản hồi 202 và tài khoản vẫn dùng mật khẩu ban đầu. Lệnh `.venv/bin/python -m pytest -q tests/test_a1.py` chưa chạy được vì venv thiếu `pytest`.
- Lượt này chẩn đoán theo yêu cầu, chỉ cập nhật nhật ký tiến độ. Chưa có thông báo lỗi từ lần thử của người dùng để đối chiếu với ca đã tái hiện.

## 2026-12-03 — Kịch bản demo tích hợp

- Đối chiếu các màn hiện tại và `scripts/product-smoke.mjs` để soạn luồng mục tiêu → công thức → thực đơn → mua sắm → nhật ký ăn → vận động → tiến độ, dùng tài khoản demo và dữ liệu danh mục Cơm trắng có sẵn.
- Kiểm tra chỉ đọc trên local: web cổng 5173 trả 200, các API tài khoản/công thức/dinh dưỡng/vận động trả 401 khi chưa đăng nhập. `node --test back_end/test/planning-rules.test.ts back_end/test/shopping-rules.test.ts back_end/test/menu-ai.test.ts` đạt cả 3 tệp. Chưa diễn tập lại toàn bộ kịch bản trên trình duyệt hoặc Android trong lượt này.

## 2026-12-03 — Rà soát TypeScript ngoài C1–C3

- Đối chiếu `git ls-files` và lịch sử tích hợp. Các thư mục module độc lập của A dùng JavaScript cho Expo và Python cho API. Các thư mục web/API độc lập của B và D dùng JavaScript/JSX. Android native dùng Kotlin. Web tích hợp dùng TSX cho tài khoản, tiến độ và giao diện nối các module. Commit `cd800a8` do `takara192` đứng tên bổ sung trang tiến độ và các adapter TypeScript.
- Ref `origin/main` sẵn có trong repo chứa commit `cd9fca4` do `Hoang` đứng tên, bổ sung màn mục tiêu, Google, thông báo và logic lịch bằng TypeScript. Đã trích hai blob `models.ts` và `account-a.test.ts` ra thư mục tạm, chạy `node --test` đạt. Không fetch, đổi nhánh hoặc sửa mã nguồn.

## 2026-12-03 — Nguồn đơn vị nguyên liệu C1

- Bản tích hợp đọc `foods` và `food_servings` của B. `GET /api/v1/recipe-foods` trả `g` và các tên khẩu phần theo thực phẩm. Form mặc định `g` khi thêm dòng, khi mở công thức cũ chỉ gợi ý đơn vị đã lưu và đơn vị chuẩn từ snapshot. Preview kiểm hệ số quy đổi và chặn công bố khi đơn vị thiếu hệ số.
- `SELECT` chỉ đọc trên `NutriMateProductLocal` xác nhận Cơm trắng có `1 chén cơm` = 150 g, `1/2 chén` = 75 g. Trứng gà luộc có `1 quả` = 50 g, `2 quả` = 100 g. `node --test back_end/test/recipe-nutrition.test.ts` đạt. Chỉ cập nhật nhật ký.

## 2026-12-03 — Chọn đơn vị nguyên liệu C1

- Thay ô nhập tự do trong `front_end/src/recipes/recipe-form.tsx` bằng `ChoiceField` của NutriMate, hỗ trợ trạng thái validation qua `front_end/src/nutri-controls.tsx`. Form mặc định đơn vị chuẩn cho nguyên liệu mới và giữ đơn vị đã lưu khi chỉnh sửa. Danh sách đầy đủ lấy qua `GET /api/v1/recipe-foods/:id` trong `back_end/src/modules/recipes/recipe-controller.ts`, dùng reader và quyền hiện có. Đơn vị cũ ngoài danh mục vẫn hiển thị để người dùng đổi, còn preview kiểm tra lại hệ số trước khi công bố.
- `pnpm typecheck`, `pnpm --filter @nutrimate/web build`, `pnpm test` (26/26) và `git diff --check` đạt. Kiểm tra HTTP với fixture C1 đạt tra cứu đúng mã, danh sách trùng kết quả tìm kiếm, 401 khách, 422 mã sai, 404 thực phẩm riêng ngoài quyền và 200 chủ sở hữu. Chromium headless với fixture trình duyệt xác nhận tạo mới mặc định `g`, sửa giữ đơn vị cũ, bổ sung lựa chọn danh mục và gửi đúng đơn vị qua preview ở cả hai luồng. Không ghi dữ liệu từ các kiểm tra này vào MySQL local.

## 2026-12-03 — Dữ liệu QA cho C1–C3 trên NutriMate local

- Chạy seed một lần từ `/tmp/nutrimate-product-seed.L3jssG.mjs` qua API local cổng 5173. Tạo tài khoản QA riêng, mục tiêu test 2.100 kcal và 30 công thức dựa trên 12 thực phẩm trong danh mục B. Có 24 công bố, 4 chỉ có bản nháp, 2 lưu trữ. Công thức Cơm gà và bông cải có bản công bố mới, bản nháp riêng và phiên bản cũ vẫn được ghim trong thực đơn. Thông tin đăng nhập nằm trong `back_end/data/product-local/.env.qa.local` (Git ignore, quyền 0600).
- Tạo bốn thực đơn, 25 món mỗi tuần, bắt đầu 16/11, 23/11, 30/11 và 07/12/2026. Xác nhận 14 bữa qua API từ món trong kế hoạch. Tuần 30/11 có lịch sử revision 1–3 và danh sách mua sắm đủ bốn trạng thái, có một lượng mua chỉnh 250,5 g. Danh sách tuần 07/12 ở trạng thái `STALE`. Tuần 14/12 để trống để thử gợi ý; chưa chạy Ollama trong lượt này.
- API đọc lại xác nhận 30 công thức, 100 món và 14 bữa đã ghi. Chromium headless đăng nhập bằng tài khoản QA và kiểm tra dữ liệu thật: công thức, 25 món và 6 bữa đã ghi trong tuần 30/11, trạng thái cần xem lại và lượng mua đã chỉnh. `pnpm test` đạt 26/26. Lượt này chỉ cập nhật nhật ký trong mã nguồn và thêm dữ liệu thử qua tài khoản riêng.

- Khi đối chiếu nhãn trên màn Mua sắm, `revision` và `sourceRevision` lấy từ `ShoppingLists`, còn `planRevision` lấy từ `WeeklyPlans.revision`. Màn hình hiển thị chữ “hiện tại” khi URL thiếu `week` và API xác định tuần theo ngày địa phương. Đây là đối chiếu mã nguồn, chưa truy vấn bản ghi có revision 14.

## 2026-12-03 — Đổi tuần trực tiếp trong Mua sắm

- Tab Mua sắm có nút Tuần trước, Tuần hiện tại và Tuần sau. URL lưu tuần được chọn và hỗ trợ nút Quay lại của trình duyệt. Khoảng ngày thứ Hai–Chủ nhật và liên kết sang Thực đơn tuần lấy từ `weekStart` do API trả về. Đổi tuần tải dữ liệu qua GET, giữ việc làm mới danh sách là thao tác riêng. Cập nhật đặc tả C3 mục 12.2.
- `pnpm typecheck`, `pnpm --filter @nutrimate/web build`, `pnpm test` (26/26) và `git diff --check` đạt. Chromium với API local của tài khoản QA kiểm tra ba nút, tuần trống, lịch sử trình duyệt, URL chọn ngày giữa tuần, phục hồi từ tuần sai, điều hướng không gọi API ghi thực đơn và bố cục 390 px. Chưa chạy Android WebView.

## 2026-12-03 — Chuẩn bị nhánh C1–C3 để chia sẻ

- Chọn `feat/c1-c3-test-workflow` từ snapshot local `8e067a6` theo yêu cầu đưa phiên bản hiện tại lên một nhánh riêng. Xác minh tên nhánh chưa có tại `origin`; cấu hình và thông tin đăng nhập QA local nằm trong Git ignore. Chạy lại `pnpm typecheck`, `pnpm --filter @nutrimate/web build` và `pnpm test` (26/26), đều đạt.

## 2026-12-03 — Chạy dev backend với Node 22

- Thêm `--experimental-strip-types` vào script `back_end` `dev` để Node 22.17 nạp được entrypoint TypeScript khi chạy `npm run dev`. Lệnh khởi động thành công và API báo lắng nghe tại `127.0.0.1:3000`. Chỉ kiểm tra khởi động, không chạy test suite.

## 2026-12-03 — Khởi động API tài khoản local

- Web tích hợp proxy `/api/auth/*` tới A ở cổng 8000; API A chưa chạy nên thao tác đăng ký trên web trả lỗi kết nối chung. Tạo `back_end/account/.venv` bằng Python 3.11, cài `requirements.txt` và khởi động Uvicorn tại `127.0.0.1:8000`.
- `GET /openapi.json` qua API A trả 200; gửi dữ liệu không hợp lệ qua proxy Vite trả 422 cùng lỗi email/mật khẩu mong đợi. Không tạo tài khoản thử. API A được để chạy cho phiên local hiện tại.

## 2026-12-03 — Khởi chạy các backend tích hợp local

- Bật A ở cổng 8000, C ở 3000 với reader tài khoản dùng chung, D ở 3002 và B ở 5000. Health API lần lượt trả 200; readiness C trả 503 do MySQL chưa sẵn sàng.
- Docker Compose tạo container/volume MySQL local nhưng không start được: daemon báo lỗi I/O khi mount rootfs; Docker Desktop sau đó bị kẹt ở trạng thái `starting`. Không chạy migration hoặc seed C/B. Các backend health endpoint vẫn chạy, nhưng luồng cần MySQL chưa sẵn sàng.

## 2026-12-03 — Khôi phục MySQL và backend tích hợp

- Sau khi dung lượng ổ C được giải phóng, khởi động lại distro WSL của Docker Desktop; MySQL 8.4 báo `Healthy`. Tạo `NutriMateDev`/`NutriMateTest`, áp 5 migration C, ba schema SQL B (foods, servings, phân tích ảnh, nhật ký) và seed món dùng chung; MySQL trả 12 món và 24 khẩu phần.
- Khởi động lại launcher tích hợp A/B/C/D và web. A, C readiness/MySQL, B, D và web đều trả HTTP 200. Chưa tạo tài khoản hay món thử trong dữ liệu người dùng.
## 2026-12-03 — Sửa lỗi mã hóa tiếng Việt trong danh mục món ăn

- Khôi phục tên, nhóm dinh dưỡng và khẩu phần của 12 món công khai từ SQL seed gốc bằng kết nối `utf8mb4`; cập nhật tên snapshot nhật ký liên quan tới các món này.
- Đọc lại MySQL xác nhận 12/12 tên và nhóm hiển thị đúng tiếng Việt, đủ 24 khẩu phần. Lúc sửa, cơ sở dữ liệu không có món ăn riêng (`owner_id IS NOT NULL` trả 0).
- API dinh dưỡng cổng 5000 và web cổng 5173 trả HTTP 200. Làm mới trang danh sách món để tải lại dữ liệu đã sửa.
## 2026-12-03 — Rút gọn tên khẩu phần món mẫu

- Bỏ mô tả kích cỡ khỏi các khẩu phần món mẫu: “1 miếng vừa” → “1 miếng”, “1 đĩa nhỏ” → “1 đĩa”, “1 quả vừa” → “1 quả”, “1 củ vừa” → “1 củ”. Xóa lựa chọn “1 quả nhỏ” của chuối để danh sách không có hai dòng trùng nhãn “1 quả”.
- Cập nhật SQL seed, fixture dự phòng và dữ liệu MySQL local; truy vấn lại danh mục xác nhận các tên mới đã có.

## 2026-12-03 — Đối chiếu phạm vi C1–C3 trên Android

- Trên `main` tại `458f9f2`, launcher `ProductActivity` mở giao diện React qua WebView. Sau khi đăng nhập, mục **Kế hoạch** có Công thức (xem, tạo, sửa, chọn đơn vị, xem trước dinh dưỡng, lưu nháp, công bố, lưu trữ), Thực đơn tuần (xem, lập, gợi ý, chỉnh, xem lịch sử, chuyển sang nhật ký ăn) và Mua sắm (đổi tuần trực tiếp, làm mới từ thực đơn, xem nguồn, lọc trạng thái, chỉnh lượng, đánh dấu đã mua). Màn Kotlin C2–C3 trong mã nguồn hỗ trợ xem thực đơn, xem và làm mới danh sách mua, đánh dấu hoặc bỏ đánh dấu đã mua.
- Đối chiếu manifest, điều hướng và mã màn hình. `pnpm test` đạt 26/26 test backend. Môi trường hiện tại chưa có `adb` hoặc emulator để kiểm tra lại giao diện Android. Luồng ghi bữa đã có kết quả smoke trên emulator ngày 2026-12-02.

## 2026-12-04 — Báo cáo đồ án nhóm NutriMate

- Hoàn thành báo cáo Word tại `docs/Bao_cao_do_an_NutriMate.docx` và bản PDF tại `output/pdf/Bao_cao_do_an_NutriMate.pdf`. Báo cáo bám khung ba chương của mẫu, trình bày đều A–D và đối chiếu mã nguồn tại `458f9f2`. Bìa giữ tên đề tài theo báo cáo thiết kế nhóm, chừa thông tin hành chính và thông tin sinh viên chưa chốt.
- Kết quả chạy lại: `pnpm typecheck` và `pnpm --filter @nutrimate/web build` đạt. `pnpm test` 26/26, `pnpm --filter @nutrimate/web test:account` 1/1 tệp, `pnpm --filter @nutrimate/backend test:workout` 39/39. `python -m pytest -q` tại `back_end/account` trên Python 3.12 đạt 190, bỏ qua 1 ca Gemini thật và có 1 cảnh báo deprecation từ Starlette/AnyIO.
- `pnpm db:migrate` áp dụng 5 migration trên schema thử. `pnpm test:sql` đạt 8/8 trên MySQL 26.10.0 ở schema riêng sau khi chạy lại với binary logging tắt trong instance test để ca tạo trigger kiểm chứng rollback chạy được. Kịch bản `scripts/product-smoke.mjs` kèm bước chụp Chromium đạt 3 nhóm kiểm tra tích hợp và chụp 5 màn hình. Báo cáo dùng 4 hình đại diện A–D. Dữ liệu kiểm thử ở thư mục tạm, dịch vụ thử đã dừng.
- Đã render và rà 36 trang A4, kiểm số trang mục lục và đối chiếu 12 hình, 16 bảng với các danh mục tương ứng. Kết quả camera/Android/HTTPS phát hành được trích từ hồ sơ trước đó. Lượt này chạy Chromium trên web, không kiểm lại Android, Gemini thật, FCM thật hoặc Health Connect trên thiết bị có nguồn.

## 2026-12-04 — Đồng bộ bốn API về Node.js, Express và MySQL

- Chuyển A (tài khoản, phiên, hồ sơ, mục tiêu, lịch nhắc, Google và push) sang Express tại `back_end/account/src/`. Chuyển D (buổi tập, nháp, camera, timer, Health Connect và báo cáo) sang MySQL tại `back_end/workout/src/`. Bốn API dùng cùng cấu hình `DB_*`. Giữ các đường dẫn web/Android và quy tắc định danh A qua adapter hiện có.
- Migration `006_account_mysql.ts` và `007_workouts_mysql.ts` bổ sung các bảng A/D. Chuyển launcher, script scheduler, mẫu môi trường và hướng dẫn triển khai. Công cụ `pnpm db:import-legacy` đọc bản sao SQLite theo yêu cầu, giữ ID và phiên bản cũ, rồi nhập trong một giao dịch. Đã nhập thử 4 tài khoản, 6 phiên, 2 buổi tập cùng dữ liệu liên quan từ bản sao tổng hợp vào schema riêng. Tệp dữ liệu đang sử dụng chưa được chuyển.
- Kiểm chứng bằng Node 24.21.0, pnpm 12.23.0 và MySQL 26.10.0 trên loopback riêng. `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build`, `pnpm db:migrate` (7 migration trên schema mới) và `git diff --check` đạt. `pnpm test` 26/26, `pnpm test:sql` 8/8, backend `test:workout` 39/39, backend `test:account` 3/3 và web `test:account` 6/6.
- Khởi động đủ bốn API và web bằng `pnpm dev:product`. `scripts/account-a-smoke.mjs` và `scripts/product-smoke.mjs` đạt trên dữ liệu thử. Đã chạy lệnh `schedule:account` và ca retry outbox bằng sender giả lập. Chưa xác nhận Google, SMTP, FCM/Gemini thật hoặc build/chạy lại Android trong lượt này. Bộ pytest cũ được gỡ cùng backend Python. Kết quả Express hiện hành đến từ các ca Node và smoke nêu trên.

## 2026-12-04 — Sắp xếp mã nguồn theo frontend, backend và Android

- Chuyển web tích hợp vào `frontend/web/`, cùng tầng với `frontend/account/`, `frontend/nutrition/` và `frontend/workout/`. Chuyển bốn API vào `backend/{account,nutrition,planning,workout}/`, dùng chung migration và tiện ích MySQL trong `backend/db/`. Dự án Gradle nằm trong `android/`. Giữ các biến môi trường và tệp dữ liệu local trong Git ignore.
- Cập nhật đường dẫn import, cấu hình workspace và lockfile, điểm chạy Vite/Express, bài kiểm thử, Compose, Caddy và tài liệu. Web build ra `frontend/web/dist/`. Bộ giao thức API và schema nghiệp vụ giữ theo bản trước khi chuyển thư mục.
- `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build`, `pnpm build:apps` và `git diff --check` đạt. Các test đạt gồm backend C 26/26, SQL 8/8, backend A 3/3, backend D 39/39, web A 6/6, web D 9/9 và Expo A 7/7.
- Áp 7 migration và 3 tệp SQL của B trên MySQL 26.10.0 riêng. Hai script `scripts/account-a-smoke.mjs` và `scripts/product-smoke.mjs` đạt qua launcher mới. Xác nhận tiến trình C chạy từ bản biên dịch, D phục vụ được bản build web riêng. `docker compose config --quiet` và `caddy validate` đạt. Chromium mở 6 màn A–D từ bản build do Caddy phục vụ. Dừng các dịch vụ thử sau khi kiểm tra.
- `./android/gradlew -p android :app:assembleFullDebug` đạt với Gradle 9.8.2, daemon JDK 25, SDK Platform 37 và Build Tools 36.0.0 trong môi trường tạm. APK nằm trong `android/app/build/outputs/apk/full/debug/`. ADB không thấy thiết bị hoặc emulator để kiểm tra khi chạy app.
- `./android/gradlew -p android :app:testFullDebugUnitTest` đạt 42/42 ca, gồm 12 lớp test.

## 2026-12-04 — Chạy lại sản phẩm để xác minh lệnh khởi động

- Checkout hiện tại dùng `backend/`, `frontend/` và bốn API Node.js. `pnpm install --frozen-lockfile` ban đầu gặp lỗi khóa store do sandbox chỉ đọc; chạy lại với quyền truy cập cache hoàn tất, lockfile giữ nguyên.
- MySQL hệ thống đang chạy. Database dev `NutriMateProductLocal` có 5 migration trước kiểm tra; `DB_NAME=NutriMateProductLocal pnpm db:migrate` áp dụng thêm 2 migration A/D. Khởi động bằng `NUTRIMATE_PLAN_PORT=3010 node --env-file=backend/.env.product.local scripts/dev-product.mjs`. Web trả HTTP 200 ở cổng 5173, Nutrition health trả 200, A/C trả 401 cho khách chưa đăng nhập như dự kiến.
- `node scripts/product-smoke.mjs` đạt 3 nhóm: phiên và quyền, danh mục → kế hoạch → bữa ăn, vận động → báo cáo → dẫn chứng. Script tạo tài khoản và dữ liệu thử trong schema dev này. Launcher báo `account/.env not found` vì cấu hình riêng là tùy chọn; API A vẫn khởi động và smoke đạt.
- Dừng launcher bằng Ctrl+C. Một tiến trình Node `--watch` in assertion `FSEventWrap::GetInitialized` khi đóng watcher, nhưng launcher thoát mã 0 và cả năm cổng web/API đều ngừng phản hồi. Chưa kiểm gợi ý Ollama, Gemini hoặc Android trong lượt này.

## 2026-12-04 — Bộ dữ liệu kiểm thử đa phân hệ cho một tài khoản dev

- Trên schema dev `NutriMateProductLocal`, tạo tài khoản test theo email và mật khẩu người dùng cung cấp qua API đăng ký. Mật khẩu chỉ gửi tới API, không ghi vào Git hoặc tài liệu. Tạo hồ sơ, hai phiên bản mục tiêu và hai quy tắc nhắc lịch.
- Qua API C1, tạo 15 công thức từ 12 thực phẩm danh mục B: 12 công thức đang công bố, hai công thức chỉ có bản nháp, một công thức lưu trữ. Một công thức đang công bố còn có bản nháp sửa mới để kiểm lịch sử phiên bản.
- Qua API C2/C3, tạo ba tuần bắt đầu 30/11, 07/12 và 14/12/2026 với tổng 61 mục thực đơn, sáu bữa xác nhận từ kế hoạch. Làm mới hai danh sách mua (24 dòng), đánh dấu hai dòng đã mua và chỉnh một lượng thành 250,5 g; danh sách tuần thứ ba vẫn `STALE` để thử thao tác làm mới.
- Qua API B/D, tạo thêm ba bữa ghi tay, 30 lần ghi nước và năm buổi tập trong các ngày 30/11–04/12. Một yêu cầu bài tập lúc đầu bị từ chối 422 vì thời gian ở tương lai; các buổi sau được đặt trong ngày hợp lệ. Kiểm tra đăng nhập, đọc thực đơn, nhật ký, báo cáo vận động, nhắc lịch và đếm trực tiếp trên MySQL: 15 công thức, ba tuần, 61 mục, 24 dòng mua, chín bữa, 30 lần uống nước, năm buổi tập, hai quy tắc nhắc lịch. Chưa tạo dữ liệu ảnh AI hoặc xác nhận tích hợp ngoại vi.
- Phiên Vite ở cổng 5173 đã tồn tại trước thao tác; launcher khởi động thêm bị khóa cổng và tự thoát. Dữ liệu được nạp qua phiên đang chạy, không dừng tiến trình có sẵn.

## 2026-12-03 — Tập cùng HLV bản đầu

- Android có lối vào **Vận động → Tập cùng HLV**. Camera dựa vào tư thế bắt đầu nhìn ngang để tự chọn squat hoặc chống đẩy. Người dùng có thể sửa lựa chọn trước hiệp. Sau đếm ngược, thuật toán `nm-motion-3` ghi chu kỳ quan sát được, đánh giá biên độ và tư thế cuối lần, đồng thời nhắc bằng chữ và giọng cục bộ. Với chống đẩy, ứng dụng có thể nhắc chỉnh đường hông trong pha đẩy lên. Tiêu chí và ngưỡng đang ở mức thử nghiệm.
- Sau khi xác nhận, hiệp được thêm vào bản nháp Vận động. Có thể tập nhiều hiệp, chọn tiếp tục hiệp đang dở và lưu hoàn chỉnh. Android và web đọc cùng số đếm gốc, số người dùng xác nhận và nhận xét từng lần từ API D. Phân tích camera cũ tiếp tục được đọc theo phiên bản đã lưu.
- Schema D lên 5, thêm kết quả kcal cho các hiệp HLV. Backend dùng thời gian chuyển động có đủ dữ liệu đánh giá, cân nặng từ hồ sơ A và MET 3,0 theo mã `02056` của Adult Compendium 2024. Hiển thị phần kcal tăng thêm so với khi nghỉ. Thiếu cân nặng hoặc dữ liệu chuyển động thì hiển thị lý do. Số đã lưu giữ cân nặng làm căn cứ. Dữ liệu đầu vào chỉ gồm tóm tắt từng hiệp.
- Đã build APK Full Debug và web. Trước khi người dùng yêu cầu dừng kiểm thử, bộ test Android Full Debug, 40 ca API D và 9 ca web D đã qua. Chưa đối chiếu khả năng nhận diện, độ chính xác đếm và lời nhắc trên clip người tập thật.

## 2026-12-03 — Vận động theo mục tiêu và giáo án

- Web và Android mở Vận động tại **Buổi hôm nay**. Người dùng đặt mục tiêu tập, trình độ, thời gian và ngày rảnh. D chọn một trong sáu giáo án định sẵn, hỗ trợ bản 10 phút và dời buổi trong cùng tuần. Thư viện, nhật ký và Health Connect có lối vào riêng.
- Buổi được giao lưu lại thứ tự bài, số lần hoặc số giây và thời gian nghỉ. Android mở camera hoặc đồng hồ theo bước đã giao. HLV hướng dẫn squat/chống đẩy góc ngang, đếm và góp ý bằng giao diện/giọng thiết bị. Kết quả từng bước lưu trên server và có thể tiếp tục. Trình duyệt có đồng hồ đi bộ và cách xác nhận kết quả bằng tay. Bài camera ngoài squat/chống đẩy tiếp tục nằm trong luồng ghi riêng.
- Kết thúc lưu một buổi tập vào nhật ký và cập nhật tiến độ theo mục tiêu tuần. Phân biệt hoàn thành, một phần và dừng. Tổng kết kcal dựa trên thời lượng có dữ liệu từ camera hoặc đồng hồ, cân nặng A và MET tham chiếu theo bài. Giáo án và kết quả lịch sử được giữ theo từng buổi. Schema SQLite D lên 6, thêm mục tiêu, lịch và kết quả từng bước.
- TypeScript, build Vite và đóng gói Android Full Debug thành công. Bỏ qua chạy test và kiểm chứng động tác thật theo yêu cầu người dùng.

## 2026-12-04 — Chuẩn hóa backend A–D và Android native

- Backend sản phẩm chạy một tiến trình Express. Tuyến công khai giữ tiền tố hiện có. B/C/D dùng hợp đồng phiên nội bộ do A cung cấp. Scheduler A dùng chung vòng đời tiến trình. Giữ cấu hình chạy riêng cho từng phân hệ khi phát triển.
- Web React dùng một API upstream. App Android khởi động vào màn native, dùng phiên Bearer riêng theo thiết bị và tổ chức màn hình theo tính năng. Đã nối các luồng A, B, C và D với API hiện có, tái sử dụng nhật ký vận động, camera, timer, Health Connect và xem thực đơn native.
- Không tạo hoặc áp migration. Giữ các tệp schema và thay đổi giáo án có trước trong checkout.
- `pnpm typecheck` và `pnpm build` đạt. Launcher trả 200 cho web và `/healthz`. API A, B, C, D và tiền tố Android D trả 401 khi không có phiên. Dùng cấu hình smoke không trỏ tới CSDL người dùng, readiness MySQL trả 503 như dự kiến. Chưa kiểm chứng luồng đăng nhập hoặc ghi dữ liệu trên MySQL thật trong lượt này.
- `:app:assembleFullDebug` và `:app:assembleCoreDebug` đạt. Cài Full Debug lên emulator và mở thành công màn đăng nhập native. Cây giao diện có trường email/mật khẩu và không có WebView. Phạm vi kiểm tra này chưa bao gồm Google, FCM hay Health Connect với nguồn thật.

## 2026-12-05 — Bổ sung khu vực quản trị web và API

- Đồng bộ main bằng fast-forward từ `cd9fca4` tới `f9c1424`. Giữ cấu trúc Express A–D, MySQL và giao diện sản phẩm hiện hành. Yêu cầu mới của người dùng mở rộng phạm vi sang quản trị toàn hệ thống.
- Thêm `/admin` với sáu màn: tổng quan, tài khoản/phiên/quyền, thực phẩm/khẩu phần dùng chung, xem và kiểm duyệt công thức, danh mục bài tập và nhật ký quản trị. Có tìm kiếm, lọc, phân trang, biểu mẫu, xác nhận, trạng thái tải/lỗi và điều hướng trên màn nhỏ. Menu chỉ xuất hiện với admin.
- API quản trị tích hợp qua account app vào backend sản phẩm; mọi endpoint kiểm phiên và quyền từ database. Migration 009 bổ sung role/trạng thái user, trạng thái/revision food, audit và khóa singleton. Cấp quyền ban đầu bằng CLI cho tài khoản có sẵn, thu hồi phiên cũ và ghi audit; không có mật khẩu hay tài khoản admin mặc định.
- Khóa tài khoản thu hồi phiên và chặn cả xác minh A–D, tạo phiên Google và scheduler. Không tự khóa/hạ quyền; giao dịch kiểm lại quyền dưới khóa để ngăn hai admin hạ quyền nhau. Thay đổi dữ liệu và audit cùng giao dịch; revision/previous trả 409 khi dữ liệu đã đổi. Không trả password hash, token/digest hoặc provider secret qua API quản trị.
- Danh mục B/C bỏ qua thực phẩm ngừng hoạt động; adapter C trả revision thực phẩm thật. Giữ nguyên snapshot công thức, thực đơn và bữa đã ghi. Kiểm duyệt lưu trữ công thức, không xóa lịch sử. Mã bài tập và cách đo không cho sửa. Scheduler không tạo/gửi nhắc lịch cho tài khoản bị khóa.
- Tài liệu vận hành/cấp quyền/payload và giới hạn tại `docs/ADMIN.md`, liên kết từ README. Không ghi email/mật khẩu thật vào Git.
- Kiểm chứng Node 24.22.3, pnpm 12.23.0, MySQL 8.4 local: `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm build` đạt. Backend admin 17/17, A 3/3, D 40/40, C 26/26; SQL 8/8; web A 6/6 và web D 9/9. Test DB dùng schema `NutriMateTest_...` riêng trên loopback. SQL phát hiện lỗi rollback 009 khi chưa có bảng B; đã sửa guard và chạy lại đạt trên schema mới trống.
- `scripts/product-smoke.mjs` đạt ba nhóm A–D; `scripts/account-a-smoke.mjs` đạt ba nhóm A1–A3 qua phiên web/Express với schema test. Không bật AI thật. Trình duyệt kiểm tra đăng nhập tài khoản tổng hợp, dashboard, thêm thực phẩm qua modal, xem phiên tài khoản và audit; dữ liệu UI test nằm trong schema riêng. Chưa kiểm Android, Google provider, SMTP hoặc FCM thật trong lượt này.
- Môi trường local: đã sao lưu MySQL trước nâng cấp; sau xác nhận riêng của người dùng, nhập dữ liệu từ snapshot SQLite bằng công cụ legacy chính thức vào các bảng A/D đang trống. Giữ nguyên ID/hash mật khẩu/nguồn SQLite; đã cấp admin cho tài khoản được chỉ định. Bản sao chứa dữ liệu thật nằm trong thư mục data bị Git ignore. Các tiến trình UI test đã dừng; launcher sản phẩm chạy web 5173/API 3000. HTTP web/health/readiness trả 200, guest admin API trả 401. Chưa commit/push các thay đổi admin.

## 2026-12-05 — Sửa callback Google local sau khi hợp nhất Express

- Người dùng gặp `localhost refused to connect` sau xác minh Google vì OAuth client hiện tại trả về cổng 8000, trong khi sản phẩm mới chỉ lắng nghe 3000/5173.
- Thêm listener tương thích trong cùng tiến trình sản phẩm khi `NODE_ENV=development`, đã cấu hình Google và callback HTTP loopback ở cổng riêng. Listener chỉ bind `127.0.0.1`, chỉ nhận GET callback/authorize, dùng lại account app, state/cookie/PKCE và dữ liệu phiên chung. Giữ URI Google đã đăng ký, không đưa secret vào mã nguồn; không mở các API khác trên cổng phụ. Đóng listener cùng vòng đời sản phẩm. Production/HTTPS hoặc callback cùng cổng API/web không mở listener phụ.
- Đổi web return mặc định và mẫu cấu hình sang `http://localhost:5173/account`, cập nhật hướng dẫn PRODUCT_RELEASE. Sau lỗi callback, bắt đầu lại từ trang đăng nhập thay vì dùng URL chứa code cũ.
- Kiểm thử tài khoản/OAuth 5/5 đạt trên schema regression riêng; hai ca loopback tiếp tục đạt sau thêm guard chỉ bật khi có Google credentials. HTTP callback cổng 8000 trả 303 về trang tài khoản với lỗi state khi không có state (đúng), route admin trên cổng phụ trả 404, readiness sản phẩm trả 200. Chưa thực hiện xác minh Google thật thay người dùng.

## 2026-12-05 — Tách khu vực quản trị khỏi giao diện người dùng

- Theo yêu cầu mới, `/admin/*` được định tuyến vào `AdminShell` độc lập trước khi render layout người dùng. Admin có sidebar sáu chức năng, topbar, thông tin tài khoản và đăng xuất riêng; không còn hiển thị thanh điều hướng Hôm nay/Dinh dưỡng/Kế hoạch/Vận động/Tiến độ trong quản trị.
- Thêm `/admin/login` với Google/mật khẩu, dùng cùng thành phần và phong cách UI user; guest truy cập URL quản trị được chuyển tới trang đăng nhập riêng. Thành viên không có quyền thấy thông báo từ chối. Sau đăng nhập mật khẩu giữ đường dẫn quản trị hợp lệ trước đó; Google lưu đích quay lại admin qua lần chuyển hướng, bao gồm hiển thị lỗi OAuth ở trang đăng nhập admin. `/account?next=admin` cũ chuyển sang trang mới.
- Khu vực user giữ năm mục chính. Tài khoản admin có nút biểu tượng trên topbar để chuyển sang quản trị; admin có nút Về ứng dụng. Dùng chung tài khoản/phiên/API và phân quyền hiện hành, không thay schema hoặc cấp thêm quyền.
- Dùng lại màu sắc, font, card, modal và biểu mẫu user. Điều hướng admin trên màn nhỏ dùng ngăn riêng, đóng bằng chọn mục, overlay hoặc Escape; menu đã đóng được ẩn khỏi accessibility tree. Dừng polling inbox cá nhân trong khu vực quản trị.
- `pnpm --filter @nutrimate/web typecheck` và build đạt. Kiểm tra trình duyệt với phiên hiện tại: dashboard/tài khoản dùng shell riêng, chuyển về user chỉ có năm mục, mở lại admin thành công. Kiểm tra viewport 390 px: mở/chọn mục/đóng/Escape hoạt động và khôi phục kích thước mặc định. Phiên guest ở host loopback khác được chuyển từ `/admin/users` tới `/admin/login`, hiển thị Google/mật khẩu không có menu user. Không đăng xuất hoặc thay dữ liệu tài khoản thật khi kiểm tra.
- Build web cuối và bộ kiểm thử web A 6/6 đạt; `git diff --check` sạch sau chuẩn hóa dòng cuối CSS.

## 2026-12-05 — Bổ sung CRUD trong khu vực quản trị

- Thêm API/UI tạo tài khoản với tên, email, mật khẩu ban đầu, vai trò và trạng thái; chỉnh tên/email; DELETE xóa mềm và khôi phục qua trạng thái. Tái sử dụng Argon2 của A; không trả/lưu mật khẩu vào audit. Đổi email thu hồi phiên và hết hạn reset cũ; chặn đổi trực tiếp email đang liên kết Google. Giữ chặn tự xóa/hạ quyền và mất admin cuối cùng.
- Danh mục thực phẩm có nút/API DELETE xóa mềm, kiểm revision, không xóa khẩu phần hay snapshot và không sửa/xóa thực phẩm riêng của thành viên. Có khôi phục qua form. Danh mục bài tập hỗ trợ POST tạo mã/cách đo, sửa nội dung, DELETE xóa mềm và khôi phục; mã/cách đo không được thay sau tạo. Bài mới hỗ trợ ghi tay, camera/timer chỉ có cho mã đã tích hợp.
- Công thức có màn CRUD riêng trong admin: tạo công thức hệ thống từ nguyên liệu dùng chung (tìm kiếm/phân trang), lượng/đơn vị/khẩu phần/loại bữa/hướng dẫn; lưu nháp/công bố; sửa bằng phiên bản mới; xem bản nháp/bản công bố, xóa mềm và khôi phục. Backend dùng lại RecipeService/calculateRecipeNutrition và Repository, giữ ownership hiện tại khi sửa công thức cá nhân, giữ bản công bố khi lưu nháp và giữ toàn bộ snapshot/phiên bản đã tham chiếu. Chặn nguồn riêng/không hoạt động khi tạo nội dung hệ thống, không nhận tổng kcal từ client.
- Mọi CRUD mới nằm dưới middleware admin và adminWrite: kiểm lại quyền trong giao dịch, audit cùng giao dịch, revision/previous cho cập nhật/xóa. Xóa mềm dùng cột trạng thái/archivedAt đã có, không thêm migration. Audit và dashboard vẫn chỉ đọc. Cập nhật `docs/ADMIN.md`; trình bày lỗi field_errors dạng mảng rõ hơn trong UI.
- Node 24.22.3/pnpm 12.23.0: typecheck backend/web và build toàn bộ đạt; build web cuối đạt. Bộ admin 24/24 (gồm CRUD user/food/exercise/recipe, bảo mật, phục hồi, ownership và phiên bản), A 5/5, C 26/26, web A 6/6 đạt. Schema test `NutriMateTest_admin...` và `NutriMateTest_regression...` tách khỏi dữ liệu đang sử dụng.
- Preview riêng 5174/API 3001: trình duyệt tạo/xóa mềm bài tập; tạo/xem/sửa/xóa/khôi phục công thức và mở form tạo user. Công thức 200 g cơm, hai phần hiển thị tổng 260 kcal, 5,4 g đạm, 56,4 g carb, 0,6 g béo. Chỉ dùng dữ liệu tổng hợp, không đổi tài khoản thật. Không nhập mật khẩu mới qua browser; tạo user/đăng nhập kiểm qua API test.
- Smoke sản phẩm A–D và smoke A1–A3 đều đạt. Sửa giả định smoke cũ “đúng 9 bài tập” thành kiểm tra mã duy nhất, cách đo hợp lệ và squat fixture, vì admin nay có thể thêm bài tập. Các tiến trình preview/API test được dừng sau kiểm tra. Sản phẩm chính 5173/3000 vẫn chạy, readiness trả 200. Chưa commit/push các thay đổi CRUD mới.

## 2026-12-05 — Xác thực Gmail bắt buộc cho đăng ký mới

- Người dùng chốt chỉ nhận @gmail.com và mã xác thực; Google OAuth đã xác nhận email thì không cần mã bổ sung. Ghi quyết định trong DECISIONS và quy trình/SMTP/API tại EMAIL_VERIFICATION.md. Tài khoản cũ giữ quyền truy cập, không bị ghi giả email_verified_at hoặc khóa hàng loạt.
- Migration 010 thêm cờ chờ, thời điểm xác thực và bảng challenge OTP. Đã sao lưu MySQL trước nâng cấp, `pnpm db:migrate` ghi nhận thêm một migration. Mã 6 số CSPRNG, HMAC bằng secret server, hiệu lực 10 phút, một lần dùng, khóa sau 5 lần sai, cooldown 60 giây và 5 lần gửi/giờ, giới hạn IP. Gửi lỗi/chưa cấu hình trả 503 và không kích hoạt. Không có mã rõ qua API/log/database sản phẩm.
- Thêm đăng ký chờ, xác thực, gửi lại, yêu cầu mã bằng Gmail/mật khẩu. Chặn tạo/xác minh phiên A–D và scheduler khi chưa xác thực. Không cho client tự đặt cờ xác thực. Đổi email và tài khoản admin tạo cũng phải xác thực, giữ kiểm quyền và audit CRUD. Mật khẩu chờ được băm, xác thực thành công không tự đăng nhập.
- Google giữ kiểm chữ ký ID token/audience/nonce/email_verified, chỉ tạo user mới với Gmail. Chủ Gmail đăng nhập Google vào một đăng ký còn chờ sẽ không kế thừa mật khẩu do người đăng ký trước đặt; hủy challenge/reset/phiên cũ trong cùng giao dịch. Các tài khoản đã có phương thức liên kết vẫn giữ quy tắc liên kết trước đây.
- Web có màn OTP và cooldown, lưu lượt chờ trong sessionStorage để tiếp tục sau refresh. Android native và Expo có nhập mã/gửi lại/nhận mã từ đăng nhập. Kiểm JSX Expo bằng TypeScript parser đạt. Root typecheck/build cuối đạt. Thêm `pnpm email:check` chỉ kiểm kết nối và auth SMTP, không gửi mail hoặc in secret.
- Kiểm thử: account 15/15 (OTP, hết hạn, giới hạn, SMTP lỗi, mã dùng lại, đồng thời, Google và đăng ký trước, scheduler, phiên cũ); admin 24/24; SQL 8/8 gồm migration/rollback; Expo 7/7. UI trên schema riêng đã thử đăng ký Gmail tổng hợp, nhập sai bị từ chối, nhập đúng, rồi đăng nhập vào hồ sơ. Mailbox test được tiêm trong factory và ghi trong data ignore; không gửi tới Gmail thật.
- Smoke A–D và A1–A3 đạt với fixture đã xác thực trong schema test. Hai script smoke nay yêu cầu NODE_ENV=test và database NutriMateTest... loopback, tạo fixture trực tiếp bằng helper DB; không đưa email giả vào SMTP, không có cờ HTTP bỏ qua xác thực ở sản phẩm. Dịch vụ test đã dừng, sản phẩm 5173/3000 còn chạy; readiness và email/config 200, callback 8000 trả 303 cho yêu cầu không có state.
- Kiểm tra Android offline chưa biên dịch được Kotlin: sau khi wrapper tải Gradle, AGP com.android.application:9.4.1 không có trong cache offline. Không xác nhận APK/thiết bị trong lượt này.
- Cấu hình local có JWT_SECRET ngẫu nhiên ổn định trong file ignore, giữ nguyên Google credentials. SMTP_HOST/PORT đã chuẩn bị; SMTP_USER/FROM/PASSWORD còn trống ở lần kiểm tra cuối. Người dùng yêu cầu hướng dẫn và đã được chỉ vị trí ba dòng cần điền, không gửi mật khẩu vào chat. Vì vậy chưa kiểm gửi/nhận Gmail thật; đăng ký mật khẩu trên sản phẩm cố ý trả lỗi dịch vụ chưa sẵn sàng cho tới khi cấu hình sender xong. Chưa commit/push các thay đổi mới.


## 2026-12-05 — Kiểm tra SMTP và chuẩn bị phát hành main

- Đã cấu hình sender Gmail trong file local bị Git ignore. `email:check` xác nhận kết nối TLS và xác thực SMTP thành công, không gửi email. Backend đã nhận cấu hình: email_delivery_available=true, readiness HTTP 200. Chưa xác nhận thư vào hộp thư Gmail thật.
- Chuẩn bị commit các thay đổi CRUD admin và xác thực Gmail lên main theo yêu cầu. Giữ thông tin đăng nhập, địa chỉ sender thật, dữ liệu và log ngoài Git; giới hạn kiểm chứng Android vẫn như mục trên.

## 2026-12-05 — Vận động Bước 1 · Nền móng và Quản lí

- Thêm thư viện bài tập riêng ở web và Android, quản lí bài/biến thể và chương trình mẫu trên web, dùng phiên A. Cấp quyền Admin tạm bằng cấu hình server phục vụ dev/demo trong khi nhóm hoàn thiện Admin chính thức.
- Migration 009 thêm mô hình chương trình có bản nháp và phiên bản công bố, bản chụp bài/biến thể, buổi kiểm tra dùng chung cho các nhóm lịch và trạng thái tạm dừng gán mới khi tham chiếu biến thể ngừng dùng.
- Áp dụng 9 migration lên schema demo tách riêng trên MySQL 8.4.13. Seed báo 15 bài và 9 chương trình. 29 clip động tác MP4 có nguồn và mốc cắt. Có tài khoản A demo cho hai vai trò trong schema này.
- Build web và Android Full Debug thành công. Bỏ qua chạy bộ kiểm thử theo yêu cầu cuối của người dùng. Tài liệu nghiệp vụ, ERD, tuần tự và bàn giao ở `docs/Van_dong/03_Buoc_1_Thiet_ke_va_ban_giao.md`.

## 2026-12-05 — Tích hợp Vận động vào Admin chung

- Fast-forward main tới `e7ccded`, giữ thay đổi Vận động. Hai màn quản lí vào /admin, dùng xác thực và kiểm quyền của Admin chung. Ghi nội dung và audit trong cùng giao dịch. Danh mục Vận động của người tập ở /workout/library.
- Áp migration Admin trên schema demo đã có thư viện và chương trình, cấp vai trò Admin thật cho tài khoản demo bằng CLI của nhóm. Dashboard dùng được với schema B đã khởi tạo.
- Build backend và web, TypeScript web và 18/18 ca `pnpm test:admin` đạt. Smoke API trên schema demo xác nhận đăng nhập theo vai trò, catalog, chương trình, dashboard, CSRF, lý do thay đổi và từ chối đường ghi placeholder cũ.

## 2026-12-05 — Tên hiển thị Vận động

- Dùng **Thư viện bài tập** và **Chương trình mẫu** trên giao diện người tập, Android và Admin. Nhật ký quản trị hiển thị tên thao tác bằng tiếng Việt.
- Đường dẫn chính là `/workout/library`, `/admin/workout-library` và `/admin/workout-programs`. Mã nguồn, tên bảng và mã thao tác dùng tên Vận động thống nhất.
- Smoke API đọc được 15 bài và 9 chương trình qua cả hai đường dẫn, tài khoản người tập nhận 403 khi gọi API quản trị.

## 2026-12-05 — Chuẩn hóa phân hệ Vận động

- Đổi tên mô-đun thư viện, tài nguyên video, mã thao tác quản trị, lệnh seed và tài liệu thiết kế theo quy ước tên Vận động. API thư viện dùng `/api/workout/library`, API quản trị dùng `/api/admin/workout`.
- Migration 010 đổi tên 7 bảng trên schema demo riêng. Đối chiếu từng dòng với bản sao lưu, giữ nguyên nội dung thư viện, chương trình, buổi, bài và khóa ngoại. Smoke API xác nhận 15 bài, 9 chương trình, quyền Admin và clip ở đường dẫn mới.
- Bộ tài liệu nghiệp vụ, thiết kế và báo cáo của phân hệ được cập nhật ở `docs/Van_dong/`. Đã rà phần văn bản trích xuất của 5 PDF trong workspace, không có tên phân hệ cũ cần thay.

## 2026-12-05 — Vận động · Chức năng 1 Lập kế hoạch tập luyện

- Thêm API hồ sơ, đề xuất, kế hoạch, lịch tuần và set tập. Migration 011 tạo bảy bảng. Kế hoạch lưu cả bản đầy đủ/ngắn, bản chụp gốc, thứ tự buổi, phiên bản và khóa gửi lại. Sửa phạm vi, khôi phục, đổi nhánh và ghi tiến độ qua điểm nối đều dùng giao dịch.
- Web và Android mở Vận động vào lịch tập; luồng tập hướng dẫn có sẵn có lối vào riêng. Hồ sơ đọc cân nặng và mục tiêu năng lượng A. Giờ nhắc lưu theo lộ trình. Chạy buổi kế hoạch thật và gửi thông báo thực hiện ở các bước tương ứng.
- Migration trên MySQL demo thành công. Kiểm thử tích hợp MySQL 5/5 nhóm ca đạt; TypeScript, Vite và Android Full Debug build đạt. Edge headless kiểm tra tạo, chỉnh, xếp set và đổi kế hoạch. Android emulator đọc cùng tài khoản, kế hoạch, set và lịch sử, sau đó lưu cài đặt và quyết định bắt đầu kế hoạch theo mục tiêu mới. API web đọc lại đúng dữ liệu sau thao tác Android. Chi tiết tại `docs/Van_dong/Chuc_nang_1_Lap_ke_hoach/05_Hien_thuc_va_kiem_thu.md`.

### 05/12/2026 — Buổi tập, AI và tiến bộ trên Android/web

- Buổi tập dùng snapshot và checkpoint có mã lệnh. MySQL ghi kết quả và con trỏ kế hoạch trong cùng giao dịch. Android lưu gói trước khi tập offline và đồng bộ khi có mạng.
- CameraX và webcam đọc landmarks bằng MediaPipe. Bộ đếm dùng chung xử lý tám bài chính, bảo toàn kết quả gốc khi sửa số xác nhận.
- Có nhật ký, thống kê theo kỳ, điều chỉnh và hoàn tác, bài kiểm tra và gợi ý mốc, thống kê Admin, nhắc lịch qua A và hợp đồng kcal theo ngày cho B. Màn Hôm nay dùng tiến độ từ buổi thực tế.
- MySQL 10 ca, web 19 ca, Android Full 46 unit test. Edge và emulator kiểm tra bài Thông thường, offline Android → web, chuyển điều khiển web → Android, mở pipeline camera giả lập, thống kê và quyền Admin. Kết quả đếm trên người thật chờ lấy mẫu và đối chiếu độc lập.
- Xem `docs/Van_dong/04_Hien_thuc_va_kiem_thu.md` để chạy demo, rà hợp đồng và xem ERD hiện thực.

## 2026-12-05 — Đồng bộ giao diện Vận động Android với web

- Android dùng bảng màu NutriMate, thẻ nội dung và điều hướng Lịch tập, Buổi tập, Nhật ký, Tiến bộ và Thư viện theo web. Lịch tuần xếp dọc trên điện thoại. Màn chạy buổi, nhật ký và thống kê dùng chung kiểu thẻ và nút với màn kế hoạch.
- `assembleCoreDebug` và `assembleFullDebug` đạt. `testFullDebugUnitTest` đạt 46/46. Emulator API 37 dùng dữ liệu demo để kiểm tra đổi tuần, Nhật ký, Tiến bộ, Thư viện và mở buổi ở chế độ Thông thường. Kiểm tra lần này tập trung vào giao diện và đồng hồ đếm ngược trên emulator.
- Cập nhật mục 3.4.4 và Hình 3.11 trong báo cáo Word của nhóm. Render trước và sau đều có 71 trang vật lý. Hai trang có thay đổi được rà trực quan.
