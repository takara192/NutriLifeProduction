# Báo cáo C v2 — bản trích chữ và bảng

Nguồn: NutriMate_Thanh_vien_C_v2.docx. Sơ đồ và wireframe không được chuyển sang Markdown; xem PDF kèm theo. Quyết định mới xem DECISIONS.md.

BÁO CÁO PHÂN TÍCH VÀ THIẾT KẾ

NutriMate

PHÂN HỆ THỰC ĐƠN VÀ MUA SẮM

C1. Quản lý công thức món ăn
C2. Lập và điều chỉnh thực đơn tuần
C3. Tạo và cập nhật danh sách mua sắm

| Thông tin | Nội dung |
| --- | --- |
| Đề tài | Xây dựng hệ thống web và ứng dụng di động hỗ trợ quản lý dinh dưỡng và tập luyện cá nhân hóa |
| Người thực hiện | Thành viên C (bổ sung họ tên, mã sinh viên) |
| Công nghệ | React • Express (Node.js) • MySQL — đã chốt |
| Trạng thái | Thiết kế V1 và cập nhật triển khai C1–C3; M5 chờ adapter thật. Trạng thái kiểm chứng xem PROGRESS.md. |
| Tài liệu nền | NutriMate – Phân tích nghiệp vụ và thiết kế hệ thống, 2026 |

2026

## Mục lục và phạm vi tài liệu

| Trang | Nội dung |
| --- | --- |
| 3 | 1. Tổng quan, phạm vi và ranh giới |
| 4 | 2. Yêu cầu chức năng và phi chức năng |
| 5 | 3. Mô hình ca sử dụng |
| 6 | 4. C1 – Đặc tả quản lý công thức |
| 7 | 5. C1 – Tính dinh dưỡng và sơ đồ tuần tự |
| 8 | 6. C2 – Đặc tả lập thực đơn |
| 9 | 7. C2 – Gợi ý và điều chỉnh thực đơn |
| 10 | 8. C2 – Thuật toán và xử lý đồng thời |
| 11 | 9. C3 – Đặc tả danh sách mua sắm |
| 12 | 10. C3 – Gom nguyên liệu và hòa giải |
| 13 | 11. Thiết kế giao diện web |
| 14 | 12. Thiết kế giao diện web (tiếp) |
| 15 | 13. Thiết kế kiến trúc và lớp |
| 16 | 14. ERD và nguyên tắc lưu trữ |
| 17 | 15. Từ điển dữ liệu công thức và kế hoạch |
| 18 | 16. Từ điển dữ liệu mua sắm và ràng buộc |
| 19 | 17. Hợp đồng REST API |
| 20 | 18. Ví dụ hợp đồng API |
| 21 | 19. Tích hợp A–B–C–D |
| 22 | 20. Kế hoạch kiểm thử |
| 23 | 21. Kiểm thử ngoại lệ, tích hợp và nghiệm thu |
| 24 | 22. Lộ trình triển khai, quyết định cần chốt |
| 25–31 | 23–29. Đặc tả triển khai bổ sung và nội dung cần chốt |

Căn cứ: báo cáo nhóm, mục 2.5.7–2.5.9, 2.6, 2.7.3, 2.9–2.13 và 3.2–3.4; phân công mới và xác nhận của thành viên C. Bản 2.0 thiết kế xây dựng mới, thuật toán theo quy tắc (v1), AI là hướng mở rộng; từ 2026-12-01 gợi ý C2 kết hợp AI cục bộ và thuật toán (mục 24.3). Mục 23–29 cụ thể hóa các quyết định kỹ thuật. Số liệu mẫu không dùng để tư vấn dinh dưỡng.

> Cập nhật triển khai 2026-11-30: người dùng đã yêu cầu chuyển toàn bộ sang MySQL. Nội dung kỹ thuật MySQL ở bản Markdown này và DECISIONS.md thay mô tả SQL Server trong PDF gốc; PDF được giữ để đối chiếu sơ đồ/lịch sử.

## 1. Tổng quan, phạm vi và ranh giới

### 1.1. Bài toán và mục tiêu

Phân hệ C biến mục tiêu dinh dưỡng của người dùng thành kế hoạch ăn uống trong bảy ngày. Công thức có định lượng là nguồn để tính dinh dưỡng dự kiến và tổng nguyên liệu cần mua. Kế hoạch là dữ liệu dự kiến, tách khỏi nhật ký thực tế của B; người dùng được điều chỉnh kế hoạch sau khi đã ghi nhận bữa ăn.

### 1.2. Phạm vi sở hữu

| Mô-đun | Đầu vào | Sản phẩm |
| --- | --- | --- |
| C1 | Danh mục Foods/FoodServings từ B | Công thức, phiên bản, định lượng, dinh dưỡng mỗi phần |
| C2 | Công thức, mục tiêu theo ngày từ A, nhật ký B | Thực đơn 7 ngày, khẩu phần, gợi ý đổi món, tổng ngày |
| C3 | Các mục kế hoạch và phiên bản công thức | Danh sách gộp nguyên liệu, lượng chỉnh, cờ đã mua/cần xem lại |

### 1.3. Tích hợp và ranh giới dữ liệu

| Bên | C đọc / cung cấp | Không thuộc trách nhiệm C |
| --- | --- | --- |
| A | Đọc định danh từ phiên, mục tiêu hiệu lực, sở thích và thành phần cần tránh; trả trạng thái lập tuần nếu A có lịch nhắc | Đăng nhập, hồ sơ, mục tiêu, thông báo |
| B | Đọc thực phẩm, khẩu phần chuẩn, bữa xác nhận; cung cấp mục thực đơn cho bản nháp | Ghi, sửa, xóa bữa thực tế; danh mục chuẩn |
| D | Cung cấp dữ liệu kế hoạch và lịch sử theo ngày | Báo cáo, tập luyện và trợ lý tiến độ |

### 1.4. Giới hạn phiên bản đầu

Web là nền tảng chính cho C1–C3 và mở bản nháp B từ kế hoạch. Phạm vi Android C2 gồm xem thực đơn tuần. Phạm vi Android C3 gồm xem danh sách mua và đánh dấu đã mua. Không làm đặt mua, thanh toán, tồn kho, tối ưu ngân sách, lưu mẫu hoặc chế độ điều trị. Cập nhật 2026-12-01: gợi ý C2 kết hợp AI chạy cục bộ và thuật toán theo quy tắc (mục 24.3); thuật toán vẫn lọc ràng buộc, tính số liệu và là đường dự phòng.

## 2. Yêu cầu chức năng và phi chức năng

| Mã | Yêu cầu chức năng | Điều kiện nghiệm thu |
| --- | --- | --- |
| FR-C1-01 | Xem, tìm, tạo và sửa công thức | Chỉ đọc món mẫu/riêng được phép; có phiên bản khi lưu |
| FR-C1-02 | Chọn nguyên liệu và số phần; xem trước dinh dưỡng | Backend tính đúng đơn vị, tổng và mỗi phần |
| FR-C1-03 | Lưu nháp / lưu trữ công thức | Nháp không được chọn vào thực đơn; bản cũ vẫn đọc được |
| FR-C2-01 | Xem, lập và xác nhận thực đơn theo tuần | Một tuần 7 ngày, nhiều món mỗi bữa, mục tiêu theo ngày |
| FR-C2-02 | Thêm, đổi, bỏ món hoặc đổi khẩu phần | Lưu lịch sử, tăng revision, tổng ngày cập nhật |
| FR-C2-03 | Gợi ý dựa trên mục tiêu và bữa đã ghi | Lọc ràng buộc; không tự ghi; không cộng trùng thực tế |
| FR-C2-04 | Chuyển mục dự kiến cho B | B tạo nháp, người dùng xác nhận độc lập |
| FR-C3-01 | Tạo và làm mới danh sách mua | Gom đúng foodId, đơn vị tương thích, sourceRevision |
| FR-C3-02 | Chỉnh lượng, đánh dấu mua, xem lý do tổng | Lưu computedQty và overrideQty riêng |
| FR-C3-03 | Hòa giải khi đổi kế hoạch | Giữ trạng thái nếu nguồn/lượng khớp; gắn cờ khi đổi |

### 2.1. Yêu cầu phi chức năng

| Nhóm | Tiêu chí thiết kế |
| --- | --- |
| Bảo mật | Xác thực middleware chung; lọc chủ sở hữu tại backend; không nhận userId từ body làm căn cứ quyền. |
| Nhất quán | Giao dịch MySQL, revision, khóa duy nhất; không trả danh sách cũ là hiện hành. |
| Khả dụng | Có loading, empty, error, retry; không mất dữ liệu đang nhập khi lỗi có thể phục hồi. |
| Hiệu năng | Phân trang danh sách, truy vấn theo user/week, tính theo tập dữ liệu; đo p50/p95 trước khi chốt ngưỡng. |
| Truy vết | Ghi requestId, planId, revision, mã lỗi; không log token hoặc dữ liệu nhạy cảm không cần thiết. |

## 3. Mô hình ca sử dụng

Hình C.1. Biểu đồ ca sử dụng phân hệ C (mức nghiệp vụ).

Tác nhân chính là người dùng đã đăng nhập. Các mô-đun A, B và D là miền tích hợp bên trong cùng backend, không phải người dùng độc lập. Kiểm tra xác thực, quyền sở hữu và dữ liệu đầu vào là điều kiện chung của mọi ca sử dụng.

| Mã UC | Tên ca sử dụng | Kết quả |
| --- | --- | --- |
| UC-C1.1 | Xem danh sách / chi tiết công thức | Công thức hợp lệ trong phạm vi quyền |
| UC-C1.2 | Tạo / sửa / xem trước công thức | Nháp hoặc phiên bản mới |
| UC-C1.3 | Lưu trữ công thức | Không còn chọn mới; lịch sử giữ nguyên |
| UC-C2.1 | Lập / xem tuần | Kế hoạch chính thức sau xác nhận |
| UC-C2.2 | Thêm, đổi, bỏ món; sửa phần | Mục thay đổi, revision mới |
| UC-C2.3 | Gợi ý và ghi đã ăn | Phương án chưa chốt hoặc bản nháp B |
| UC-C3.1 | Xem / làm mới danh sách mua | Danh sách theo revision nguồn |
| UC-C3.2 | Chỉnh lượng / trạng thái | Dòng mua sắm cập nhật |

## 4. C1 – Đặc tả quản lý công thức

Mục tiêu: dùng công thức chuẩn hóa để tính dinh dưỡng mỗi phần và lượng nguyên liệu khi lập thực đơn.

