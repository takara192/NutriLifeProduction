# Rà soát tính nhất quán code và tài liệu

## Cập nhật sau tái hiện và sửa runtime

Người dùng đã yêu cầu tái hiện runtime/sửa lỗi và xác nhận mở rộng FoodReader.get(..., trx?). **Các mục R01–R11 đã được xử lý ở phần C và tài liệu; phát hiện thêm và sửa R12 khi build Android.** Những mô tả/line number ở bản rà soát ban đầu phía dưới là bằng chứng trước sửa, không phải danh sách lỗi còn mở.

| Mục | Kết quả trước sửa | Sửa và bằng chứng sau sửa |
| --- | --- | --- |
| R01 | Chrome/API/MySQL thật: /shopping gửi week rỗng, HTTP 422 | Bỏ query khi không có ngày; cùng đường vào trả 200. `ui-before.log`, `ui-after.log`. |
| R02 | Runtime test không nhận transaction ở FoodReader.get | Đã được người dùng duyệt hợp đồng trx; snapshot được tính trong transaction lưu. Test tạo/sửa xác minh trx và writer fixture phải chờ đến commit. `sql-before.log`, `sql-regressions-after.log`. Adapter B thật vẫn cần tuân hợp đồng này. |
| R03 | HTTP/MySQL: archive không có dấu PURCHASED cũ | Migration 004 + archivedSnapshot giữ trạng thái, lượng, đóng góp; refresh không đổi giữ nguyên snapshot, restore vẫn NEEDS_REVIEW. UI web hiển thị lượng 125,123456 g và món nguồn; DTO/UI Android đã build. |
| R04 | Nhập 1000000000000 bị 422 và quay về override cũ | Draft lượng nằm ở state trang, 422 giữ input; kiểm tra trình duyệt thấy đúng chuỗi đã nhập sau lỗi. |
| R05 | Trì hoãn response thật từ tuần A: cả refresh/update làm tuần B hiện lượng 111 của A | Tách state theo key tuần và chặn callback sau unmount; cả hai ca giữ lượng 222 của B. |
| R06 | Runtime facade trả shape lồng plan; không có top-level planId/planRevision | Giữ payload đang dùng, thêm type PlanReadResult; sửa spec/handoff để phân biệt plan.revision hiện hành và revision snapshot. Test đọc hiện hành/lịch sử/chưa có kế hoạch đạt. |
| R07 | Request decimal number bị 422; string tương đương thành công | Sửa ví dụ request/response sang chuỗi decimal; vẫn giữ validator string. Ca HTTP xác minh cả hai dạng. |
| R08 | Route web cũ chuyển về /recipes khi chạy trình duyệt | Spec ghi đúng /shopping?week=...; endpoint /api/v1 được phân biệt với route web. |
| R09 | Từ điển schema có status/index/bảng chống lặp cũ | Đồng bộ trạng thái suy ra, index ownerId/updatedAt, bảng request hiện hành, trường shopping JSON và migration 004. |
| R10 | Spec trộn trạng thái chưa hiện thực/chờ chốt với chuẩn V1 | Làm rõ thiết kế gốc, trạng thái triển khai và phần adapter nguồn còn chờ. Đồng bộ kế hoạch/handoff theo yêu cầu runtime mới. |
| R11 | Câu chữ chỉ test khác chuẩn dev/test | PROJECT_CONTEXT dùng thống nhất dev/test; không dùng fixture production. |
| R12 | Build Android thất bại: Unresolved reference net tại java.net.URI(...) | Import java.net.URI rồi dùng URI(...). AssembleDebug và 12 unit test đạt trên JDK 17/SDK 37; APK xác minh chữ ký v2. `android-before.log`, `android-after.log`. |

Bằng chứng: [thư mục log và ảnh](evidence/runtime-fixes-2026-11-30/), [tiến độ hiện hành](PROGRESS.md). `back_end/test/sql/regressions.test.ts` và `front_end/scripts/shopping-regressions.mjs` giữ các ca hồi quy chạy lại được. Kiểm tra C1 dùng bảng fixture khóa nguồn trong DB test; luồng web dùng API và MySQL thật, A/B vẫn là adapter dev. Chưa có thiết bị/phiên thật hoặc module A/B/D để nghiệm thu production. Không có cơ sở phục dựng dấu mua đã mất của các archive có trước migration 004; chúng trả archivedSnapshot=null.

