# Bước 1 — Nền móng và Quản lí Vận động

Ngày triển khai 05/12/2026. Thư viện bài tập có lối vào riêng trên Android và web. Sau khi Bước 2 có kế hoạch cá nhân và lịch tuần, nhóm mới chuyển lối vào mặc định. Hai màn quản lí dùng phiên A và vai trò Admin thật từ MySQL.

## 1. Use case và tiêu chí sản phẩm

| Use case | Vai trò và tiền điều kiện | Kết quả chính | Nhánh cần xử lý |
| --- | --- | --- | --- |
| Xem thư viện | Người tập có phiên A | Xem bài theo nhóm, biến thể, vật hỗ trợ, đơn vị và clip minh họa có nguồn | Phiên hết hạn, thư viện rỗng, clip lỗi |
| Quản lí bài | Admin có phiên A và quyền Admin còn hiệu lực | Tạo, sửa, ngừng dùng bài/biến thể. Dữ liệu mới xuất hiện trong thư viện trên hai nền tảng | Mã trùng, dữ liệu sai, tranh chấp khi lưu, đơn vị đo đã xuất hiện trong chương trình |
| Soạn và công bố | Admin mở bản nháp cho một cặp mốc và mục tiêu | Lưu nháp, soạn theo tuần/buổi, công bố phiên bản dùng cho lượt gán mới | Thiếu tuần, thiếu buổi kiểm tra, bài ngừng dùng, thứ tự khởi động/chính/giãn cơ sai |
| Tra cứu phiên bản | Admin mở chương trình đã công bố | Đọc nội dung và chỉ tiêu bất biến tại thời điểm công bố | Chương trình hiện hành có biến thể đã ngừng dùng và bị tạm dừng gán mới |

### Kịch bản quản lí

1. Admin mở *Beginner · Tăng sức mạnh*. Chương trình hiện hành có Squat ghế, 2 hiệp × 8 lần.
2. Admin mở bản nháp từ phiên bản hiện hành, đổi thành Squat thường và lưu. Người khác tiếp tục đọc được bản đã công bố.
3. Admin công bố. Service kiểm tra toàn bộ bản nháp, chụp cấu hình từng bài và cập nhật phiên bản hiện hành trong một giao dịch.
4. Bước 2 sẽ sao chép phiên bản hiện hành vào kế hoạch mới. Bản đã gán lấy chương trình và bài từ bản chụp của mình.
5. Nếu biến thể của một phiên bản hiện hành bị ngừng dùng, phần quản lí hiển thị *Tạm dừng gán mới*. Công bố phiên bản hợp lệ sẽ mở lại khả năng gán. Phiên bản cũ vẫn xem được.

### Số buổi và bài kiểm tra

Hai nhóm nội dung nằm trong cùng một phiên bản. Nhóm toàn thân có tối đa 3 buổi/tuần, nhóm trên/dưới luân phiên có tối đa 5. Tuần 4 có thêm một buổi kiểm tra chung thay cho vị trí cuối. Bước 2 dùng 2, 3, 4 hoặc 5 buổi tùy cấu hình lịch và chèn bài kiểm tra ở buổi cuối tuần 4. Bản đầy đủ và bản ngắn dùng chung buổi kiểm tra. Kết quả giữa các phiên bản chỉ so sánh theo cùng biến thể, đơn vị, cách đếm và chỉ tiêu.

Bộ seed lưu số lần/giây, số hiệp, nhịp và nghỉ cho từng bài. Khoảng 15/20/30 phút theo mốc và khoảng 10 phút cho bản ngắn là thời lượng mục tiêu khi soạn, cần đo lại khi có trình chạy buổi ở Bước 3. Mọi bài chính trong danh mục có cờ dự kiến hỗ trợ AI. Khả năng phân tích thực tế vẫn chờ Bước 4.

## 2. Kiến trúc

~~~mermaid
flowchart LR
    Android["Android Kotlin · thư viện"] --> API["Express · API Vận động"]
    Web["React · thư viện / Admin"] --> API
    Android --> Media["MP4 tĩnh cùng origin"]
    Web --> Media
    API --> Session["Adapter phiên A"]
    API --> Privilege["Admin chung · quyền MySQL"]
    API --> Service["Quy tắc thư viện / công bố"]
    Service --> Repo["Repository"]
    Repo --> DB[("MySQL dùng chung")]
    Service -. "Hợp đồng dự kiến Bước 5" .-> B["B · kcal ước tính"]