| Thuộc tính | UC-C1.2 – Tạo hoặc sửa công thức |
| --- | --- |
| Tác nhân / kích hoạt | Người dùng mở “Tạo công thức” hoặc “Chỉnh sửa”. |
| Tiền điều kiện | Phiên hợp lệ; khi sửa, công thức thuộc người dùng và chưa lưu trữ. Danh mục B có nguyên liệu. |
| Đầu vào | Tên, số phần, nguyên liệu (foodId, amount, unit), tên hiển thị tùy chọn; hướng dẫn nấu tùy chọn. |
| Hậu điều kiện | Lưu DRAFT khi người dùng chọn Lưu nháp. Công bố bản sửa khi đủ điều kiện và giữ bản công bố bất biến. Mục kế hoạch cũ giữ phiên bản đã chọn. |

### 4.1. Luồng chính

| Bước | Người dùng / hệ thống |
| --- | --- |
| 1 | Mở biểu mẫu, nhập tiêu đề và số phần ăn. |
| 2 | Tìm thực phẩm từ B; chọn định danh chuẩn, lượng và đơn vị của từng dòng. |
| 3 | Web gọi API xem trước; backend kiểm tra quyền, hệ số quy đổi và dinh dưỡng. |
| 4 | Web hiển thị tổng và mỗi phần; người dùng sửa hoặc xác nhận lưu. |
| 5 | Backend kiểm tra lại, lưu phiên bản cùng nguyên liệu trong giao dịch. |
| 6 | Web hiển thị công thức. Bộ chọn C2 dùng phiên bản đang công bố, còn đủ điều kiện chọn. |

### 4.2. Luồng ngoại lệ và các thao tác liên quan

E1. Số phần ≤ 0, lượng ≤ 0 hoặc thiếu trường công bố: 422, đánh dấu đúng trường; nháp có thể lưu khi dữ liệu chưa đủ nhưng không chứa lượng âm. E2. Thiếu quy đổi/dinh dưỡng: hiển thị chưa đủ dữ liệu, cho sửa hoặc giữ nháp; không suy diễn hệ số. E3. Công thức đã đổi: 409, xem bản mới trước khi lưu. E4. Không có quyền: 404. E5. Lưu trữ công thức: xác nhận, chặn chọn mới; không xóa phiên bản đã tham chiếu.

UC-C1.1 đọc danh sách theo bộ lọc từ khóa, trạng thái, phân trang; chi tiết hiển thị phiên bản hiện hành và dữ liệu theo phần. UC-C1.3 sử dụng lưu trữ logic, không xóa cứng bản đã được tham chiếu.

**Cập nhật ngày 2026-11-30.** Khi đang có bản công bố, **Lưu nháp** giữ bản công bố hiển thị và chọn được trong C2. Chủ sở hữu tiếp tục chỉnh nháp trong C1. Sau khi công bố bản sửa thành công, các lần chọn mới dùng phiên bản mới. Mục thực đơn đã lưu tiếp tục dùng `recipeVersionId` đã tham chiếu.

## 5. C1 – Tính dinh dưỡng và sơ đồ tuần tự

### 5.1. Quy tắc tính

Với mỗi nguyên liệu i, qᵢ là lượng đã quy đổi sang đơn vị gốc, bᵢ là lượng tham chiếu trong dữ liệu của B, nᵢ là một giá trị dinh dưỡng trên bᵢ, S là số phần công thức. Backend tính riêng cho năng lượng, protein, carbohydrate và chất béo:

Nᵢ = qᵢ / bᵢ × nᵢ;    N(công thức) = ΣNᵢ;    N(mỗi phần) = N(công thức) / S.
N(mục thực đơn) = N(mỗi phần) × số phần dự kiến.

Ví dụ giả định: 300 g nguyên liệu X, 120 kcal/100 g; tổng 360 kcal. Công thức 2 phần có 180 kcal/phần. Đổi sang 3 phần giữ nguyên lượng nguyên liệu cho 120 kcal/phần. Chọn 1,5 phần của bản 2 phần cần 225 g và 270 kcal. Chỉ làm tròn khi hiển thị; lưu giá trị thập phân đủ chính xác.

Hình C.2. Tuần tự xem trước và lưu phiên bản công thức.

Khi lưu, backend đọc lại dữ liệu B và tính kết quả chính thức; nếu dữ liệu tham chiếu khác lần xem trước, yêu cầu xem lại trước khi công bố (đề xuất). Mỗi phiên bản đã công bố giữ định lượng, hệ số và giá trị dinh dưỡng đã dùng để C2/C3 tính lại nhất quán.

## 6. C2 – Đặc tả lập thực đơn

| Thuộc tính | UC-C2.1 – Lập thực đơn tuần |
| --- | --- |
| Tác nhân / kích hoạt | Người dùng chọn tuần trên web và chọn lập thủ công hoặc gợi ý. |
| Tiền điều kiện | Phiên hợp lệ; có công thức khả dụng. Nếu thiếu mục tiêu, cho lập tay và thông báo thiếu cơ sở đối chiếu. |
| Đầu vào | Ngày đầu tuần, ngày và loại bữa, recipeVersionId, số phần; mục tiêu A và ràng buộc cá nhân. |
| Hậu điều kiện | Một WeeklyPlan theo tài khoản/tuần, PlanItems theo ngày; revision 1 khi tạo; C3 cần tính theo revision mới. |

### 6.1. Luồng chính

| Bước | Xử lý |
| --- | --- |
| 1 | Chọn tuần. Backend chuẩn hóa về thứ Hai theo lịch địa phương; tải thực đơn nếu đã có. |
| 2 | Lấy mục tiêu hiệu lực cho từng ngày và danh mục công thức được quyền chọn. |
| 3 | Người dùng chọn lập tay hoặc xem gợi ý; thay đổi ở web chưa phải kế hoạch chính thức. |
| 4 | Chọn món, khẩu phần, ngày, bữa; giao diện hiện tổng dự kiến từng ngày, cảnh báo khi thiếu mục tiêu. |
| 5 | Xác nhận lưu; backend kiểm tra ngày trong tuần, quyền và tính khả dụng của phiên bản, lượng dương. |
| 6 | Lưu kế hoạch và mục trong giao dịch, tạo trạng thái mua sắm cần làm mới. Hiển thị revision và tổng ngày. |

### 6.2. Ngoại lệ

Không có công thức hợp lệ: chuyển C1. Tuần đã tồn tại: trả 409, mở kế hoạch hiện có. Thiếu mục tiêu: lập tay, không tự suy ra kcal. Thành phần cần tránh đã biết: chặn chọn/lưu; nếu thông tin chưa đủ để kiểm tra ràng buộc, không tự gợi ý hoặc lưu món đó cho đến khi xác minh. Không nới ràng buộc để lấp ô trống.

### 6.3. Quy ước kế hoạch

Thiết kế v1: thứ Hai đến Chủ nhật, mealType = BREAKFAST/LUNCH/DINNER/SNACK; nhiều món cùng bữa. Gợi ý mặc định 3 bữa chính; bữa phụ thêm thủ công. DATE theo lịch địa phương. Cho lưu tuần chưa đủ bữa. Trạng thái phục vụ nhắc lập tuần chỉ bổ sung nếu nhóm xác nhận A có lịch nhắc.

## 7. C2 – Gợi ý và điều chỉnh thực đơn

| Thuộc tính | UC-C2.2 / UC-C2.3 – Thay món |
| --- | --- |
| Tiền điều kiện | Có kế hoạch đã xác nhận; mục cần sửa thuộc chủ tài khoản. Gợi ý thay thế ưu tiên mục chưa ghi nhận. |
| Kích hoạt | Người dùng chọn bữa còn lại, yêu cầu gợi ý hoặc chỉnh trực tiếp. |
| Đầu vào | planItemId, expectedPlanRevision, recipeVersionId, portions; bữa thực tế B và mục tiêu A. |
| Hậu điều kiện | Chỉ khi xác nhận hợp lệ: lưu lịch sử mục cũ, cập nhật mục, tăng revision, đánh dấu C3 cần làm mới. Không sửa Meals của B. |

### 7.1. Luồng chính

1. Đọc kế hoạch hiện hành, công thức, mục tiêu đúng ngày và bữa đã xác nhận.
2. Lọc ứng viên theo thành phần tránh, khả dụng và quyền truy cập; xếp hạng theo độ phù hợp mục tiêu, sở thích.
3. Hiển thị phương án, số phần, tổng dự kiến sau đổi, chênh lệch và nguyên liệu chịu ảnh hưởng.
4. Người dùng chọn phương án và xác nhận với revision đang hiển thị.
5. Backend kiểm tra lại, lưu lịch sử và tăng revision; C3 làm mới danh sách. D đọc cả kế hoạch và thực tế.

Hình C.3. Tuần tự gợi ý và xác nhận thay món.

Ngoại lệ: nếu không có ứng viên, giải thích ràng buộc và cho lập thủ công hợp lệ; nếu 409, tải phiên bản mới và xác nhận lại. Nếu chỉ xem gợi ý hoặc hủy, không thay đổi dữ liệu chính thức.

## 8. C2 – Thuật toán và xử lý đồng thời

### 8.1. Thuật toán theo quy tắc (v1 đã chọn)

Tách mục tiêu năng lượng theo ngày và trạng thái bữa. Tính tổng năng lượng đã ghi từ B, cộng các mục dự kiến chưa ghi ngoài mục đang thay. Mục đã liên kết bữa thực tế không cộng lại phần dự kiến; nếu B ghi thêm món ngoài kế hoạch, cộng năng lượng thực tế đúng một lần. Khi có nhiều món trong bữa, dùng liên kết cấp dòng của B để đối chiếu; không gán toàn bộ bữa cho từng món.

remaining = targetKcal - actualKcal - otherUnloggedPlannedKcal
if remaining <= 0: return warningWithoutSuggestion()
for recipe in eligibleRecipes:
  for portions in [0.5, 1, 1.5, 2]:
    candidateKcal = recipe.perServingKcal * portions
    score = abs(remaining - candidateKcal) / max(targetKcal, 1)
    score += preferencePenalty(recipe)  # 0 hoặc 0.1
    collect(candidate, score)
return top 5 sorted by (score, usage, recipeVersionId, portions)

Mục 24–25 xác định chi tiết cách lập tuần và chọn món. Thiếu mục tiêu: chỉ tra cứu công thức và lập tay. Ngân sách ≤ 0: cảnh báo, không tự đề xuất bỏ bữa. Gợi ý là heuristic hỗ trợ lập kế hoạch, không bảo đảm tối ưu hoặc phù hợp chế độ ăn y khoa.