## Bản rà soát ban đầu (trước sửa, giữ làm lịch sử)

Ngày: 2026-11-30. Phạm vi: source C1–C3 backend/web/Android, composition/dev adapter, cấu hình, migration, khai báo test hiện có và toàn bộ Markdown trong docs. Đã trích chữ hai PDF gốc và xem trực tiếp sơ đồ C.9/C.10 trong PDF C để đối chiếu mô hình. PDF và nhật ký cũ được đánh giá theo thứ tự ưu tiên của PROJECT_CONTEXT.md.

Đây là rà soát tĩnh, không chạy test, API, migration hoặc thiết bị. Các tình huống lỗi dưới đây được suy ra từ luồng code và schema, chưa phải kết quả tái hiện runtime. Không sửa code nghiệp vụ hoặc tự đổi hợp đồng A/B/D trong lượt rà soát này. Những đề xuất liên quan hợp đồng cần được xác nhận trước khi triển khai.

Kết quả: **11 điểm cần xử lý: 7 P2, 4 P3**. P2 là vấn đề ảnh hưởng chức năng hoặc có thể gây ghép sai hợp đồng; P3 là nội dung tài liệu cần đồng bộ để tránh triển khai nhầm. Không coi việc bỏ test hoặc thiếu module thật A/B/D đã được ghi rõ là một lỗi mới.

## Các điểm ảnh hưởng chức năng hoặc tích hợp

### R01 · P2 · Trang mua sắm mặc định gửi ngày không hợp lệ

- Nguồn: `front_end/src/main.tsx:23`, `front_end/src/shopping/shopping-page.tsx:17`, `:31`; `back_end/src/modules/weekly-plans/planning-input.ts:6`, `:14`; `docs/SPEC_C_V2.md:432`.
- Thanh điều hướng mở `/shopping`, nên `week` mặc định là chuỗi rỗng. ShoppingPage luôn ghép `/weekly-plans?week=`, trong khi schema chỉ nhận ngày ISO hoặc không có trường week. Chuỗi rỗng không thuộc hai trường hợp này.
- Hệ quả theo code: đường vào Mua sắm mặc định nhận 422 thay vì mở tuần hiện tại, dù đi từ lịch với `?week=YYYY-MM-DD` vẫn có thể tải được.
- Hướng sửa: khi không có week thì bỏ tham số khỏi URL, thống nhất với WeeklyPlansPage và Android đã dùng tham số tùy chọn. Không cần đổi hợp đồng backend.

### R02 · P2 · Nguồn công thức không được đọc trong giao dịch công bố như spec

- Nguồn: `docs/SPEC_C_V2.md:696`; `back_end/src/modules/recipes/recipe-service.ts:21`, `:39`, `:44`; `recipe-repository.ts:265`, `:289`; `food-reader.ts:25`.
- Spec yêu cầu đọc lại Foods, tính snapshot và ghi phiên bản trong cùng giao dịch. Service hiện gọi prepare/preview trước khi vào repository.create/update; transaction chỉ bắt đầu trong repository, và FoodReader.get không có tham số trx.
- Nếu B thay dinh dưỡng, trạng thái hoặc quyền nguyên liệu sau prepare nhưng trước ghi, C vẫn lưu snapshot đã chuẩn bị; sourceToken đã được kiểm tra trước khoảng thay đổi này. Revision của công thức C không bảo vệ revision nguồn B.
- Hướng sửa đề xuất: phối hợp B để có đọc/khóa nguồn trong transaction hoặc cơ chế đối chiếu revision được bảo vệ đến commit; chuyển điều phối transaction lên service. Cần chốt phần hợp đồng FoodReader trước khi sửa, không chỉ sửa câu mô tả để che khoảng trống đồng thời.

### R03 · P2 · Archive làm mất dấu trạng thái đã mua

