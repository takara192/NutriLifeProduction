# NutriMate

Web React và API Express dùng TypeScript trong cùng pnpm workspace. Ứng dụng Kotlin trong `Android/` chạy bằng Gradle.

## Chạy NutriMate trên máy phát triển

Cần Node.js 24, pnpm 12.23.0 và MySQL/InnoDB. Compose cung cấp MySQL 8.4 LTS; bộ tích hợp cũng đã chạy trên MySQL Community Server 8.0.46. [MySQL trên Docker](https://dev.mysql.com/doc/refman/8.4/en/docker-mysql-getting-started.html)

1. Chạy `pnpm install --frozen-lockfile` từ thư mục gốc.
2. Tạo `back_end/.env` từ `back_end/.env.example` và điền `DB_PASSWORD`. Container cục bộ dùng tài khoản `root`; có thể đổi `DB_PORT` nếu cổng 3306 đã được sử dụng.
3. Khởi động MySQL và chuẩn bị database.

   ```sh
   docker compose --env-file back_end/.env up -d --wait
   pnpm db:setup:local
   pnpm db:migrate
   pnpm db:seed:c2-demo
   pnpm dev
   ```

Web mở ở `http://localhost:5173/recipes`. Với `C1_DEV_FIXTURES=true` trong mẫu env, chọn **Demo 1** hoặc **Demo 2** để thử tạo công thức và kiểm tra phân quyền. `db:seed:c1-demo` nạp hai công thức mẫu chỉ đọc. Lệnh `db:seed:c2-demo` nạp hai món C1 và một món bữa sáng cho lịch tuần. Phiên, danh mục, mục tiêu và nhật ký demo chỉ được nối khi backend chạy ở chế độ development trên loopback.

Vite tự tải lại thay đổi giao diện. Khởi động lại tiến trình dev sau khi sửa mã backend.

Vite chuyển `/api` tới `http://127.0.0.1:3000`. Nếu đổi `API_PORT`, đặt `API_PROXY_TARGET` tương ứng trong `front_end/.env.local`. `GET /api/v1/ready` trả `200` khi MySQL phản hồi và `503` khi chưa kết nối được. `GET /api/v1/health` kiểm tra tiến trình API.

Khi dùng MySQL có sẵn trên máy, bỏ bước `docker compose`, điền host/port/tài khoản/mật khẩu vào `back_end/.env`, rồi chạy `pnpm db:setup:local`, `pnpm db:migrate` và seed. `db:setup:local` chỉ chạy trên loopback trong development, tạo `NutriMateDev` và `NutriMateTest` nếu chưa có. Với server được cấp sẵn database, bỏ bước setup và dùng `DB_NAME` tương ứng. Khi triển khai production, dùng tài khoản ứng dụng được cấp quyền và `DB_SSL=true`; nếu CA riêng, đặt `DB_SSL_CA_FILE`. Driver xác minh chứng chỉ. Các mẫu chỉ tắt TLS cho môi trường cục bộ.

## Thử thực đơn tuần C2

Mở `http://localhost:5173/weekly-plans` và dùng **Demo 1** để gợi ý cả tuần hoặc thêm món thủ công. Nút **Lưu thực đơn** mới ghi vào MySQL. Sau khi lưu, chọn **Sửa** trên một món để đổi công thức, đổi số phần hoặc xem gợi ý theo năng lượng còn lại. Ô **Lịch sử phiên bản** mở lại thực đơn theo revision.

Nút **Ghi đã ăn** mở bản nháp của nhật ký demo. Bạn có thể nhập số phần khác kế hoạch khi xác nhận, sau đó quay lại xem nhãn **Đã ghi** và tổng ngày. Bản nháp và bữa thực tế demo giữ trong bộ nhớ của tiến trình backend. **Demo 2** minh họa lập thủ công khi thiếu mục tiêu và dữ liệu riêng theo tài khoản.

Màn Android **Thực đơn tuần** gọi `GET /api/v1/weekly-plans` qua Retrofit chung. Cấu hình HTTPS origin qua Gradle property `NUTRIMATE_API_BASE_URL`; A cấp token sau đăng nhập qua `ApiSession.update(token)`. Màn mua sắm có retry, xử lý 401/409 và xác nhận dòng cần xem lại. Để build, cài Android SDK Platform 37 và JDK 17, rồi chạy `gradlew.bat :app:assembleDebug -PNUTRIMATE_API_BASE_URL=https://<máy-chủ-thật>/` trong `Android/`. [Thiết lập Android SDK 37](https://developer.android.com/about/versions/17/setup-sdk)

### Gợi ý bằng AI cục bộ

Gợi ý C2 kết hợp thuật toán và mô hình chạy trên máy qua [Ollama](https://ollama.com). Thuật toán lọc ràng buộc, tính dinh dưỡng và sinh tập ứng viên; AI chọn trong tập đó, giải thích và đề xuất ý tưởng món mới. Khi AI tắt, lỗi hoặc quá `MENU_AI_TIMEOUT_MS`, hệ thống dùng lựa chọn của thuật toán và báo `AI_UNAVAILABLE`.

1. Cài Ollama ([hướng dẫn](https://docs.ollama.com/linux)) và chạy `ollama serve` (mặc định `127.0.0.1:11434`).
2. Tải mô hình: `ollama pull qwen2.5:3b`.
3. Trong `back_end/.env` đặt `MENU_AI_PROVIDER=ollama` (xem `.env.example`); `off` để chỉ dùng thuật toán. Có thể đổi `OLLAMA_BASE_URL`, `OLLAMA_MODEL`.

Trên CPU, gợi ý cả tuần mất khoảng nửa phút đến hai phút tùy số ô có nhiều ứng viên; gợi ý một món khoảng nửa phút. Dữ liệu gửi mô hình chỉ gồm tên/nhãn công thức, số liệu đã tính, ngân sách bữa và nhãn sở thích/cần tránh.

## Thử danh sách mua sắm C3

Từ tuần đã lưu, mở **Danh sách mua sắm** hoặc `/shopping?week=2026-11-30`, rồi chọn **Làm mới từ thực đơn**. Mỗi nguyên liệu hiển thị lượng tính, lượng mua và đóng góp từ từng món. Nhập lượng chỉnh hoặc để trống để dùng lại lượng tính; đánh dấu hoặc bỏ đánh dấu đã mua.

Khi thực đơn thay đổi, danh sách báo `STALE` và khóa thao tác mua cho đến khi làm mới. Dòng đổi nguồn/lượng báo **Cần xem lại**; người dùng xem thay đổi rồi xác nhận bằng **Lưu lượng** hoặc **Đánh dấu đã mua**. Bộ lọc **Đã lưu trữ** giúp kiểm tra nguyên liệu đã bỏ khỏi thực đơn và lượng chỉnh còn giữ.

## Kiểm tra

Sau lượt triển khai M4–M6 bỏ test, người dùng đã yêu cầu tái hiện runtime và sửa lỗi. Các kiểm tra dưới đây đã được chạy lại trên Node 24/MySQL riêng; xem kết quả trong [PROGRESS.md](docs/PROGRESS.md) và log trước/sau ở `docs/evidence/runtime-fixes-2026-11-30/`.

```sh
pnpm typecheck
pnpm test
pnpm build
```

Để kiểm tra tích hợp, tạo `back_end/.env.test` từ `back_end/.env.test.example`, điền thông tin MySQL và chạy `pnpm test:sql`. Trỏ tới database riêng, trống ở phần schema C1, C2 và C3, tên `NutriMateTest` hoặc `NutriMateTest_<tên>`. Bộ test tự áp dụng rồi rollback migration bằng `down`, kiểm tra phân quyền, dinh dưỡng, phiên bản, retry, cập nhật đồng thời và chuyển bản nháp nhật ký qua HTTP. C3 có thêm ca gom đơn vị, giữ override/trạng thái khi refresh, xung đột revision, lưu trữ/khôi phục và rollback khi cập nhật mua sắm lỗi. Kết quả thực chạy và giới hạn kiểm chứng nằm trong [tiến độ](docs/PROGRESS.md).

## Migration và seed

- Đặt migration TypeScript của ứng dụng trong `back_end/db/migrations/` và seed phát triển trong `back_end/db/seeds/`. Runner đọc tệp JavaScript sau khi build, dùng cùng cấu hình kết nối với API. `pnpm db:seed` yêu cầu `NODE_ENV=development` hoặc `test`.
- C1–C3 sở hữu migration ở `back_end/db/migrations/`. MySQL DDL gây implicit commit nên các migration tắt transaction; giao dịch ghi nghiệp vụ vẫn dùng InnoDB. Đây là migration cho database MySQL mới, không phải công cụ chuyển dữ liệu SQL Server. Nếu có dữ liệu cũ cần giữ, phải xuất/đối chiếu/chuyển riêng trước khi đổi môi trường thật.
- Migration 004 bổ sung snapshot trạng thái/lượng mua/đóng góp trước archive. Phải áp dụng migration trước khi chạy API mới. Archive cũ chưa có snapshot sẽ báo không biết trạng thái trước đó; không tự suy ra đã mua. Bảng nguồn A/B vẫn do chủ sở hữu cung cấp.
- UUID lưu `CHAR(36)`, lượng `DECIMAL(18,6)` trả chuỗi; nội dung dùng `utf8mb4`, ngày dùng `DATE`, thời điểm dùng `DATETIME(3)` UTC. FK tới A/B được bổ sung khi có bảng nguồn cùng kiểu và collation. M5 nối middleware xác thực, `FoodCatalogReader`, `GoalReader`, `MealReader` và `MealDraftWriter` theo [chuẩn tích hợp V1](docs/DECISIONS.md#hợp-đồng-tích-hợp-v1). Build backend nhận `src/` và `db/`.

## Bàn giao tích hợp M5 và M6

`src/integration/member-c.ts` ghép router C1–C3 bằng adapter thật của A/B và xuất reader cho B/D. Entrypoint `pnpm --filter @nutrimate/backend start` yêu cầu `MEMBER_C_ADAPTER_MODULE` trỏ tới JavaScript ESM export `createAdapters(database)`; thiếu adapter sẽ dừng khởi động. Module có thể export thêm `connectMemberC(readers)` để nối B/D trước khi listen. Dev fixture vẫn tách ở entrypoint development.

Migration FK đã chuẩn bị tại `back_end/db/integration/member-c-foreign-keys.ts`, chỉ đưa vào chuỗi migration chung sau bảng nguồn A/B. Web có `configureApiWriteProtection` để A cấp header CSRF. Chi tiết composition, transaction B/C, nguồn đọc D, cấu hình Android và vận hành ở [INTEGRATION_HANDOFF.md](docs/INTEGRATION_HANDOFF.md). Checkout chưa có adapter/migration A/B thật, nên chưa tuyên bố hệ thống production đã tích hợp.

`FoodReader.get(userId, foodId, trx?)` đã được người dùng xác nhận bổ sung transaction: adapter B phải giữ khóa nguồn/quyền đến commit khi C1 lưu. C1 preview vẫn chỉ đọc; snapshot khi ghi được tính lại trong transaction C.

Script hồi quy trình duyệt nằm ở `front_end/scripts/shopping-regressions.mjs`. Đặt `PLAYWRIGHT_MODULE` thành đường dẫn tuyệt đối tới `playwright/index.mjs` của bộ công cụ riêng, `UI_BASE_URL` tới Vite/API development với DB demo riêng, `EXPECT_FIXED=true`, rồi chạy bằng Node. Script tạo dữ liệu fixture qua API thật; ca cạnh tranh chỉ trì hoãn response thật. Không thêm Playwright vào dependency production.