### 8.2. Giao dịch cập nhật kế hoạch

Dùng cùng thứ tự khóa: WeeklyPlans → PlanItems/History → ShoppingLists/Items. Trong transaction, kiểm tra chủ và expectedPlanRevision; cập nhật có điều kiện revision hiện tại, chỉ thành công khi đúng một dòng; ghi lịch sử, tăng revision, gắn danh sách STALE nếu có. Rollback nếu một bước lỗi. Lệnh thêm/bỏ món cũng theo cùng quy tắc. Mục đã được B tham chiếu không xóa cứng; đề xuất không cho đổi trực tiếp mục đã ghi, chỉ cho điều chỉnh bữa còn lại.

### 8.3. Ví dụ

Mục tiêu 1.800 kcal; thực tế 700 kcal; các món chưa ghi khác 600 kcal. Món đang thay có ngân sách 500 kcal; ứng viên 450 kcal và 550 kcal đều lệch 50 kcal, dùng sở thích rồi khóa sắp xếp để phân định. Nếu kế hoạch v4 đã được thiết bị khác cập nhật thành v5, xác nhận v4 trả 409 và không ghi thêm lịch sử hay thay danh sách.

## 9. C3 – Đặc tả danh sách mua sắm

| Thuộc tính | UC-C3.1 – Tạo / làm mới danh sách |
| --- | --- |
| Tác nhân / kích hoạt | Người dùng mở mua sắm hoặc làm mới sau đổi món. |
| Tiền điều kiện | Có WeeklyPlan thuộc tài khoản. Các mục có định lượng và phiên bản công thức. |
| Đầu vào | planId, revision nguồn; các mục đang hiệu lực, phiên bản nguyên liệu. |
| Hậu điều kiện | Một ShoppingList hiện hành/plan, các dòng gộp, sourceRevision đúng kế hoạch; trạng thái mua được hòa giải. |

### 9.1. Luồng chính

| Bước | Xử lý |
| --- | --- |
| 1 | Đọc đúng revision của kế hoạch cùng danh sách mua đang lưu. |
| 2 | Nhân lượng mỗi nguyên liệu theo số phần dự kiến; chuẩn hóa đơn vị tương thích. |
| 3 | Cộng theo foodId và đơn vị chuẩn, giữ riêng các nhóm không quy đổi được. |
| 4 | So tổng và nguồn đóng góp với danh sách cũ; giữ hoặc gắn cờ xem lại. |
| 5 | Kiểm tra revision trước khi chốt; ghi danh sách và dòng trong giao dịch. |
| 6 | Hiển thị lượng hệ thống tính, lượng chỉnh, trạng thái và chi tiết đóng góp từng món. |

### 9.2. UC-C3.2 – Chỉnh lượng và trạng thái

Người dùng sửa lượng mua (overrideQty), đặt lại về lượng tính (null), đánh dấu đã mua hoặc bỏ đánh dấu. Backend kiểm tra quyền, revision danh sách, phiên bản nguồn và lượng không âm; lưu override riêng, không sửa computedQty. Khi một dòng NEEDS_REVIEW, người dùng xem lại rồi xác nhận trạng thái mới. Dòng hết nhu cầu được lưu trữ và không tính vào danh sách hiện hành; nếu còn lượng đã chỉnh hoặc đã mua thì hiển thị cảnh báo riêng.

### 9.3. Ngoại lệ

Kế hoạch không có mục: danh sách rỗng có trạng thái rõ ràng. Thiếu hệ số để gộp giữa hai đơn vị: tách dòng, không quy đổi tùy ý. Khi kết quả tính thuộc revision cũ, không ghi đè danh sách mới; trả 409 hoặc làm mới lại. Khi lưu chỉnh lượng từ dữ liệu cũ, yêu cầu tải lại.

## 10. C3 – Gom nguyên liệu và hòa giải

### 10.1. Công thức và ví dụ

Lượng cần mua của một nguyên liệu từ một mục = lượng chuẩn của cả công thức / số phần của phiên bản × số phần dự kiến. Khóa gộp = (foodId, unit chuẩn). Ví dụ 150 g + 0,2 kg cùng nguyên liệu = 350 g. Nếu bỏ món 0,2 kg, còn 150 g; nếu trước đó đã mua, phải xem lại. Đơn vị “quả” và “g” chỉ gộp khi B cung cấp hệ số của đúng thực phẩm.

| Tình huống | Cách xử lý đề xuất |
| --- | --- |
| Dòng mới | computedQty mới; overrideQty = null; PENDING. |
| Nguồn đóng góp và lượng không đổi | Giữ overrideQty và trạng thái; giữ NEEDS_REVIEW nếu chưa xác nhận. |
| Lượng hoặc nguồn thay đổi | Giữ overrideQty để tham khảo, lưu lượng cũ, chuyển NEEDS_REVIEW; không tự coi là đã mua. |
| Dòng không còn trong kế hoạch | ARCHIVED, computedQty = 0; giữ dấu vết chỉnh/mua để xem lại, không cộng tổng hiện hành. |
| Xác nhận sau xem lại | Người dùng cập nhật hoặc xóa override; chọn PENDING/PURCHASED. |

Hình C.4. Tuần tự tính lại danh sách mua sắm.

Đề xuất refresh đồng bộ theo yêu cầu: PATCH kế hoạch trả refresh_required; web gọi refresh ngay. GET trả state STALE nếu sourceRevision khác planRevision; hiển thị nút làm mới. Trong lúc refresh, không cho đánh dấu mua trên nguồn cũ. Không tự điều chỉnh lượng mua khi B chỉ sửa bữa đã ăn.

## 11. Thiết kế giao diện web

### 11.1. Điều hướng và màn hình C1

Điều hướng từ thanh bên: Công thức → Thực đơn tuần → Danh sách mua sắm. Trang chi tiết công thức có thể mở từ ô món trong lịch. Tất cả giao diện có cùng cơ chế xác thực A.

| Màn hình / route đề xuất | Nội dung, hành vi |
| --- | --- |
| /recipes | Tìm kiếm; lọc món mẫu/riêng/nháp; thẻ tên, kcal/phần, số phần; tạo công thức. |
| /recipes/new, /recipes/:id/edit | Form tên, số phần, hướng dẫn tùy chọn; danh mục tìm kiếm từ B; thêm/xóa dòng; xem trước; lưu nháp/lưu. |
| /recipes/:id | Chi tiết nguyên liệu, dinh dưỡng tổng/mỗi phần, phiên bản, sửa/lưu trữ nếu thuộc người dùng. |

### 11.2. Wireframe C1 – Biểu mẫu công thức

| NutriMate / Công thức / Tạo mới |
| --- |
| Tên công thức: [ Cơm trứng mẫu                       ] |
| Số phần ăn: [ 2 ]       Hướng dẫn: [ nhập nội dung tùy chọn ] |
| Nguyên liệu         \|     Lượng    \|    Đơn vị    \|    Thao tác |
| Trứng (F1)           \|       4         \|    quả         \|    Xóa |
| Cơm (F2)             \|      200       \|    g            \|    Xóa |
| [ + Thêm nguyên liệu ]                        [ Xem trước dinh dưỡng ] |
| Tổng công thức: 800 kcal (mẫu)  \|  Mỗi phần: 400 kcal (mẫu) |
| Protein / Carb / Fat: hiển thị từ backend; thiếu dữ liệu ghi rõ |
| [ Hủy ]                         [ Lưu nháp ]                     [ Lưu công thức ] |

Hình C.5. Wireframe cấu trúc trang công thức; số liệu minh họa.

### 11.3. Trạng thái và kiểm tra

Form giữ dữ liệu đang nhập khi 422; đánh dấu từng dòng lỗi (amount, unit, foodId). Nút lưu bị khóa trong lúc gửi; khi 409 hiển thị phiên bản mới và cho người dùng đối chiếu. Kết quả preview cũ bị vô hiệu hóa khi chỉnh dữ liệu. Món mẫu chỉ đọc; có thể tạo công thức riêng mới từ danh mục nếu cần (không bắt buộc sao chép).

## 12. Thiết kế giao diện web (tiếp)

### 12.1. C2 – Lịch tuần

Route /weekly-plans?week=2026-11-23. Thanh đầu trang có chuyển tuần, lập thủ công, gợi ý, lưu. Mỗi ô bữa có danh sách món, khẩu phần, kcal và trạng thái liên kết B. Ô trống cho phép thêm món; khi bấm Ghi đã ăn chuyển sang B qua điểm tích hợp.

| Bữa | T2 23/11 | T3 24/11 | T4 25/11 | T5 | T6 | T7 | CN |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Sáng | + món | + món | + món | + | + | + | + |
| Trưa | P1 · 400 | + món | + món | + | + | + | + |
| Tối | P2 · 350 | + món | + món | + | + | + | + |
| Phụ | + món | + món | + món | + | + | + | + |
| Tổng kcal | 750 | — | — | — | — | — | — |

Hình C.6. Wireframe lịch tuần (số liệu giả định, — là chưa có mục).

Modal thay món: món hiện tại, mục tiêu ngày, năng lượng đã ghi, ứng viên, khẩu phần, chênh lệch và nguyên liệu thay đổi; nút Hủy / Xác nhận. Hiện cảnh báo khi revision cũ. Trên màn hình nhỏ, lịch chuyển thành danh sách từng ngày.

### 12.2. C3 – Danh sách mua sắm

Route web `/shopping?week=YYYY-MM-DD`; bỏ week để mở tuần hiện tại. Endpoint API tương ứng là `/api/v1/weekly-plans/:id/shopping-list`. Màn hình hiển thị khoảng ngày và có nút Tuần trước, Tuần hiện tại, Tuần sau. Khi chưa có thực đơn, liên kết mở đúng tuần trong Thực đơn tuần. Màn hình cũng hiển thị phiên bản nguồn, nút làm mới và bộ lọc Cần mua / Đã mua / Cần xem lại. Mở dòng để xem đóng góp theo từng món.

| Nguyên liệu | Tính từ kế hoạch | Lượng chỉnh | Trạng thái |
| --- | --- | --- | --- |
| Trứng | 4 quả | — | Cần xem lại (trước 3 quả) |
| Cơm | 200 g | 250 g | Cần mua |
| Dầu ăn | 30 ml | — | Đã mua |

Hình C.7. Wireframe danh sách mua sau đổi món.