- Nguồn: `docs/SPEC_C_V2.md:267`, `:284`; `back_end/src/modules/shopping/shopping-service.ts:111`; `back_end/db/migrations/003_create_shopping_lists.ts:27`; `front_end/src/shopping/shopping-page.tsx:86`.
- Spec yêu cầu giữ dấu vết chỉnh/mua khi nguyên liệu hết nhu cầu. Khi archive, code đặt status=ARCHIVED, computedQty=0 và contributionsJson=[]; chỉ giữ overrideQty, previousComputedQty và fingerprint. Schema không có previousStatus hoặc lịch sử trạng thái mua.
- Ví dụ: PURCHASED không có override → bỏ món → refresh. Sau đó không còn dữ liệu để phân biệt dòng này từng PURCHASED hay chỉ PENDING. UI archived cũng chỉ hiện lượng mua hiện tại 0 nếu override null; lượng cũ chỉ được render khi NEEDS_REVIEW.
- Hướng sửa: lưu trạng thái và lượng mua trước archive bằng snapshot/history thuộc C, rồi hiển thị chúng ở dòng archived. Vẫn giữ quy tắc xuất hiện lại phải NEEDS_REVIEW; không tự khôi phục PURCHASED.

### R04 · P2 · Form mua sắm mất lượng nhập khi gặp lỗi phục hồi được

- Nguồn: `docs/SPEC_C_V2.md:104`; `front_end/src/shopping/shopping-page.tsx:52`, `:56`, `:66`, `:82`.
- Spec yêu cầu giữ dữ liệu đang nhập khi lỗi có thể phục hồi. Catch của update luôn gọi load(), kể cả 422. load đặt loading=true, nhánh render loại bỏ ShoppingRow khỏi cây React; khi tải xong, quantity được khởi tạo lại từ override đã lưu.
- Ví dụ: nhập lượng vượt giới hạn rồi bấm Lưu lượng. Sau lỗi validation, lượng vừa nhập bị mất thay vì được giữ để sửa. Thông báo lỗi được giữ không đồng nghĩa dữ liệu form được giữ.
- Hướng sửa: giữ form và giá trị đang nhập đối với 422; chỉ đồng bộ lại dữ liệu khi cần (409/nguồn đổi), hoặc giữ draft số lượng ở state của trang thay vì trong row bị unmount.

### R05 · P2 · Chưa chặn phản hồi thao tác ghi của tuần cũ

- Nguồn: `front_end/src/shopping/shopping-page.tsx:26`, `:38`, `:45`, `:52`; nhật ký UI tại `docs/PROGRESS.md` mô tả kiểm tra phản hồi tải cũ.
- load có requestVersion/AbortSignal để chặn GET cũ. refresh lại setData trực tiếp sau await; update sau await gọi load thuộc closure tuần cũ. Hai luồng này không kiểm tra tuần hiện hành trước khi đổi state.
- Nếu search parameter tuần đổi khi mutation đang chờ và component vẫn được giữ (điều hướng cùng route), phản hồi refresh tuần A có thể ghi vào state của tuần B; update tuần A có thể khởi động lại load(A) sau load(B) và giành requestVersion mới nhất. Revision backend vẫn bảo vệ dữ liệu ghi, nhưng màn hình có thể hiển thị sai tuần.
- Hướng sửa: gắn generation/planId/tuần với cả refresh và update; bỏ qua cập nhật state và reload khi generation không còn hiện hành. Kết quả smoke về GET cũ không chứng minh luồng mutation đã được bảo vệ.

### R06 · P2 · Shape của reader cho D chưa khớp mô tả hợp đồng V1