~~~

- API thư viện dưới `/api/workout/library` dùng phiên A. API quản lí dưới `/api/admin/workout` dùng middleware Admin chung. Khi ghi, server xác minh lại phiên và quyền trong giao dịch ghi nội dung. Lý do thay đổi và bản ghi audit dùng chung giao dịch.
- Repository dùng hạ tầng MySQL của D. Mọi thay đổi thư viện và chương trình dùng cùng khóa ghi nội dung, độc lập với khóa ghi theo người tập của nhật ký.
- Reminder qua A, kcal cho B và thẻ Hôm nay/Tiến độ có ranh giới theo đặc tả. Các luồng này triển khai theo bước của lộ trình. Người phụ trách A/B giữ quyền sở hữu dữ liệu của họ.
- Lối vào mặc định hiện phục vụ luồng tập hiện hành. Migration 009 bổ sung bảng và migration 010 chuẩn hóa tên bảng. Việc chuyển lối vào mặc định được thực hiện sau khi Bước 2 có kế hoạch cá nhân và lịch tuần.

## 3. Thiết kế tĩnh

~~~mermaid
erDiagram
    EXERCISE ||--|{ VARIANT : contains
    PROGRAM ||--|{ VERSION : has
    VERSION ||--o{ WEEK : has
    WEEK ||--o{ SESSION : groups
    SESSION ||--|{ SESSION_ITEM : contains
    VARIANT ||--o{ SESSION_ITEM : referenced_by
    VERSION ||..o{ PERSONAL_PLAN : copied_in_step_2
    PERSONAL_PLAN ||..o{ WORKOUT : starts_in_step_3
    WORKOUT ||..o{ SET_RESULT : records_in_step_3
    SET_RESULT ||..o| AI_ANALYSIS : adds_in_step_4
~~~

| Bảng MySQL | Khóa và vòng đời |
| --- | --- |
| workout_catalog_exercises | Mã bài bất biến, nhóm, tên, nhóm cơ, trạng thái và revision. |
| workout_catalog_variants | Khóa ghép mã bài và mã biến thể. Loại đo, bậc độ khó và trạng thái lưu cột riêng. Hướng dẫn, nhịp, vật hỗ trợ, góc máy, MET tham chiếu và mảng nguồn clip lưu JSON. |
| workout_programs | Một chương trình cho mỗi cặp level + goal. Con trỏ current_version cập nhật sau khi các hàng con đã lưu thành công. |
| workout_program_versions | Định danh bởi chương trình và số phiên bản. Bản nháp giữ JSON để lưu từng phần. Phiên bản đã công bố lưu thời điểm công bố, nội dung tuần/buổi/item chuẩn hóa. |
| workout_program_weeks | Khóa chương trình, phiên bản, số tuần 1–4. |
| workout_program_sessions | Thứ tự duy nhất trong tuần và nhóm FULL_BODY / SPLIT / ASSESSMENT. |
| workout_program_items | Thứ tự theo buổi và bản FULL / SHORT. Khóa ngoại biến thể, số hiệp, mục tiêu, nghỉ và bản chụp hướng dẫn tại lúc công bố. Buổi kiểm tra chỉ dùng FULL chung. |

Khi thay clip đang dùng trong một bản đã công bố, đặt tên tệp clip mới và giữ tệp trước đó cho bản chụp. Tệp nguồn gốc và đoạn cắt được nhận diện bằng URL và mốc bắt đầu/kết thúc. Các bảng kế hoạch cá nhân, buổi và phân tích trên ERD là thiết kế logic của các bước sau.

## 4. Thiết kế động

~~~mermaid
sequenceDiagram
    actor Admin
    participant Web
    participant API as API D
    participant A as Phiên A / quyền Admin
    participant DB as MySQL
    Admin->>Web: Bấm Công bố
    Web->>API: Publish(program, version, revision)
    API->>A: Xác minh phiên và quyền
    API->>DB: Mở giao dịch, khóa ghi nội dung Vận động
    API->>DB: Đọc bản nháp và biến thể đang dùng
    alt Không hợp lệ hoặc revision cũ
        API-->>Web: Lỗi cấu hình hoặc xung đột
    else Hợp lệ
        API->>DB: Ghi tuần, buổi, item và bản chụp
        API->>DB: Cập nhật phiên bản hiện hành, ghi audit, commit
        API-->>Web: Phiên bản đã công bố
    end
~~~

~~~mermaid
sequenceDiagram
    actor User as Người tập
    participant App as Android / Web
    participant D as API Vận động
    participant A as Phiên A
    participant Media as Máy chủ clip
    User->>App: Mở Thư viện bài tập
    App->>D: GET /api/workout/library/exercises
    D->>A: Xác minh phiên
    D-->>App: Bài và biến thể còn hoạt động
    User->>App: Chọn biến thể và phát
    App->>Media: Yêu cầu MP4 đã cắt
    Media-->>App: Đoạn minh họa
~~~

## 5. Chạy và quản lí dữ liệu demo

Chạy ở thư mục NutriLifeProduction. Dùng cấu hình MySQL của môi trường dev/demo. Từ cùng cấu hình đó chạy:

~~~powershell
pnpm db:migrate
pnpm db:seed:workout
pnpm dev:product
~~~

Trên web mở /workout/library hoặc **Vận động → Thư viện bài tập**. Android dùng **Vận động → Thư viện bài tập**. App Android phải trỏ cùng origin web/API để nhận được cả API và MP4.

Đăng nhập Admin tại /admin/login. Vào **Thư viện bài tập** (/admin/workout-library) hoặc **Chương trình mẫu** (/admin/workout-programs) trong menu quản trị. Người vận hành cấp quyền cho tài khoản A đã tồn tại bằng `pnpm admin:grant -- email@example.com` trong môi trường muốn cấp. Đăng nhập lại sau khi cấp quyền. Mỗi lần tạo/sửa hoặc công bố cần nhập lý do. Nhật ký của Admin chung ghi lại người thực hiện, đối tượng, thao tác và phiên bản/revision liên quan.

- Seed tạo **15 bài, 27 biến thể và 9 chương trình** với bốn tuần và buổi kiểm tra. Các mã đã tồn tại được giữ để bảo toàn nội dung Admin đã sửa. Các bản seed chương trình đi qua cùng quy trình công bố.
- Có **29 clip MP4** ở frontend/web/public/workout-media. Đã chọn phần động tác từ video nguồn, cắt thời gian, bỏ âm thanh và mã hóa H.264 để dùng trên hai client. Cổ/vai và giãn ngực/vai có hai clip thao tác riêng. Trang thư viện hiển thị nguồn từng clip.
- Danh mục nguồn và mốc cắt nằm trong backend/workout/src/library/demo-media.json. Nội dung 15 bài và ma trận chương trình nằm trong backend/workout/src/library/demo-content.js.

## 6. Trạng thái bàn giao

- Đã áp dụng chuỗi migration lên CSDL demo riêng trên MySQL 8.4.13 cổng 33318.
- Đã chạy seed trên schema này. Lệnh báo tạo 15 bài và 9 chương trình, kèm 29 tệp clip trong gói.
- Web demo chạy tại http://127.0.0.1:5173/workout/library. API ở cổng 3318. Hai tài khoản A dành riêng cho môi trường demo gồm Admin và người tập. Thông tin đăng nhập lưu ở tệp cục bộ `demo-accounts.txt` cùng nơi với cấu hình chạy `product.env`.
- Build web bằng `pnpm --filter @nutrimate/web build` thành công, bản build chứa 29 clip. Gradle `:app:assembleFullDebug` đóng gói APK thành công tại android/app/build/outputs/apk/full/debug/app-full-debug.apk. APK mặc định dùng origin dành cho emulator. Với máy thật dùng origin đã cấu hình cho thiết bị, ví dụ truyền `-PNUTRIMATE_PRODUCT_URL=http://127.0.0.1:5173/` khi build và chuyển cổng 5173 bằng ADB reverse.
- Theo chỉ đạo cuối ngày 05/12/2026, lượt này bỏ qua chạy bộ kiểm thử, smoke, kiểm thử trình duyệt và kiểm thử Android.

Sau khi tích hợp commit Admin `e7ccded`, schema demo áp thêm migration `009_admin`. Migration 010 đổi tên các bảng thư viện và chương trình đang có. Knex tiếp tục giữ lịch sử của migration đã áp dụng. Tài khoản Admin demo đã được cấp vai trò qua lệnh chính thức. Build backend/web, TypeScript web và 18/18 ca test Admin đạt. Smoke trên API demo xác nhận đăng nhập Admin/thành viên thật, quyền 401/403, đọc 15 bài và 9 chương trình, đọc dashboard và chặn ghi thiếu CSRF hoặc lý do.