Trạng thái chung: loading → hiển thị hoặc empty; lỗi mạng → thử lại; 401 → yêu cầu đăng nhập; 404 → không tìm thấy; 409 → tải dữ liệu mới; STALE → thông báo chưa đồng bộ, khóa thao tác mua cho đến khi làm mới. Các nút có nhãn rõ, không chỉ dùng màu để biểu thị lỗi.

## 13. Thiết kế kiến trúc và lớp

Giữ mô hình client–server và modular monolith theo báo cáo nhóm. React gọi REST qua HTTPS. Express sử dụng middleware xác thực, validation, controller, service nghiệp vụ và repository truy vấn MySQL. Service C gọi hợp đồng đọc của A/B trong cùng backend; không tự cập nhật bảng của A/B/D.

Hình C.8. Sơ đồ lớp dịch vụ và phụ thuộc (lớp logic; JavaScript có thể hiện thực bằng module/function).

| Thành phần | Trách nhiệm |
| --- | --- |
| RecipeService | Tạo phiên bản, tính dinh dưỡng, kiểm tra nguyên liệu và quyền. |
| MealPlanService | Lập tuần, xếp hạng gợi ý, cập nhật theo revision, tạo dữ liệu nguồn cho B/D. |
| ShoppingService | Chuẩn hóa/gom, hòa giải, làm mới và cập nhật lượng mua. |
| NutritionCalculator | Hàm thuần, số thập phân, chuẩn hóa và nhân theo khẩu phần. |
| Repositories | SQL tham số hóa; lọc userId; khóa giao dịch, ghi lịch sử. |
| GoalReader / FoodReader / MealReader | Hợp đồng đọc của A/B; kiểm tra quyền và dữ liệu nguồn. |

## 14. ERD và nguyên tắc lưu trữ

Hình C.9. ERD logic chi tiết, mở rộng Hình 2.13 của báo cáo nhóm.

Recipes và RecipeVersions tách định danh công thức khỏi dữ liệu bất biến đã công bố. WeeklyPlans và PlanItems tách kế hoạch tuần khỏi từng món; PlanItemHistory giữ ảnh chụp cũ khi đổi/bỏ món. ShoppingLists giữ một danh sách cho mỗi plan, ShoppingItems giữ lượng nguồn và lượng chỉnh. Users/Foods/Meals thuộc A/B, chỉ minh họa liên kết; migration C không tự tạo lại bảng của nhóm khác.

### 14.1. Quy ước kiểu dữ liệu đề xuất

Chuẩn V1 dùng InnoDB, charset `utf8mb4` và collation `utf8mb4_0900_as_cs`; `CHAR(36)` cho ID liên mô-đun, `DATE` cho ngày địa phương, `DATETIME(3)` UTC cho thời điểm kỹ thuật, `DECIMAL(18,6)` cho lượng và dinh dưỡng, `INT` cho revision/version và `VARCHAR` cho nội dung. ID và decimal qua REST là chuỗi. Session kết nối dùng UTC và READ COMMITTED; dữ liệu decimal giữ dạng chuỗi trong driver. Dùng FK `NO ACTION` cho bản ghi cần bảo toàn lịch sử. FK tới `Users(id)` và `Foods(id)` được thêm khi có migration A/B.

## 15. Từ điển dữ liệu công thức và kế hoạch

ID là `CHAR(36)`, D là `DECIMAL(18,6)`, T là `DATETIME(3)`. PK/FK/UQ là khóa chính/ngoại/duy nhất. Các bảng công thức và thực đơn bên dưới đã có migration ở M2 và M3.

| Bảng | Trường (kiểu, khóa) | Ràng buộc / ý nghĩa |
| --- | --- | --- |
| Recipes | id ID PK, ownerId ID NULL, revision INT, publishedVersionId/draftVersionId ID NULL, createdAt/updatedAt/archivedAt T | `ownerId = null` là món mẫu. Hai FK kết hợp bảo đảm bản được trỏ thuộc cùng công thức. Trạng thái suy ra từ thời điểm lưu trữ và bản đang công bố. |
| RecipeVersions | id ID PK, recipeId ID FK, version INT, title VARCHAR(150) NULL, servings D NULL, instructions LONGTEXT NULL, mealTypesJson VARCHAR(100), state VARCHAR(16), energyKcal/proteinG/carbG/fatG D NULL, previewJson LONGTEXT, createdAt T | UQ(recipeId, version). Bản công bố có đủ trường và dinh dưỡng. `mealTypesJson = []` áp dụng mọi bữa. Phiên bản lưu bất biến. `previewJson` giữ dinh dưỡng mỗi phần và các vấn đề dữ liệu của phiên bản. |
| RecipeIngredients | id ID PK, versionId ID FK, position INT, foodId ID, displayName VARCHAR(150), amount D, unit VARCHAR(24), normalizedQty D NULL, normalizedUnit VARCHAR(24) NULL, foodSnapshotJson LONGTEXT | UQ(versionId, position). Lượng dương. Snapshot giữ lượng/đơn vị tham chiếu, hệ số, dinh dưỡng, nhãn và revision từ B. |
| RecipeCreateRequests | ownerId/requestId ID PK, payloadHash VARCHAR(64), responseJson LONGTEXT | Tạo công thức và lưu kết quả chống lặp trong cùng giao dịch. Cùng khóa và payload trả kết quả tạo ban đầu. |
| WeeklyPlans | id ID PK; userId ID FK Users; weekStart DATE; revision INT; createdAt, updatedAt T | UQ(userId, weekStart); revision ≥ 1; weekStart thứ Hai. |
| PlanItems | id ID PK; planId ID FK; date DATE; mealType VARCHAR(16); recipeVersionId ID FK; portions D; state VARCHAR(16); fromRevision INT | portions > 0; date thuộc 7 ngày; ACTIVE/ARCHIVED. Lưu ổn định id khi sửa. |
| PlanItemHistory | planItemId ID FK; recipeVersionId ID FK; date DATE; mealType VARCHAR(16); portions D; fromRevision, toRevision INT | PK(planItemId, fromRevision). Khoảng hiệu lực [fromRevision, toRevision) của mục từng hoạt động. |
| PlanRequests | userId ID, operation VARCHAR(16), requestId ID, payloadHash VARCHAR(64), responseJson LONGTEXT | PK(userId, operation, requestId). responseJson nullable trong lúc reserve khóa của transaction chưa commit. Replay lệnh tạo tuần hoặc thêm món trong cùng giao dịch ghi. |

Dữ liệu công thức nháp có thể thiếu trường công bố. Dòng nguyên liệu đã chọn phải có lượng dương. `publishedVersionId` và `draftVersionId` được cập nhật độc lập khi lưu nháp. Công bố cập nhật `publishedVersionId` và xóa con trỏ nháp trong cùng giao dịch. Bộ chọn C2 lọc `Recipes.archivedAt IS NULL`, có `publishedVersionId` và `RecipeVersions.state=ACTIVE`. Recipes không có cột status; trạng thái API được suy ra. Kế hoạch đã lưu đọc phiên bản đã tham chiếu.

## 16. Từ điển dữ liệu mua sắm và ràng buộc

| Bảng | Trường (kiểu, khóa) | Ràng buộc / ý nghĩa |
| --- | --- | --- |
| ShoppingLists | id ID PK; planId ID FK UQ; sourceRevision INT NULL; revision INT; state VARCHAR(16); updatedAt T | Một list/plan; STALE/CURRENT; revision tăng khi refresh thay đổi hoặc chỉnh dòng. |
| ShoppingItems | id ID PK; listId ID FK; foodId ID (FK Foods chờ tích hợp); name VARCHAR(160); unit VARCHAR(24); computedQty D; overrideQty D NULL; previousComputedQty D NULL; status VARCHAR(20); sourceFingerprint VARCHAR(64); contributionsJson LONGTEXT; archivedSnapshotJson LONGTEXT NULL; updatedAt T | UQ(listId,foodId,unit); lượng ≥ 0; PENDING/PURCHASED/NEEDS_REVIEW/ARCHIVED. Snapshot archive giữ status, computedQty, overrideQty, purchaseQty và contributions trước archive; archive cũ không có snapshot thì trả null. |
| ShoppingContributions (tùy chọn) | id ID PK; shoppingItemId ID FK; planItemId ID FK; recipeIngredientId ID FK; sourceRevision INT; quantity D | Truy vết từng món; có thể thay bằng truy vấn phiên bản công thức và lịch sử. |
| IdempotencyKeys (đề xuất thay thế, chưa triển khai) | userId ID FK; operation VARCHAR(64); requestId VARCHAR(128); payloadHash VARCHAR(128); resultId ID; resultJson LONGTEXT; createdAt T | Không có bảng này trong schema C hiện hành. Chống lặp đang dùng RecipeCreateRequests và PlanRequests; không tạo thêm bảng chỉ để khớp đề xuất cũ. |

### 16.1. Chỉ mục và kiểm tra toàn vẹn

| Đề xuất | Mục đích |
| --- | --- |
| Recipes(ownerId,updatedAt) | Chỉ mục hiện có để tìm/sắp xếp theo chủ sở hữu; trạng thái được suy ra từ archivedAt và con trỏ phiên bản. |
| RecipeVersions(recipeId,version) UNIQUE | Phiên bản không trùng. |
| WeeklyPlans(userId,weekStart) UNIQUE | Một thực đơn/tuần. |
| PlanItems(planId,date,mealType,state) | Đọc lịch và tính tổng nhanh. |
| PlanItemHistory(planItemId,fromRevision) UNIQUE | Đọc lịch sử; service bảo đảm khoảng không giao nhau. |
| ShoppingItems(listId,foodId,unit) UNIQUE | Gom đúng khóa, không nhân đôi. |

Ràng buộc xuyên bảng (ngày thuộc tuần, quyền sở hữu, phiên bản công thức ACTIVE) kiểm ở service trong giao dịch; CHECK SQL cho lượng dương, enum trạng thái và revision. Thứ tự migration: bảng A/B đã có → Recipes → Versions → Ingredients → WeeklyPlans → PlanItems → History → ShoppingLists → Items → Contributions tùy chọn. Không tạo FK sang bảng chưa thống nhất.

## 17. Hợp đồng REST API

Đường dẫn giữ tên trong báo cáo nhóm; các endpoint thêm/bỏ món, gợi ý trước khi tạo tuần và chuyển bản nháp là bổ sung đề xuất. Tất cả cần phiên hợp lệ. GET 200; tạo 201; cập nhật 200; 401, 404, 409, 422 theo quy ước chung.

