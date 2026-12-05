# Chức năng 4 — Use case

## 1. Biểu đồ use case

```mermaid
flowchart LR
    U(["👤 Người tập"])
    AD(["👤 Admin"])
    F1(["⚙ Chức năng 1 · Kế hoạch"])
    F2(["⚙ Chức năng 2 · Buổi tập"])
    B(["⚙ Hệ thống B · Dinh dưỡng"])
    HOME(["⚙ Màn chung Hôm nay / Tiến độ"])

    subgraph CN4["Chức năng 4 — Thống kê và đánh giá tiến bộ"]
        UC1(["UC4.1 Xem thống kê buổi tập và chuỗi tuần"])
        UC2(["UC4.2 Xem thống kê theo bài và chất lượng tư thế"])
        UC3(["UC4.3 Xem và so sánh buổi kiểm tra"])
        UC4(["UC4.4 Điều chỉnh khối lượng tự động"])
        UNDO(["Hoàn tác điều chỉnh"])
        UC5(["UC4.5 Gợi ý mốc"])
        RETAKE(["Làm lại buổi kiểm tra"])
        UC6(["UC4.6 Xem thống kê Admin"])
        UC7(["UC4.7 Cung cấp số liệu cho thành viên khác"])
        FILTER(["Chọn kỳ tuần / tháng / năm"])
    end

    U --- UC1
    U --- UC2
    U --- UC3
    U --- UNDO
    U --- UC5
    AD --- UC6
    F2 --- UC4
    F1 --- UC5
    B --- UC7
    HOME --- UC7

    UC1 -.->|«include»| FILTER
    UC2 -.->|«include»| FILTER
    UC6 -.->|«include»| FILTER
    UNDO -.->|«extend»| UC4
    RETAKE -.->|«extend»| UC5
    UC5 -.->|«include»| UC3
```

Đọc biểu đồ:
- **UC4.4** do **Chức năng 2** kích hoạt (buổi kế hoạch kết thúc). Người tập chỉ tham gia khi **hoàn tác**.
- **UC4.5** do kế hoạch hoàn thành kích hoạt, gồm việc đọc kết quả kiểm tra (UC4.3). Đồng ý lên mốc thì chuyển sang **Chức năng 1** lập lại kế hoạch.
- **UC4.7** phục vụ tác nhân hệ thống: B và màn chung.

## 2. Kịch bản

### UC4.1 — Xem thống kê buổi tập và chuỗi tuần

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Đã đăng nhập A |
| Hậu điều kiện | Không đổi dữ liệu |
| Luồng chính | 1. Mở **Tiến độ**. 2. Mặc định kỳ tuần hiện tại. 3. Hệ thống trả số buổi (Hoàn thành/Một phần, kế hoạch/thêm), thời lượng, tiến độ tuần, tiến độ chương trình, chuỗi tuần, kcal ước tính. 4. Người tập đổi kỳ tháng/năm hoặc lùi kỳ trước |
| Luồng phụ | 3a. Không có cân nặng → ẩn kcal, hiện "Nhập cân nặng để xem kcal ước tính" |
| Ngoại lệ | E1. Chưa có buổi nào → "Chưa có dữ liệu", gợi ý bắt đầu buổi hôm nay (TB-8) |

### UC4.2 — Xem thống kê theo bài và chất lượng tư thế

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Đã đăng nhập |
| Hậu điều kiện | Không đổi dữ liệu |
| Luồng chính | 1. Chọn một bài trong Tiến độ. 2. Hệ thống trả tổng số lần/giây theo biến thể, hiệp tốt nhất, chất lượng theo tuần "x/y đạt chuẩn", ba lỗi hay gặp. 3. Biểu đồ đánh dấu chỗ đổi phiên bản hồ sơ phân tích |
| Ngoại lệ | E1. Bài chưa có hiệp AI → phần chất lượng hiện "Chưa có dữ liệu AI. Tập bằng chế độ AI để xem chất lượng" |

### UC4.3 — Xem và so sánh buổi kiểm tra

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Đã có ít nhất một buổi kiểm tra kết thúc |
| Hậu điều kiện | Không đổi dữ liệu |
| Luồng chính | 1. Mở **Kết quả kiểm tra**. 2. Hệ thống liệt kê các lần kiểm tra theo kế hoạch. 3. Mỗi lần: bảng chỉ tiêu – kết quả – Đạt/Chưa đạt. 4. Chọn hai lần để so sánh theo bài |
| Luồng phụ | 4a. Khác biến thể hoặc loại đo → để riêng, ghi "biến thể khác" |
| Ngoại lệ | E1. Bài không đo bởi AI → ghi "Không đo bởi AI", không tính Đạt |

