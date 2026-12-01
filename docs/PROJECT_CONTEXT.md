# Ngữ cảnh chuyển giao — NutriMate / Thành viên C

Nguồn: cuộc trao đổi ChatGPT về đồ án nhóm và báo cáo C v2 (31 trang). Bản này là ngữ cảnh phát triển; trạng thái mã nguồn và kiểm chứng nằm trong PROGRESS.md. Tài liệu nhóm gốc và báo cáo C v2 được đính kèm; bản Markdown `SPEC_C_V2.md` trích phần chữ và bảng của báo cáo Word v2, không thay cho sơ đồ trong PDF.

## Mục tiêu và phân công
NutriMate là hệ thống quản lý dinh dưỡng, thực đơn, mua sắm và tập luyện; web/app chung tài khoản, API, CSDL. Nhóm 4 người, mỗi người sở hữu 3 chức năng trọn luồng UI–FE–BE–DB–test.
- A: tài khoản/đăng nhập/đăng xuất, đổi/đặt lại mật khẩu, hồ sơ và mục tiêu theo phân công mới. Báo cáo nhóm cũ có lịch nhắc; đang chờ họp xác nhận. C không phụ trách lịch nhắc.
- B: tra cứu thực phẩm/nhập tay, AI nhận diện món, nhật ký ăn uống/nước. B sở hữu Foods/FoodServings và bữa thực tế.
- C (người dùng): C1 công thức món ăn, C2 lập/điều chỉnh thực đơn tuần, C3 danh sách mua sắm. Xây mới hoàn toàn, không có mã nguồn đồ án cá nhân.
- D: nhật ký vận động/Strava, AI squat và chống đẩy, báo cáo/trợ lý tiến độ.

## Phạm vi V1
C1: xem/tìm/tạo/sửa/lưu nháp/công bố/lưu trữ công thức; chọn nguyên liệu B, định lượng, số phần; tính kcal/P/C/F, phiên bản công thức đã dùng bất biến.
C1 khi sửa công thức đang công bố: **Lưu nháp** giữ bản công bố hiện tại trong bộ chọn C2. Công bố bản sửa mới đổi bản dùng cho lần chọn tiếp theo. Các mục thực đơn đã lưu tiếp tục đọc phiên bản đã tham chiếu.
C2: lịch 7 ngày, lập tay và gợi ý kết hợp AI cục bộ và thuật toán (quyết định 2026-12-01), đổi/thêm/bỏ món, chỉnh khẩu phần, tổng ngày, lọc thành phần cần tránh, gợi ý cho phần còn lại khi có bữa thực tế. Preview không ghi kế hoạch; xác nhận mới ghi. Mục đã ghi giữ lịch sử; B sửa dữ liệu thực tế.
C3: gom nguyên liệu theo foodId và đơn vị tương thích, lượng tính từ kế hoạch và override riêng, đánh dấu đã mua, refresh theo revision, NEEDS_REVIEW nếu nguồn/lượng đổi, truy vết đóng góp từng món. Nhật ký B không tự thay đổi danh sách mua.

## Logic kỹ thuật

Ngày 2026-11-30, người dùng xác nhận chuyển sang MySQL. Chuẩn hiện hành trong DECISIONS.md thay các chi tiết SQL Server/driver trong báo cáo PDF cũ. Database chọn qua DB_NAME; UUID CHAR(36), InnoDB, utf8mb4_0900_as_cs, DATE và DATETIME(3) UTC. Các PDF gốc giữ nguyên làm nguồn lịch sử.
- Web và backend dùng TypeScript, pnpm, Knex.js và MySQL2 trong repository chung. Thành viên C đặt chuẩn tích hợp V1. Các mô-đun dùng UUID, chuỗi decimal và hợp đồng auth/reader trong [nhật ký quyết định](DECISIONS.md#hợp-đồng-tích-hợp-v1).
- Dinh dưỡng nguyên liệu = lượng quy đổi / lượng gốc × giá trị gốc; mỗi phần = tổng công thức / số phần. Lượng mua = lượng công thức / số phần × số phần dự kiến. Không quy đổi thiếu hệ số; không coi dữ liệu thiếu là 0.
- Gợi ý V1: mặc định sáng/trưa/tối 25/35/40%; thử 0.5, 1, 1.5, 2 phần; lọc quyền, ACTIVE, meal type, dữ liệu đủ, thành phần tránh; score = abs(kcal ứng viên - ngân sách bữa)/max(kcal mục tiêu ngày,1) + 0.1 nếu không khớp sở thích. Tie-break: ít dùng hơn trong tuần, recipeVersionId, khẩu phần tăng dần. Không có ứng viên thì cảnh báo, không nới ràng buộc. Đây là cấu hình phần mềm thử nghiệm, không phải tư vấn dinh dưỡng. Từ 2026-12-01, thuật toán này sinh tập ứng viên và là đường dự phòng; AI cục bộ chọn trong tập đó, giải thích và đề xuất ý tưởng món mới (SPEC mục 24.3).
- Điều chỉnh: T mục tiêu, E tổng kcal thực tế đã xác nhận, K tổng mục kế hoạch còn giữ và chưa ghi, R=T-E-K. Không tính trùng dữ liệu kế hoạch và thực tế; R<=0 hoặc thiếu T thì cảnh báo, không ép bỏ bữa. Kiểm tra sourceToken/revision khi xác nhận.
- Tích hợp: GoalReader.activeAt, FoodReader.get, MealReader.readConfirmed; C cung cấp readForDraft, readPlan, planStatus (tùy chọn). A cấp định danh/mục tiêu; B tạo và xác nhận draft; D chỉ đọc. Hợp đồng đề xuất chi tiết ở mục 26 báo cáo.
- C1–C3 đã có bốn migration MySQL; migration 004 thêm snapshot dấu mua trước archive, không khôi phục được trạng thái đã mất của archive cũ. C1 đọc nguồn B qua `FoodReader.get(..., trx?)` trong transaction lưu theo xác nhận mới. C2 dùng `WeeklyPlans`, `PlanItems`, `PlanItemHistory` và `PlanRequests`. FK tới `Users(id)` và `Foods(id)` chờ migration thật của A/B. Xem schema, thiết kế C3 và hợp đồng API tại mục 14–18, 26–27 đặc tả.
- API: lấy userId từ auth; 401 phiên hết hạn, 404 tài nguyên ngoài quyền, 422 validation, 409 stale revision hoặc xung đột; create có requestId/idempotency. Không dùng total client gửi làm nguồn chuẩn.
- Fixture F-GEN: 1800 kcal/ngày, 21 mục/tuần, 1.5 phần mỗi món, 12600 kcal/tuần; 3150 g mỗi nguyên liệu. F-INT: P1 400 kcal/phần, B xác nhận 0.75=300; P2 đổi 1→2 quả trứng, tổng mua 3→4, B vẫn 300 kcal. Dữ liệu giả định chỉ dùng dev/test, không dùng production.

## Nguồn và ưu tiên
Quyết định người dùng mới nhất > hợp đồng đã chốt với nhóm > báo cáo C v2 > báo cáo nhóm cũ. Nếu mâu thuẫn hoặc thiếu dữ liệu, ghi rõ và hỏi trước khi chốt thiết kế ảnh hưởng tích hợp. Báo cáo có cả các mặc định đề xuất, không coi toàn bộ là quyết định nhóm.