| Method / endpoint | Đầu vào chính / đầu ra |
| --- | --- |
| GET /recipes | q, scope (`all`/`mine`/`system`), status, page, pageSize → items, total. Mỗi mục có `energyKcalPerServing` và `publishedVersionId`. |
| GET /recipes/{id} | → thông tin công thức, revision, `published` và `draft` theo quyền xem. |
| GET /recipes/{id}/versions/{versionId} | → phiên bản chỉ định cùng snapshot phục vụ lịch sử. |
| GET /recipe-foods | q → thực phẩm hoạt động mà người dùng được đọc (id, name, baseUnit, units). |
| POST /recipe-previews | title, servings, instructions, mealTypes, ingredients → totals, perServing, ingredients, issues, sourceToken, canPublish. |
| POST /recipes | Nội dung công thức, requestId UUID, state (`DRAFT`/`ACTIVE`), sourceToken tùy chọn → công thức và revision. |
| PATCH /recipes/{id} | expectedRevision, nội dung và state (`DRAFT`/`ACTIVE`) hoặc chỉ revision và state `ARCHIVED`. |
| GET /weekly-plans?week={date}&revision={n} | Chuẩn hóa ngày về thứ Hai. Có thể bỏ week để mở tuần hiện tại và bỏ revision để xem bản hiện hành. Trả plan (null nếu chưa có), weekStart, items, days, revision, historical. |
| POST /weekly-plans | requestId, weekStart, items, sourceToken nếu từ gợi ý → planId, revision, totals. |
| GET /weekly-plan-recipes | date, mealType, q, page → công thức đã công bố thỏa ràng buộc, dinh dưỡng mỗi phần, total và pageSize. |
| POST /weekly-plan-previews | weekStart và items tùy chọn. Có items thì tính tổng của bản soạn thủ công. Không truyền items thì gợi ý tuần chưa có kế hoạch; mỗi item có thêm `selectedBy` (`AI`/`RULE`) và `reason`, response có `ideas[]` {name, mealType, reason} và `ai` {status `OFF`/`SKIPPED`/`USED`/`UNAVAILABLE`, model}. |
| POST /weekly-plans/{id}/suggestions | expectedPlanRevision và planItemId hoặc cặp date, mealType → candidates (theo thứ tự AI nếu có, kèm `selectedBy`, `reason`), sourceToken, warnings, tổng ngày, ngân sách còn lại, `ideas[]` và `ai`. |
| POST /weekly-plans/{id}/items (bổ sung) | requestId, expectedPlanRevision, date, mealType, recipeVersionId, portions, sourceToken nếu từ gợi ý → mục/revision. |
| PATCH /plan-items/{id} | expectedPlanRevision, recipeVersionId và portions (cả hai bắt buộc, kể cả chỉ đổi số phần), sourceToken nếu từ gợi ý → planRevision, shoppingListState. |
| DELETE /plan-items/{id} (bổ sung) | expectedPlanRevision qua query string → revision; lưu trữ mục. |
| GET /weekly-plans/{id}/shopping-list | → items, sourceRevision, planRevision, revision, state. |
| POST /weekly-plans/{id}/shopping-list/refresh | expectedPlanRevision → danh sách đồng bộ. |
| PATCH /shopping-items/{id} | expectedListRevision, overrideQty hoặc status → dòng và revision mới. |
| POST /plan-items/{id}/meal-draft (tích hợp B) | expectedPlanRevision, requestId → draftId do B tạo; không ghi Meals. |

Đường dẫn trong bảng tính từ `/api/v1`. C1 và C2 lấy người dùng từ `req.auth.userId`. Gọi lưu chính thức sẽ đọc lại danh mục B và đối chiếu `sourceToken` nếu kèm theo lệnh công bố. Xem mục 26 cho hợp đồng dữ liệu.

## 18. Ví dụ hợp đồng API

### 18.1. Xem trước dinh dưỡng C1

POST /recipe-previews
{ "title":"Cơm trắng", "servings":"2", "ingredients":[
  {"foodId":"3875060b-876d-430a-a2b9-425630238f01", "amount":"300", "unit":"g"}] }
200 { "totals":{"energyKcal":"360.000000"},
  "perServing":{"energyKcal":"180.000000"}, "issues":[], "canPublish":true }

Kết quả rút gọn theo fixture cơm 120 kcal/100 g. Response thật có tất cả chất, snapshot nguyên liệu và `sourceToken`. Các mã RV7, P2 ở ví dụ C2 là tên minh họa.

### 18.2. Đổi món C2 – theo Bảng 2.33 tài liệu nhóm

PATCH /plan-items/P2
{ "expectedPlanRevision":4, "recipeVersionId":"RV7", "portions":"1.000000" }
200 { "planItemId":"P2", "planRevision":5,
      "shoppingListState":"refresh_required" }
409 { "code":"PLAN_REVISION_CONFLICT", "currentRevision":5,
      "message":"Kế hoạch đã thay đổi. Vui lòng tải lại." }

### 18.3. Làm mới và đánh dấu mua C3

POST /weekly-plans/WP1/shopping-list/refresh
{ "expectedPlanRevision":5 }
200 { "id":"SL1", "sourceRevision":5, "revision":3,
  "state":"CURRENT", "items":[{"id":"SI1", "foodId":"F1",
  "unit":"quả", "computedQty":"4.000000", "overrideQty":null,
  "previousComputedQty":"3.000000", "status":"NEEDS_REVIEW"}] }
PATCH /shopping-items/SI1
{ "expectedListRevision":3, "overrideQty":"5.000000", "status":"PURCHASED" }
200 { "id":"SI1", "computedQty":"4.000000", "overrideQty":"5.000000",
      "status":"PURCHASED", "listRevision":4 }

### 18.4. Quy ước lỗi và xác thực

422 { "code":"VALIDATION_ERROR", "errors":[
 {"field":"ingredients[0].amount", "message":"Lượng phải dương"}]}

401 nếu phiên không hợp lệ; 404 nếu bản ghi không tồn tại trong phạm vi quyền; 409 khi revision hoặc khóa lặp xung đột. Backend chỉ trả revision hiện hành cho tài khoản có quyền đọc; không tin tổng dinh dưỡng hoặc tổng mua do frontend tự gửi.

## 19. Tích hợp A–B–C–D

Hình C.10. Biểu đồ hoạt động: từ kế hoạch đến bữa thực tế và đổi món.

| Hợp đồng nội bộ đề xuất | Dữ liệu / trách nhiệm |
| --- | --- |
| A.GoalReader.activeAt(userId,date) | Mục tiêu năng lượng, phiên bản hiệu lực, ràng buộc/sở thích (hồ sơ A). |
| B.FoodReader / MealReader | Định danh, đơn vị, hệ số, dinh dưỡng, khả năng truy cập; Meals/MealItems đã xác nhận theo ngày. |
| C.readForDraft(userId,itemId,revision) | Phiên bản công thức, khẩu phần, ngày/bữa, định lượng; B tạo nháp và lưu tham chiếu sau xác nhận. |
| C.readPlan(userId,period) / planStatus | Mục kế hoạch, tổng ngày, lịch sử cho D; trạng thái lập tuần cho A nếu phạm vi có nhắc. |

Nếu B lưu tham chiếu ở cấp bữa, cần thêm liên kết cấp MealItem cho nhiều món cùng bữa (mục 2.6.1 báo cáo nhóm); hai nhóm thống nhất snapshot/planRevision để đối chiếu lịch sử. Không cộng trùng một Meal với nhiều dòng liên kết.

## 20. Kế hoạch kiểm thử

Kiểm thử đơn vị cho hàm tính toán và hòa giải, kiểm thử API với MySQL thử nghiệm, kiểm thử UI và tích hợp A/B/D. Bảng ghi kết quả mong đợi. Kết quả thực chạy nằm trong `PROGRESS.md`.

| Mã | Dữ liệu và thao tác | Kết quả mong đợi |
| --- | --- | --- |
| C1-01 | 300 g, 120 kcal/100 g; 2 phần → 3 phần | 360 kcal tổng; mỗi phần 180 → 120 kcal. |
| C1-02 | Tạo ACTIVE với servings = 0 hoặc amount = -1 | 422 đúng trường, không tạo bản ACTIVE. |
| C1-03 | Thiếu hệ số bát/g hoặc dinh dưỡng | Cảnh báo, không tự tính; cho sửa hoặc lưu nháp. |
| C1-04 | Sửa công thức đã dùng trong tuần | Phiên bản mới; mục cũ giữ dinh dưỡng và nguyên liệu cũ. |
| C1-05 | U2 đọc/sửa công thức riêng U1 | 404; không rò dữ liệu. |
| C1-06 | Công thức có bản công bố v1. Lưu bản sửa thành nháp v2, rồi công bố v3. | Trong lúc còn nháp, C2 chọn được v1. Sau khi công bố, lần chọn mới dùng v3. Mục thực đơn vốn tham chiếu v1 giữ nguyên. |
| C2-01 | Lập tuần; đổi món/khẩu phần rồi xác nhận | Tổng ngày và revision đúng; danh sách làm mới đúng nguồn. |
| C2-02 | Không có ứng viên thỏa thành phần tránh | Thông báo ràng buộc, không lưu gợi ý; lập tay hợp lệ. |
| C2-03 | A đổi mục tiêu từ thứ Năm | Bốn ngày cuối tuần đọc mục tiêu mới; ngày trước đó đọc cũ. |
| C2-04 | Hai PATCH cùng revision 4 | Một 200 v5; một 409; một bản lịch sử. |
| C2-05 | Thêm mục ngày ngoài tuần hoặc portions = 0 | 422; dữ liệu không đổi. |
| C2-06 | Gợi ý đổi món, sau đó hủy | Không tăng revision, không sửa danh sách. |
| C2-07 | Tạo nháp từ P1, không xác nhận B | Nhật ký và kế hoạch chính thức không đổi. |
| C3-01 | 150 g + 0,2 kg → 350 g, bỏ 0,2 kg | 150 g; dòng đổi lượng NEEDS_REVIEW. |
| C3-02 | Cùng foodId, đơn vị không quy đổi | Hai dòng riêng, không cộng số học tùy ý. |

## 21. Kiểm thử ngoại lệ, tích hợp và nghiệm thu

