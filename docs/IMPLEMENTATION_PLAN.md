# Kế hoạch triển khai đề xuất cho phân hệ C

Kế hoạch dưới đây ghi lại các mốc của C1–C3. Phạm vi phụ trách toàn bộ NutriMate từ 12/12/2026 được ghi trong [ghi nhớ dự án](MEMORY.md).

## Cập nhật 2026-12-01

Người dùng quyết định thay gợi ý rule-based của C2 bằng gợi ý kết hợp AI cục bộ và thuật toán (DECISIONS.md 2026-12-01, SPEC mục 24.3). Đã triển khai trên nhánh `feat/c2-menu-ai`; còn thiếu test SQL/HTTP tự động cho preview có AI.

## Chỉ đạo ngày 2026-11-30

Sau lượt triển khai M4–M6 bỏ test, người dùng yêu cầu tái hiện runtime và sửa bug/xung đột. Chạy kiểm tra liên quan trên môi trường riêng và lưu bằng chứng trước/sau. Đã xác nhận bổ sung transaction cho FoodReader.get để sửa ranh giới công bố C1; giữ shape hiện có của readPlan và làm rõ tài liệu cho D. Tích hợp thật A/B/D vẫn cần adapter/migration/phiên nguồn. Hướng dẫn composition, FK và vận hành nằm trong `INTEGRATION_HANDOFF.md`; trạng thái thực tế ở `PROGRESS.md`.

0. Kiểm tra repo, git status, các chỉ dẫn sẵn có. Chốt blocker cần thiết (ngôn ngữ, repo layout, DB/schema/auth), không scaffold chồng lên repo của nhóm.
1. Khởi tạo workspace dev/test và kiểm chứng kết nối MySQL. Công cụ, kiểu dữ liệu và hợp đồng đọc A/B đi theo `DECISIONS.md`. F-GEN/F-INT phục vụ dev/test.
2. C1 gồm migration, repository công thức/phiên bản/nguyên liệu, validation, quy đổi, preview, API và màn hình React. Kiểm thử riêng luồng công thức đang công bố → lưu bản sửa dưới dạng nháp → công bố bản sửa. Trong lúc còn nháp, C2 chọn được bản đang công bố. Mục thực đơn đã lưu giữ phiên bản cũ sau khi công bố bản mới.
3. C2: kế hoạch 7 ngày, thêm/sửa/bỏ món, snapshot và revision/history; rule-based engine thuần có test trước (từ 2026-12-01 là bước sinh ứng viên và dự phòng cho AI cục bộ); preview/xác nhận và stale source; React lịch tuần/gợi ý; adapter B cho Ghi đã ăn.
4. C3: derive/refresh, group unit, override/status/fingerprint, transaction và concurrent edit; UI danh sách; test gom lượng, thay món và giữ trạng thái.
5. Tích hợp A/B/D bằng adapter thật; test quyền theo hai tài khoản, race xác nhận/đổi món, dữ liệu lịch sử; demo E2E.
6. Nghiệm thu: chạy suite thật, lưu kết quả, môi trường, ảnh màn hình. Hoàn thiện báo cáo theo thực tế. AI cục bộ cho gợi ý C2 đã được duyệt ngày 2026-12-01; mở rộng AI sang phần khác vẫn cần duyệt.

Chi tiết acceptance: `SPEC_C_V2.md` mục 20–21, 23–29. Mỗi milestone cần code, test, log kiểm chứng; không tự đánh dấu hoàn thành.

## Quyết định cần chốt trước khi triển khai M1

### Trước khi khởi tạo phần dùng chung

| Quyết định | Ảnh hưởng và phương án để nhóm xem xét |
| --- | --- |
| Duyệt stack và ghim phiên bản | Đã chốt Node 24, pnpm, Knex; người dùng xác nhận chuyển sang MySQL/MySQL2 ngày 2026-11-30. `packageManager` và lockfile giữ cấu hình cài đặt nhất quán. [Chuẩn kỹ thuật V1](DECISIONS.md#chuẩn-kỹ-thuật-v1) |
| Cấu hình workspace và lệnh chung | `frontend/` và `backend/` dùng một pnpm workspace và lockfile. React/Vite và Express được build/kiểm kiểu từ root. Android dùng Gradle riêng. [pnpm workspaces](https://pnpm.io/workspaces) |
| Cách chạy TypeScript và kiểm thử | Backend dùng ESM/`NodeNext`, kiểm kiểu bằng `tsc --noEmit`, test bằng `node:test`. Runner nghiệp vụ chỉ nạp migration và seed JavaScript từ cây build. [Knexfile TypeScript và `loadExtensions`](https://knexjs.org/guide/migrations.html#knexfile-in-other-languages) |
| MySQL dev/test và kết nối | MySQL 8.4 LTS trong Compose; đã kiểm chứng trên MySQL 8.0.46, `NutriMateDev` và `NutriMateTest` tách riêng. Backend và runner dùng cùng cấu hình biến môi trường và pool. Hướng dẫn tại `README.md`. |

### Trước khi triển khai phần phụ thuộc cụ thể

| Quyết định | Mốc cần và lý do |
| --- | --- |
| Điều phối migration và seed | Trước migration dùng chung, chốt tên schema, vị trí và thứ tự migration A/B/C, ai chạy trên DB chung và cách seed lại dữ liệu dev/test. Giai đoạn kiểm tra kết nối có thể dùng DB thử riêng trước khi có bảng A/B. |
| Auth, định danh và API chung | Hợp đồng V1 đã chốt. A sẽ cấp `req.auth.userId` từ phiên hợp lệ. Web/app dùng `/api/v1`, `401`, `409` và cấu trúc lỗi theo trường. |
| Hợp đồng dữ liệu A/B | Kiểu UUID, `Users`, `Foods`, ngày địa phương và shape các reader đã chốt. A/B cung cấp triển khai thật trước M5. C1 sử dụng adapter dev/test trong khi các migration A/B chưa có. |
| Quy ước dữ liệu MySQL | C1 ghi decimal bằng binding với `CAST`, đọc lại dạng chuỗi và tính bằng `decimal.js`. Ngày nghiệp vụ dùng `DATE`; timestamp dùng UTC. [MySQL2 decimal dạng chuỗi](https://sidorares.github.io/node-mysql2/docs/documentation) |

### Điều kiện nghiệm thu phần MySQL của M1

- Trên MySQL thử nghiệm, chạy truy vấn có bindings và kiểm tra kết nối/pool với cấu hình dự kiến của nhóm.
- Chạy Knex migration lên rồi rollback bằng down trên DB thử nghiệm. DDL MySQL gây implicit commit; transaction nghiệp vụ dùng InnoDB. Chạy seed hai lần và đối chiếu dữ liệu cuối.
- Kiểm tra commit và rollback với nhiều lệnh ghi dùng cùng `trx`. Kiểm tra truyền dữ liệu thập phân qua SQL trước khi chốt cách ánh xạ trong repository C.