### UC4.4 — Điều chỉnh khối lượng tự động và hoàn tác

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Chức năng 2 (kích hoạt). Người tập (hoàn tác) |
| Tiền điều kiện | Một buổi kế hoạch vừa kết thúc. Kế hoạch còn ACTIVE |
| Hậu điều kiện | Có hoặc không có một điều chỉnh `APPLIED`. Các buổi còn lại đã cập nhật |
| Luồng chính | 1. Nhận sự kiện buổi kết thúc. 2. Lấy hai buổi kế hoạch gần nhất và lịch sử điều chỉnh. 3. Xét luật theo thứ tự: đau → khó → dễ (mục 5). 4. Có luật khớp và qua thời gian chờ: tính thay đổi cho từng bài chính ở các buổi PENDING không phải kiểm tra. 5. Ghi điều chỉnh với giá trị trước/sau, cập nhật kế hoạch trong một giao dịch. 6. Trả thông báo cho màn tổng kết |
| Luồng phụ | 7. Người tập bấm **Hoàn tác** → hệ thống trả lại giá trị trước cho các mục còn PENDING và chưa bị sửa sau đó. Điều chỉnh thành `UNDONE` |
| Ngoại lệ | E1. Không còn buổi PENDING nào ngoài kiểm tra → không điều chỉnh. E2. Kế hoạch đã thay/hoàn thành khi hoàn tác → báo không còn áp dụng |

### UC4.5 — Gợi ý mốc

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống (kích hoạt khi kế hoạch hoàn thành). Người tập. Phụ: Chức năng 1 |
| Tiền điều kiện | Kế hoạch vừa `COMPLETED`, hoặc vừa xong một lần làm lại kiểm tra |
| Hậu điều kiện | Có một gợi ý `PENDING`. Sau khi người tập chọn: `ACCEPTED` (đã mở lập lại kế hoạch) hoặc `DISMISSED` |
| Luồng chính | 1. Đọc kết quả kiểm tra (UC4.3) theo TB-13. 2. Xác định loại gợi ý: lên mốc, lặp lại, hoặc làm lại kiểm tra. 3. Lưu gợi ý, hiện ở màn tổng kết và màn Tiến độ. 4. Người tập bấm **Đồng ý lên Medium**. 5. Mở luồng UC1.6 của Chức năng 1 với mốc mới. 6. Người tập xác nhận kế hoạch mới → gợi ý `ACCEPTED` |
| Luồng phụ | 2a. Có bài không đo bởi AI → mời **Làm lại buổi kiểm tra** (Chức năng 2 nguồn `TEST_RETAKE`), sau đó xét lại. 4a. Người tập bấm **Để sau** → giữ `PENDING` tới 14 ngày. 4b. **Không, cảm ơn** → `DISMISSED` |
| Ngoại lệ | E1. Đã làm lại kiểm tra 2 lần → không mời thêm. E2. Quá 14 ngày → `EXPIRED` |

### UC4.6 — Xem thống kê Admin

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Admin |
| Tiền điều kiện | Đăng nhập A, có vai trò Admin |
| Hậu điều kiện | Không đổi dữ liệu |
| Luồng chính | 1. Mở **Thống kê Vận động** trong khu quản trị. 2. Chọn kỳ. 3. Xem bảng bài tập theo lượt tập và tỷ lệ dùng AI. 4. Xem bảng chương trình theo số kế hoạch ACTIVE, tỷ lệ hoàn thành, tỷ lệ đạt kiểm tra. 5. Bấm một bài để xem tách theo biến thể |
| Ngoại lệ | E1. Nhóm dưới 3 người → hiện "< 3". E2. Không có quyền Admin → 403 |

### UC4.7 — Cung cấp số liệu cho thành viên khác

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống B, Màn chung |
| Tiền điều kiện | Yêu cầu mang phiên A của người dùng |
| Hậu điều kiện | Không đổi dữ liệu |
| Luồng chính | **B:** gọi lấy kcal theo ngày trong khoảng ngày, nhận danh sách ngày – kcal – cờ ước tính. **Màn chung:** gọi lấy thẻ Hôm nay và Tiến độ |
| Ngoại lệ | E1. Không có cân nặng → B nhận danh sách rỗng kèm lý do. E2. Khoảng ngày quá 92 ngày → từ chối |