| Mã | Dữ liệu và thao tác | Kết quả mong đợi |
| --- | --- | --- |
| C3-03 | Đã mua, nguồn/lượng không đổi khi refresh | Giữ PURCHASED và override. |
| C3-04 | Refresh v4 trong lúc plan lên v5 | Không ghi kết quả v4 đè v5; STALE hoặc 409. |
| C3-05 | Override 5 quả, computed 4 quả | Lưu riêng; tổng nguồn vẫn 4, lượng mua 5. |
| C3-06 | U2 sửa dòng U1; hoặc hai chỉnh cùng list revision | 404 hoặc 409 tương ứng; không sửa dữ liệu ngoài quyền. |
| C-INT-01 | P1 cần 2 trứng, 400 kcal; P2 cần 1 trứng; B ghi P1 0,75 phần | M1 = 300 kcal; mua vẫn 3 quả; D đọc M1. |
| C-INT-02 | Đổi P2 cần 2 quả; refresh danh sách | Mua 4 quả; M1 giữ 300 kcal, nguồn P1 vẫn truy vết được. |
| C-INT-03 | Gửi lại lệnh tạo cùng requestId / payload | Không tạo kế hoạch hoặc món trùng; khóa khác nội dung 409. |
| C-INT-04 | Lỗi giữa ghi lịch sử và update kế hoạch | Rollback toàn bộ; revision và trạng thái mua không đổi. |

### 21.1. Bằng chứng nghiệm thu

Chuẩn bị U1/U2, tuần 23–29/11/2026, danh mục và phiên bản công thức giả định. Lưu ảnh giao diện, request/response API, truy vấn CSDL trước/sau, revision, test log và commit SHA. Mỗi ca ghi expected, actual, pass/fail, môi trường, ngày chạy. Chưa điền actual hoặc pass/fail khi chưa chạy.

### 21.2. Kịch bản trình diễn

A đặt mục tiêu → C tạo công thức, lập thực đơn tuần và mở danh sách 3 quả trứng → B xác nhận P1 0,75 phần = 300 kcal → C gợi ý, xác nhận đổi P2 và mở danh sách 4 quả (cờ xem lại nếu đã mua) → D báo cáo bữa thực tế và buổi tập → A đăng xuất. Đối chiếu API/CSDL để chứng minh kế hoạch không ghi đè bữa thực tế.

## 22. Lộ trình triển khai, quyết định cần chốt

| Mốc | Công việc / bàn giao |
| --- | --- |
| 1. Hợp đồng chung | Chốt Users/Foods/Goals/Meals, auth, kiểu ID, giờ địa phương và lỗi API. Mock dữ liệu A/B; thiết lập migration. |
| 2. C1 | Schema, bộ công thức mẫu, tính toán, API preview/CRUD, màn hình React, test. |
| 3. C2 | Lịch tuần, thêm/sửa/bỏ, lịch sử và revision; gợi ý theo quy tắc; tích hợp A/B. |
| 4. C3 | Gom nguyên liệu, hòa giải, UI mua sắm; xử lý đồng thời và stale. |
| 5. Tích hợp | Kiểm thử A–B–C–D, ghi bằng chứng, sửa lỗi, chuẩn bị demo. |

### 22.1. Cấu trúc mã nguồn tham khảo

web/src/features/{recipes,weekly-plans,shopping}/
  components/  pages/  api/  tests/
backend/src/modules/{recipes,weekly-plans,shopping}/
  routes.js  controller.js  service.js  repository.js  validation.js
backend/src/shared/{auth,errors,db,decimal}/
database/migrations/  database/seeds/  tests/integration/

### 22.2. Các quyết định cần xác nhận với nhóm

1. Chốt hợp đồng A/B: kiểu ID, auth, mục tiêu theo ngày, danh mục và hệ số, liên kết bữa đã ghi.
2. Chốt tên bảng, quy ước phản hồi và migration chung; C xây mới, không phụ thuộc mã nguồn cũ.
3. Xác nhận A có lịch nhắc hay không; không chặn phát triển C1–C3.
4. Xác nhận chính sách mẫu công thức, phạm vi app, quy ước repo và công cụ kiểm thử.
5. Xem mục 23–29 để triển khai theo thiết kế mặc định và danh sách nội dung cần chốt.

### 22.3. Kết luận và tài liệu tham chiếu

C kết nối công thức, kế hoạch và mua sắm theo cùng phiên bản, tách biệt nhật ký thực tế. Phần thiết kế gốc phục vụ xây dựng mới; hiện đã có mã C1–C3, migration và giao diện. Kết quả thực chạy và giới hạn tích hợp nằm trong PROGRESS.md; không dùng phần thiết kế làm bằng chứng nghiệm thu. Nguồn: báo cáo NutriMate (2026), trang in 4–8, 21–26, 33–34, 39–40, 45–49, 52–54; phân công mới và xác nhận của thành viên C. A3 lịch nhắc còn chờ kết quả họp; tích hợp tùy chọn.

## 23. Cơ sở triển khai và quyết định thiết kế

Phiên bản 2.0 chuyển từ đặc tả đề xuất sang cơ sở phát triển xây dựng mới (greenfield). Thành viên C tự xây dựng C1–C3 từ đầu; không giả định có API, CSDL hoặc mã nguồn của đồ án cá nhân. Những nội dung chưa được cả nhóm xác nhận dưới đây là mặc định đề xuất của C, không phải quyết định đã được nhóm phê duyệt.

| Quyết định | Trạng thái và lý do |
| --- | --- |
| Công nghệ | ĐÃ CHỐT: React, Express (Node.js), MySQL; app chung Android Kotlin theo báo cáo nhóm. Backend modular monolith, không cần microservice riêng. |
| Người phụ trách | ĐÃ XÁC NHẬN: thành viên C phụ trách UI, frontend, API, nghiệp vụ, CSDL, kiểm thử và tích hợp C1–C3. |
| Nguồn mã | ĐÃ XÁC NHẬN: xây mới. Dùng adapter giả lập A/B để phát triển, thay bằng hợp đồng thật khi tích hợp. |
| Gợi ý thực đơn | ĐÃ CHỐT 2026-12-01 (thay quyết định V1 cũ): AI cục bộ chọn và giải thích trong tập ứng viên do thuật toán lọc theo mục tiêu năng lượng, ràng buộc và khẩu phần; AI được đề xuất ý tưởng món mới không kèm số liệu. Thuật toán là đường dự phòng. |
| Lịch nhắc | CHỜ HỌP: không yêu cầu C triển khai lịch nhắc. Nếu có, A đọc trạng thái kế hoạch qua hợp đồng chỉ đọc. |
| Quy ước triển khai | ĐÃ CHỐT V1: tuần thứ Hai–Chủ nhật; 3 bữa chính tự gợi ý, bữa phụ tùy chọn; một kế hoạch/tuần/tài khoản; công thức nhiều phiên bản. |
| CSDL & API chung | ĐÃ CHỐT V1: UUID, decimal dạng chuỗi, MySQL, lỗi chung và prefix /api/v1 theo DECISIONS.md. CHỜ TÍCH HỢP: migration Users/Foods và triển khai auth/goal/food/meal adapter thật của A/B. |

### 23.1. Phạm vi bàn giao tối thiểu

C1: quản lý công thức và xem trước kcal, protein, carbohydrate, fat. C2: lịch 7 ngày, lập tay, gợi ý tuần, chỉnh khẩu phần, thay món và gửi nguồn cho B. C3: gom nguyên liệu, điều chỉnh, đánh dấu mua, làm mới khi kế hoạch đổi. D đọc kế hoạch và dữ liệu lịch sử; C không tính thay báo cáo tiến độ.

### 23.2. Tiêu chí hoàn thành

Mỗi mô-đun có UI thao tác được, API có validation và kiểm quyền, migration C chạy trên môi trường thử, test có kết quả thực tế. Không đánh dấu hoàn thành chỉ vì đã có sơ đồ hoặc API mẫu. Các dữ liệu giả lập phải được tách khỏi môi trường sản xuất.

## 24. Thuật toán C2 – Gợi ý thực đơn 7 ngày

Thuật toán v1 là heuristic xác định được kết quả với cùng dữ liệu đầu vào. Backend tính từ công thức đã công bố, không dùng AI sinh số liệu. Từ 2026-12-01, các bước dưới đây sinh tập ứng viên và lựa chọn dự phòng; AI cục bộ chọn trong tập đó theo mục 24.3. Giới hạn mặc định: tối đa một món được gợi ý cho mỗi ô bữa chính, nhưng người dùng có thể thêm nhiều món thủ công.

| Tham số mặc định đề xuất | Giá trị và nguyên tắc |
| --- | --- |
| Tỷ lệ năng lượng | Sáng 25%, trưa 35%, tối 40%; tổng 100%. Đây là cấu hình phần mềm minh họa, không phải khuyến nghị ăn uống. |
| Khẩu phần thử | 0,5; 1; 1,5; 2. Khi nhập thủ công, khẩu phần thập phân dương; giới hạn trên theo validation chung. |
| Ứng viên | Công thức và phiên bản hiện hành ACTIVE, quyền đọc hợp lệ, đủ dinh dưỡng/quy đổi; lọc theo mealTypes nếu có; không có thành phần cần tránh. |
| Điểm | score = \|kcal ứng viên − ngân sách bữa\| / max(kcal mục tiêu ngày, 1) + 0,1 nếu không khớp sở thích đã khai báo. Nếu thiếu sở thích, phạt = 0. |
| Thứ tự | Điểm tăng dần; nếu bằng điểm ưu tiên món ít dùng hơn trong tuần, rồi recipeVersionId tăng dần và khẩu phần tăng dần. |
| Giới hạn | Gợi ý tuần: tối đa 4 công thức/ô, mỗi công thức giữ khẩu phần có điểm tốt nhất. Gợi ý thay một món: tối đa 5 phương án. Không có ứng viên hợp lệ thì để trống, trả warning và cho người dùng sửa. |

### 24.1. Trình tự sinh gợi ý ban đầu

for date in sevenLocalDates(weekStart):
  goal = goalReader.activeAt(userId, date)
  if no valid goal: mark date MANUAL_REQUIRED; continue
  slots, budgets = allocateRemaining(date, goal, confirmedMeals)
  for mealType in slots:  # mặc định sáng, trưa, tối
    budget = budgets[mealType]
    candidates = top4DistinctRecipes(rank(eligibleRecipes, budget, goal))
    if no candidates: warn NO_CANDIDATES; leave slot empty
ruleChoice = per slot: lowest score, then least used in week so far
choice = localAI.choose(slots with >= 2 candidates) validated, else ruleChoice
return items, day totals, ideas and warnings in preview (no DB write)