- Nguồn: `docs/SPEC_C_V2.md:668`; `back_end/src/modules/weekly-plans/plan-service.ts:105`, `:117`; `back_end/src/integration/member-c.ts:51`; HTTP shape đúng đã được mô tả riêng ở spec dòng 432.
- Hàng hợp đồng nội bộ readPlan liệt kê planId và planRevision. Facade hiện trả nguyên kết quả service: `{ plan: { id, weekStart, revision } | null, weekStart, revision, items, days, historical }`, không có hai trường đó ở top level.
- Với lịch sử còn có hai revision khác nghĩa: plan.revision là hiện hành, revision ở top level là bản được yêu cầu. D làm theo hàng hợp đồng có thể đọc undefined hoặc dùng nhầm revision khi đối chiếu lịch sử. Chưa có adapter D nên chưa phải lỗi đã tái hiện trong D.
- Hướng sửa: chốt một interface trả về tường minh và ghi ví dụ hiện hành/lịch sử/chưa có kế hoạch. Có thể giữ shape hiện tại và sửa bảng hợp đồng, hoặc thêm facade ánh xạ riêng; tránh đổi REST ngoài ý muốn.

### R07 · P2 · Ví dụ REST dùng kiểu số trái chuẩn decimal dạng chuỗi

- Nguồn: `docs/DECISIONS.md:51`, `docs/SPEC_C_V2.md:378`, `:462`, `:474`, `:477`; `back_end/src/modules/recipes/recipe-input.ts:6`; `back_end/src/modules/weekly-plans/plan-controller.ts:13`.
- Ví dụ 18.2 gửi portions:1 và 18.3 gửi overrideQty:5. Validator thực tế yêu cầu z.string(); các payload dạng này sẽ bị 422, ngay cả khi thay các ID minh họa bằng UUID thật.
- Response ví dụ cũng dùng computedQty/previousComputedQty/overrideQty dạng số, khác dữ liệu MySQL/REST và DTO Kotlin đang dùng String.
- Hướng sửa tài liệu: dùng `"1.000000"`, `"5.000000"` và chuỗi cho mọi lượng/dinh dưỡng; revision vẫn là số nguyên. Không nới validator thành number vì chuẩn đã chốt giữ decimal dạng chuỗi.

## Các điểm cần đồng bộ tài liệu

### R08 · P3 · Route web mua sắm trong spec không tồn tại

- Nguồn: `docs/SPEC_C_V2.md:343`; `front_end/src/main.tsx:40`, `:42`; `README.md` phần C3.
- Spec ghi route web `/weekly-plans/:id/shopping-list`; router web chỉ có `/shopping` với query week. Mở route web theo spec sẽ rơi vào wildcard và chuyển về `/recipes`.
- Hướng sửa: ghi `/shopping?week=YYYY-MM-DD` là route web hiện hành. Giữ `/api/v1/weekly-plans/:id/shopping-list` là endpoint API; không gộp hai khái niệm.

### R09 · P3 · Danh sách schema còn trộn thiết kế cũ với migration thực

- Nguồn: `docs/SPEC_C_V2.md:385`, `:395`, `:404`, `:410`; `back_end/db/migrations/001_create_recipes.ts:8`, `:17`, `:74`; `002_create_weekly_plans.ts:48`; `003_create_shopping_lists.ts:25`.
- Mục 15 đã ghi đúng trạng thái Recipes được suy ra từ archivedAt/publishedVersionId, nhưng đoạn sau vẫn viết status=ACTIVE và chỉ mục Recipes(ownerId,status), trong khi Recipes không có cột status. Chỉ mục hiện có là ownerId/updatedAt.
- Mục 16 liệt kê IdempotencyKeys không gắn nhãn chưa triển khai/tùy chọn; thực tế C dùng RecipeCreateRequests và PlanRequests. ShoppingItems trong bảng còn thiếu name/contributionsJson đang dùng; độ dài sourceFingerprint ghi 128, migration là 64 (hash SHA-256 dài 64 nên không phải lỗi cắt dữ liệu hiện tại).
- Hướng sửa: tách schema vật lý đang dùng khỏi các bảng/đề xuất tùy chọn, cập nhật tên cột/chỉ mục và mapping chống lặp. Không tự thêm cột status hoặc một bảng idempotency khác chỉ để khớp đoạn cũ.

### R10 · P3 · Trạng thái và quyết định V1 trong spec chưa được cập nhật đồng nhất