Áp dụng khi lập tuần chưa có kế hoạch; nếu đã có bữa thực tế trong ngày, không tạo gợi ý cho bữa đã ghi và chỉ phân bổ ngân sách còn lại theo mục 25. Ngày chưa có mục tiêu cho lập tay. Giữ cả tổng dự kiến và chênh lệch mục tiêu; không tự điều chỉnh hay khẳng định đạt chuẩn dinh dưỡng.

### 24.2. Độ phức tạp và giới hạn

Với R công thức đủ điều kiện, P = 4 khẩu phần và S ≤ 21 ô bữa, sắp xếp có độ phức tạp O(S·R·P·log(R·P)). Đọc tập công thức một lần, cache theo quyền trong phạm vi yêu cầu. V1 chưa tối ưu đồng thời cả tuần, chưa tính mục tiêu macro vào điểm; macro vẫn được hiển thị và tổng hợp.

### 24.3. Kết hợp AI cục bộ (quyết định 2026-12-01)

| Bước | Thành phần | Quy tắc |
| --- | --- | --- |
| 1. Tập ứng viên | Thuật toán (`weekCandidates`) | Mỗi ô bữa chính: lọc ràng buộc như bảng trên, mỗi công thức giữ khẩu phần có điểm tốt nhất, lấy tối đa 4 công thức. Xác định được: cùng dữ liệu cho cùng tập. |
| 2. Lựa chọn | AI cục bộ (Ollama, `qwen2.5:3b` mặc định) | Chỉ nhận các ô có từ 2 ứng viên. Chọn một phương án mỗi ô theo đa dạng trong tuần, cân đối P/C/F, sở thích, gần ngân sách; kèm lý do ngắn. Đề xuất tối đa 3 ý tưởng món mới. Đầu ra ép JSON schema. |
| 3. Kiểm tra | Backend | Bỏ ô/phương án không tồn tại, trùng ô; bỏ lý do/ý tưởng có chữ số; bỏ ý tưởng trùng tên công thức đã có. Ô thiếu dùng lựa chọn thuật toán (điểm thấp nhất, rồi ít dùng trong tuần). Số liệu luôn do backend tính lại. |
| 4. Dự phòng | Thuật toán | AI tắt (`MENU_AI_PROVIDER=off`), lỗi, hết giờ (`MENU_AI_TIMEOUT_MS`, mặc định 180 giây) hoặc trả kết quả không hợp lệ: dùng lựa chọn thuật toán, cảnh báo `AI_UNAVAILABLE`. |
| 5. Xác nhận | Backend | Không gọi lại AI. Kiểm `sourceToken` (dữ liệu nguồn không đổi) và mỗi món thuộc tập ứng viên tính lại của đúng ô, một món mỗi ô, đủ các ô được gợi ý; sai thì 409 `SUGGESTION_STALE`. |

Gợi ý thay từng món dùng cùng nguyên tắc: thuật toán xếp hạng tối đa 5 ứng viên, AI sắp xếp lại và giải thích, xác nhận vẫn kiểm phương án thuộc tập ứng viên. Dữ liệu gửi AI: tên/nhãn công thức, kcal/P/C/F làm tròn, ngân sách bữa, nhãn sở thích và nhãn cần tránh; không gửi userId, goalVersionId, định danh cá nhân hay nhật ký chi tiết. Ý tưởng món mới chưa có công thức nên chưa có số liệu và chưa kiểm thành phần cần tránh; giao diện ghi rõ và dẫn sang C1. Đây là hỗ trợ lập kế hoạch, không phải tư vấn y khoa.

## 25. Thuật toán C2 – Điều chỉnh theo bữa thực tế

### 25.1. Xác định năng lượng còn lại

Cho ngày d, T là mục tiêu kcal của A; E là tổng kcal bữa xác nhận của B (tính mỗi MealItem đúng một lần); K là tổng kcal các PlanItem còn giữ và chưa được B ghi nhận. Với tập mục cần thay hoặc ô bữa còn thiếu S, ngân sách còn lại R = T − E − K. Khi chỉ thay một mục, ngân sách mục đó là R; khi nhiều bữa chưa lập, phân bổ R theo tỷ lệ các bữa còn lại, chuẩn hóa tổng tỷ lệ về 1.

| Tình huống | Quyết định |
| --- | --- |
| Mục đã có bữa xác nhận | Giữ lịch sử, không đưa vào S hoặc K. C2 không chỉnh trực tiếp mục đã ghi; B sửa bữa thực tế. |
| Bữa có món ngoài kế hoạch | Cộng E đúng một lần; món ngoài kế hoạch không tự đánh dấu PlanItem khác đã ghi. |
| Mục chưa ghi và không thay | Giữ nguyên trong K. Bản nháp B không được tính vào E. |
| R ≤ 0 hoặc không biết T | Không tự tạo phương án bù trừ; hiển thị cảnh báo và giữ các lựa chọn thủ công hợp lệ. |
| Dữ liệu B thiếu liên kết cấp dòng | Không giả định món nào đã ăn; nếu có nhiều mục cùng bữa, yêu cầu đối chiếu hoặc không gợi ý điều chỉnh tự động cho bữa đó. |
| Nguồn thay đổi khi xác nhận | Đọc lại mục tiêu, nhật ký, phiên bản và quyền; nếu nguồn gợi ý đã đổi, trả 409 và yêu cầu xem lại. |

### 25.2. Ví dụ xếp hạng có thể kiểm thử

T = 1.800; E = 700; K = 600; R = 500 kcal. Ba ứng viên giả định cùng đáp ứng ràng buộc; không có phạt sở thích.

| Ứng viên | Kcal | Điểm | Kết quả |
| --- | --- | --- | --- |
| A – 1 phần | 450 | 0,027778 | Đồng hạng với B |
| B – 1 phần | 550 | 0,027778 | Ưu tiên nếu ít dùng hơn |
| C – 1 phần | 650 | 0,083333 | Sau A và B |

### 25.3. Xác nhận và tái kiểm tra

Preview trả candidates, expectedPlanRevision (nếu có), sourceToken và warnings. Token là dấu vết nguồn, không thay cho quyền; backend tạo từ dữ liệu A/B liên quan và tập phiên bản công thức, theo thứ tự chuẩn. Khi xác nhận gợi ý, kiểm tra lại trong cùng thao tác ghi; nếu đã thay đổi trả SUGGESTION_STALE (409). Xác nhận không gọi lại AI: backend tính lại tập ứng viên từ cùng dữ liệu và chỉ chấp nhận phương án thuộc tập đó (gợi ý tuần: đúng một món mỗi ô được gợi ý). Người dùng vẫn có thể lập tay bằng cách kiểm tra dữ liệu mới. Không tự ghi thực đơn hoặc danh sách từ preview.

## 26. Hợp đồng tích hợp tối thiểu A–B–C–D

Đây là hợp đồng V1 cho các reader nội bộ trong Express. ID dùng UUID chữ thường, lượng/dinh dưỡng là chuỗi decimal hoặc `null`, ngày địa phương là `YYYY-MM-DD`. A gắn `req.auth.userId` sau khi xác thực phiên. Mô-đun C dùng định danh đã xác thực để giới hạn quyền.

| Interface / bên sở hữu | Dữ liệu tối thiểu |
| --- | --- |
| A: GoalReader.activeAt(userId, localDate) | goalVersionId, effectiveFrom, energyKcal (hoặc null), preferences[], avoidedFoodIds/tags[], profileRevision; timezone lấy từ hồ sơ hoặc quy ước chung. |
| B: FoodCatalogReader.get(userId, foodId, trx?) và search(userId, query, limit) | Trả `FoodSnapshot` gồm id, name, visibility, active, baseAmount, baseUnit, nutrients {energyKcal, proteinG, carbG, fatG}, servings [{unit, factorToBase}], tags, tagDataComplete và dataRevision. Khi có trx, đọc/khóa nguồn và quyền qua transaction đó đến commit (đã được người dùng xác nhận). `get` trả `null` nếu thiếu hoặc ngoài quyền. `search` chỉ trả mục hoạt động và được phép đọc. `baseUnit` là đơn vị quy chuẩn ổn định cho foodId. Tên tối đa 150 ký tự, đơn vị tối đa 24 ký tự. |
| B: MealReader.readConfirmed(userId, date) | Một dòng cho mỗi món đã xác nhận, có mealId, mealItemId, localDate, mealType, energyKcal thực tế, source (`null` hoặc {planItemId, planRevision}), revision. |
| C: readForDraft(userId, itemId, revision, trx?) | planItemId, planRevision, recipeVersionId, date, mealType, portions, số phần chuẩn của công thức, snapshot nguyên liệu, dinh dưỡng mỗi phần và tổng theo số phần dự kiến. B tạo draftId; B chịu trách nhiệm xác nhận Meals. |
| C: readPlan(userId, week?, revision?) | Trả `PlanReadResult`: `{plan: {id, weekStart, revision} hoặc null, weekStart, revision, items, days, historical}`. `plan.revision` là revision hiện hành; `revision` top level là bản snapshot được yêu cầu (mặc định hiện hành, null nếu chưa có plan). Không có planId/planRevision ở top level. D đọc items/days theo snapshot để đối chiếu, không ghi thay C. |
| C: planStatus(userId, weekStart) | TÙY CHỌN: tồn tại kế hoạch xác nhận và số mục. Chỉ dùng cho lịch nhắc nếu A còn chức năng này; nghĩa hoàn thành do nhóm chốt. |

### 26.1. Ví dụ preview gợi ý tuần

POST /weekly-plan-previews
{ "weekStart":"2026-11-23" }
200 { "weekStart":"2026-11-23", "sourceToken":"hash-demo",
  "items":[{"date":"2026-11-23","mealType":"BREAKFAST",
    "recipeVersionId":"RV-A","portions":"1.500000","nutrients":{"energyKcal":"450.000000"},
    "selectedBy":"AI","reason":"Đổi vị so với hôm trước."}],
  "ideas":[{"name":"Gỏi cuốn tôm","mealType":"LUNCH","reason":"Nhẹ và nhiều rau."}],
  "ai":{"status":"USED","model":"qwen2.5:3b"}, "warnings":[], "partial":false }

Ví dụ rút gọn một dòng; phản hồi thật gồm các ngày, các ô thiếu và tổng ngày. Khi lưu gợi ý, POST /weekly-plans nhận requestId, weekStart, items và sourceToken. PATCH /plan-items/{id} và POST /weekly-plans/{id}/items nhận sourceToken khi xác nhận phương án. Lập tay không cần token nhưng vẫn kiểm tra ràng buộc và tính lại từ backend.

### 26.2. Nguyên tắc thay mock

Dùng cùng interface, cùng dạng lỗi và fixture. Mock chỉ được bật trong dev/test. Không đưa dữ liệu giả vào production; nếu A/B chưa sẵn sàng thì ghi rõ “chưa tích hợp”, không tự thay đổi bảng của thành viên khác.

## 27. Quy ước CSDL, giao dịch và xử lý lỗi

### 27.1. Quy tắc triển khai MySQL

Thiết kế giữ các bảng và liên kết ở mục 14–16; dùng migration SQL có phiên bản. Kiểu ID UUID là mặc định đề xuất cho C, nhưng FK phải khớp đúng kiểu của A/B. Định lượng DECIMAL(18,6), làm tròn về scale lưu trữ theo quy tắc thống nhất; phép tính dùng decimal thay vì float nhị phân. Chỉ làm tròn hiển thị sau khi tính tổng.

V1 dùng Knex Migration (tắt transaction cho DDL vì implicit commit), Knex Seed và MySQL2 theo [nhật ký quyết định](DECISIONS.md). Kết quả kiểm chứng kết nối, rollback và ánh xạ `DECIMAL` nằm trong `PROGRESS.md`.

| Giao dịch | Quy trình và bất biến |
| --- | --- |
| Tạo/sửa công thức | Kiểm tra quyền và revision `Recipes`. Lưu nháp giữ bản công bố hiện tại. Khi công bố, đọc lại `Foods`, tính snapshot, ghi phiên bản và các nguyên liệu rồi cập nhật bản đang công bố trong cùng giao dịch. Bản công bố cũ bất biến. |
| Tạo tuần | Kiểm tra khóa lặp, UQ(userId,weekStart), quyền recipe và ngày; ghi WeeklyPlans, PlanItems, kết quả lặp. Một lỗi rollback toàn bộ. |
| Đổi/thêm/bỏ món | Khóa plan, kiểm expectedPlanRevision; kiểm tra liên kết B trước thay đổi; ghi PlanItemHistory nếu sửa/bỏ, cập nhật mục và tăng revision. M4 nhận biết STALE khi sourceRevision của danh sách lệch revision hiện hành. |
| Refresh mua sắm | Đọc snapshot plan và đóng góp; khi ghi khóa plan rồi list, so cả planRevision và listRevision đã đọc. Nếu lệch, tính lại hoặc trả 409. Hòa giải trên dữ liệu mới nhất, tránh ghi đè override. |
| Chỉnh lượng/đã mua | Khóa plan rồi list; kiểm sourceRevision == planRevision, expectedListRevision; kiểm dòng không ARCHIVED, lượng hợp lệ; ghi và tăng list revision. |
| Lặp yêu cầu | Khóa (userId, operation, requestId); băm payload chuẩn. Lưu mã và phản hồi gốc trong cùng giao dịch. Cùng khóa/nội dung trả lại phản hồi; khác nội dung trả 409. |

### 27.2. Các điểm cần thực hiện thống nhất

Dùng cùng thứ tự khóa cho mọi luồng ghi của C. Khi B xác nhận draft từ kế hoạch, B và C cần cùng cơ chế khóa/kiểm revision để tránh đổi món song song với xác nhận. Nếu nguồn cũ được B cho phép ghi, B lưu snapshot rõ ràng để đối chiếu; không gán nhầm phiên bản mới. V1 yêu cầu B xác nhận đúng revision. Đây là hợp đồng tích hợp ở M5.

Fingerprint mua sắm là hash của tập đóng góp được sắp xếp theo planItemId, recipeVersionId, recipeIngredientId, đơn vị và lượng chuẩn. Không đưa revision toàn tuần vào fingerprint để dòng không bị đánh dấu lại khi món không liên quan thay đổi. Dòng ARCHIVED xuất hiện lại được xử lý NEEDS_REVIEW, không tự đánh dấu đã mua.

## 28. Bộ dữ liệu phát triển và ví dụ nghiệm thu

Hai bộ fixture độc lập được tạo mới phục vụ kiểm thử, không lấy từ đồ án cá nhân và không đại diện thành phần dinh dưỡng thật. Giá trị giả định có chủ ý để dễ đối chiếu. A/B có thể cung cấp mock tương đương trong giai đoạn phát triển.

### 28.1. Fixture F-GEN – Gợi ý tuần

| Food ID | Tên mẫu / đơn vị gốc | Kcal / P / C / F trên lượng gốc |
| --- | --- | --- |
| F-A | Nguyên liệu A / 100 g | 100 / 5 / 15 / 2 |
| F-B | Nguyên liệu B / 100 g | 140 / 8 / 20 / 3 |
| F-C | Nguyên liệu C / 100 g | 160 / 10 / 18 / 5 |

| Công thức | Nguyên liệu / số phần | Kcal/phần; loại bữa |
| --- | --- | --- |
| RV-A | F-A 300 g / 1 phần | 300; BREAKFAST |
| RV-B | F-B 300 g / 1 phần | 420; LUNCH |
| RV-C | F-C 300 g / 1 phần | 480; DINNER |

U1 có mục tiêu 1.800 kcal/ngày, không ràng buộc tránh và không sở thích. Với 25/35/40%, ngân sách là 450/630/720 kcal. Chọn 1,5 phần của mỗi công thức; tổng một ngày 1.800 kcal, cả tuần 12.600 kcal, 21 mục. C3 gom mỗi nguyên liệu 3.150 g (300 × 1,5 × 7). P/C/F mỗi ngày lần lượt 103,5/238,5/45 g; đây là tổng theo fixture, không đánh giá chất lượng chế độ ăn. Khi U1 thêm F-B vào danh sách tránh, ô trưa không có ứng viên trong fixture; preview báo thiếu, không tự nới điều kiện.

### 28.2. Fixture F-INT – Luồng xuyên mô-đun

| Mục | Dữ liệu và kết quả |
| --- | --- |
| P1 – bữa trưa | 1 phần = 400 kcal; 2 quả trứng; B ghi 0,75 phần = 300 kcal, giữ nguồn P1. |
| P2 – bữa tối | Ban đầu 1 quả; đổi sang công thức cần 2 quả. C3 từ 3 → 4 quả, B vẫn ghi 300 kcal. |
| U2 | Tài khoản độc lập; không được truy cập công thức riêng, kế hoạch, danh sách hoặc bữa của U1. |

F-INT tiếp tục ví dụ bảng 2.41 báo cáo nhóm. Nếu trước đó đánh dấu 3 quả đã mua, sau đổi P2 danh sách chuyển NEEDS_REVIEW. Sửa M1 còn 0,5 phần cho 200 kcal không tự đổi số trứng mua theo kế hoạch.

## 29. Kiểm thử bổ sung và kế hoạch phối hợp

Các ca bổ sung làm rõ thuật toán và kiểm thử adapter. Tất cả là kết quả kỳ vọng, chưa chạy trên hệ thống. Kết hợp với ma trận mục 20–21 để nghiệm thu.

| Mã | Thao tác | Kết quả kỳ vọng |
| --- | --- | --- |
| C2-08 | F-GEN: mục tiêu 1.800, sinh 7 ngày | 21 mục; 1,5 phần/mục, 1.800 kcal/ngày; C3 3.150 g mỗi nguyên liệu. |
| C2-09 | F-GEN: chặn F-B | 7 ô trưa thiếu, warning; không đề xuất F-B. |
| C2-10 | Thiếu mục tiêu hoặc T ≤ 0 | Không sinh tự động ngày đó; cho lập tay. |
| C2-11 | T = 1.800, E = 700, K = 600 | R = 500; điểm 450 và 550 bằng nhau, tie-break xác định. |
| C2-12 | B ghi thêm món ngoài kế hoạch | E tăng đúng một lần, không cộng lại món đã liên kết. |
| C2-13 | A/B đổi dữ liệu sau preview | Xác nhận sourceToken cũ bị 409, chưa ghi kế hoạch. |
| C2-14 | AI chọn phương án ngoài tập, trùng ô, lý do có chữ số | Bỏ phần không hợp lệ; ô đó dùng lựa chọn thuật toán; lý do có số bị bỏ. |
| C2-15 | AI lỗi/hết giờ/trả JSON sai | Gợi ý vẫn trả 200 theo thuật toán, warning `AI_UNAVAILABLE`, không có ý tưởng. |
| C2-16 | Lưu tuần AI gợi ý với sourceToken | 201 nếu mọi món thuộc tập ứng viên; đổi khẩu phần/món ngoài tập hoặc thiếu ô thì 409. |
| C2-17 | Dữ liệu gửi AI | Prompt không chứa userId hoặc goalVersionId; ý tưởng món mới không vào thực đơn. |
| C3-07 | Refresh đọc list v3, user chỉnh lên v4 | Không ghi đè override v4; đọc lại hoặc 409. |
| C3-08 | Bỏ rồi thêm lại nguyên liệu từng mua | Dòng xuất hiện lại NEEDS_REVIEW. |
| C3-09 | Đổi món không chứa nguyên liệu X | Fingerprint X không đổi; giữ trạng thái mua X. |
| C-INT-05 | B xác nhận khi C đổi cùng mục | C/B kiểm tra revision và nguồn; không gắn nhầm bản mới. |

### 29.1. Những nội dung cần chốt trong buổi họp

| Ưu tiên / bên | Thông tin cần chốt |
| --- | --- |
| P0 • A | ID Users, cách xác thực, timezone, mục tiêu kcal/ngày và dữ liệu ràng buộc/sở thích. A có còn lịch nhắc không? |
| P0 • B | Schema Foods/FoodServings, đơn vị, nguồn dinh dưỡng, nhãn thành phần cần tránh; liên kết MealItem–PlanItem và revision. |
| P0 • Nhóm | Repo, JavaScript hay TypeScript, tên schema, migration runner, test runner, API base path và lỗi chung. |
| P1 • C/D | Số công thức mẫu, màn hình app đọc kế hoạch/mua sắm, cách đối chiếu dữ liệu lịch sử trên báo cáo. |

C có thể phát triển ngay với fixture và adapter; trước khi tích hợp phải chốt các mục P0. Từ 2026-12-01 (thay hướng V2 trước đây): AI cục bộ chọn và giải thích lựa chọn, đề xuất ý tưởng món mới; backend vẫn lọc ràng buộc và tính số liệu (mục 24.3); mọi thay đổi tiếp tục yêu cầu xác nhận của người dùng.