- Nguồn: `docs/SPEC_C_V2.md:20`, `:382`, `:573`, `:587`, `:660`; `docs/DECISIONS.md` phần chuẩn V1; `docs/PROGRESS.md` snapshot hiện hành.
- Spec vừa nói các bảng đã có migration M2/M3, vừa ghi “chưa hiện thực” và “chưa có mã nguồn, migration chạy thật, UI thật hoặc kết quả kiểm thử”. Mục 23 vẫn gắn CHỜ NHÓM cho kiểu ID, định dạng lỗi và prefix API, trong khi mục 26 và DECISIONS đã xác định UUID/decimal, `/api/v1` và cấu trúc lỗi.
- Đây là phần thiết kế gốc lẫn phần cập nhật mới, không phải bằng chứng code chưa tồn tại. Cần ghi rõ phần nào được giữ làm lịch sử; phân biệt chuẩn kỹ thuật đã chốt với adapter/schema nguồn A/B chưa được bàn giao. Các đoạn “tham khảo/đề xuất” có nhãn rõ không tự động bị coi là sai code.

### R11 · P3 · Phạm vi dùng fixture ghi không thống nhất

- Nguồn: `docs/PROJECT_CONTEXT.md:28`; `docs/DECISIONS.md:13`, `:40`; `back_end/dev/main.ts:5`; `back_end/dev/recipe-api.ts`; README phần chạy demo.
- PROJECT_CONTEXT ghi dữ liệu giả định “chỉ dùng test”; DECISIONS cho phép dev/test và runtime development đang dùng fixture qua adapter được bảo vệ theo NODE_ENV/loopback.
- Hướng sửa: dùng thống nhất “chỉ dùng dev/test, không dùng production”. Đây là lệch câu chữ; không phải phát hiện fixture đang bị nạp vào production entrypoint.

## Các khác biệt đã có quyết định thay thế, không tính là lỗi mới

- PDF gốc và nhật ký SQL Server/Tedious/dbo/UNIQUEIDENTIFIER/DATETIME2 là nguồn lịch sử. Code runtime/migration hiện hành của C dùng MySQL/MySQL2. Không cần đổi code về SQL Server để khớp PDF; PROJECT_CONTEXT và spec đã có thông báo ưu tiên chuẩn MySQL.
- Phân công lịch nhắc, app ghi nháp B và chữ ký `readPlan(userId, period)` trong nguồn nhóm/cũ phải đọc theo DECISIONS hiện hành. planStatus vẫn được ghi là tùy chọn, nên chưa có phương thức này không tự động là lỗi.
- Các yêu cầu dừng sau M4/chạy test trong nhật ký cũ đã được chỉ đạo mới thay thế. Bỏ test trong lượt triển khai mới không phải kết quả pass. M5 chưa có adapter thật và M6 chưa nghiệm thu đã được snapshot hiện hành thừa nhận.
- Khác tên FK NO ACTION/RESTRICT không được tính là phát hiện thay đổi nghiệp vụ ở đây; cả tài liệu và code hiện đều nhằm chặn xóa bản ghi đang được tham chiếu, bảo toàn lịch sử.
- Các khai báo version/driver trong package, cấu hình MySQL và Compose không cho thấy xung đột nền tảng với chuẩn đã chốt qua lượt đọc tĩnh này. Không khẳng định đã kiểm chứng tương thích runtime hoặc production TLS.

## Thứ tự xử lý đề xuất

1. Sửa R01 và R04; bổ sung bảo vệ phản hồi ở R05. Đây là phần web C, không cần đổi hợp đồng A/B/D.
2. Chốt cơ chế nguồn B ở R02 và hình dạng reader D ở R06 trước khi ghép module thật; thiết kế lưu dấu mua thuộc C cho R03.
3. Đồng bộ ví dụ decimal R07 và các mục tài liệu R08–R11 theo code/hợp đồng đã chốt. Không xóa nhật ký/PDF gốc.

Trạng thái ở lượt rà soát ban đầu: chưa áp dụng các hướng sửa trên; khi đó chỉ cập nhật báo cáo và PROGRESS.md. Các hướng sửa đã được xử lý ở lượt runtime, xem bảng cập nhật đầu tài liệu. Log/test trước đó được giữ nguyên làm lịch sử.
