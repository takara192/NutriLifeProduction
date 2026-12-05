# Chức năng 2 — Use case

## 1. Biểu đồ use case

```mermaid
flowchart LR
    U(["👤 Người tập"])
    F1(["⚙ Chức năng 1 · Kế hoạch"])
    F3(["⚙ Chức năng 3 · AI"])
    F4(["⚙ Chức năng 4 · Tiến bộ"])

    subgraph CN2["Chức năng 2 — Buổi tập có hướng dẫn"]
        UC1(["UC2.1 Bắt đầu buổi tập"])
        UC2(["UC2.2 Tập một bài chế độ Thông thường"])
        UC3(["UC2.3 Điều khiển buổi"])
        UC4(["UC2.4 Khôi phục / tiếp tục trên thiết bị khác"])
        UC5(["UC2.5 Tập offline và đồng bộ"])
        UC6(["UC2.6 Tổng kết và ghi cảm nhận"])
        UC7(["UC2.7 Xem, sửa, xóa nhật ký"])
        MODE(["Chọn chế độ cho từng bài"])
        SAVE(["Lưu kết quả hiệp"])
        AIX(["Tập một bài chế độ AI"])
    end

    U --- UC1
    U --- UC3
    U --- UC4
    U --- UC5
    U --- UC6
    U --- UC7

    UC1 -.->|«include»| MODE
    UC1 -.->|«include»| UC2
    UC2 -.->|«include»| SAVE
    AIX -.->|«extend»| UC2
    UC5 -.->|«extend»| UC1
    UC4 -.->|«extend»| UC1
    UC6 -.->|«include»| SAVE

    UC1 --- F1
    UC6 --- F1
    AIX --- F3
    UC6 --- F4
```

Đọc biểu đồ:
- **UC2.1** luôn gồm chọn chế độ và chạy từng bài. Bài chạy Thông thường là UC2.2. Bài chạy AI là use case của Chức năng 3, **mở rộng** UC2.2 bằng cách thay phần "Thực hiện" và "Ghi kết quả".
- **UC2.4** và **UC2.5** là nhánh mở rộng của việc bắt đầu/tiếp tục một buổi.
- Chức năng 1 cấp nội dung buổi kế hoạch và nhận kết quả. Chức năng 4 nhận sự kiện buổi kết thúc.

## 2. Kịch bản

### UC2.1 — Bắt đầu buổi tập

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập. Phụ: Chức năng 1 |
| Tiền điều kiện | Đã đăng nhập A. Không có buổi `IN_PROGRESS` (nếu có → UC2.4) |
| Hậu điều kiện | Có buổi `IN_PROGRESS`, nội dung đã chụp, thiết bị này điều khiển, thế hệ điều khiển = 1 |
| Luồng chính | 1. Người tập bấm **Bắt đầu** ở "Buổi hôm nay". 2. Hệ thống hỏi Chức năng 1 buổi kế tiếp và kiểm tra KH-4. 3. Hệ thống lấy nội dung theo độ dài buổi, chụp vào buổi tập. 4. Màn Chuẩn bị hiện danh sách bài và **chế độ từng bài** (mục 4 nghiệp vụ). 5. Người tập có thể tắt AI cho buổi hoặc cho từng bài. 6. Người tập bấm **Vào tập**. Hệ thống tạo buổi và trả mã buổi. 7. Bắt đầu bài đầu tiên (UC2.2 hoặc AI) |
| Luồng phụ | 1a. Bắt đầu từ set tự tạo: bước 2 bỏ kiểm tra KH-4. 1b. Tập tự do: chọn bài, số hiệp. 1c. Tập sớm: hôm nay không phải ngày tập, người tập bấm "Tập sớm buổi kế tiếp" |
| Ngoại lệ | E1. Đã có buổi kế hoạch kết thúc hôm nay → báo "Hôm nay đã tập buổi kế hoạch", gợi ý set tự tạo. E2. Kế hoạch đã COMPLETED → chuyển sang Chức năng 4 (gợi ý mốc). E3. Đang có buổi dở → mở UC2.4 |

### UC2.2 — Tập một bài chế độ Thông thường

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Buổi `IN_PROGRESS`, thiết bị đang điều khiển, bài hiện tại chạy Thông thường |
| Hậu điều kiện | Mỗi hiệp đã xong có một kết quả "Theo kế hoạch" được lưu |
| Luồng chính | 1. Giới thiệu bài, video lặp, số hiệp và mục tiêu. 2. 3-2-1. 3. Video theo nhịp mẫu, app đếm từng lần (REPS) hoặc đếm ngược (SECONDS). 4. Hết → tự sang Nghỉ và **lưu kết quả hiệp** = mục tiêu. 5. Nghỉ đếm ngược, hiện bài kế tiếp. 6. Lặp tới hết hiệp, rồi sang bài kế |
| Luồng phụ | 4a. Người tập bấm **Chỉnh số** trong lúc nghỉ và giảm số lần. Hệ thống cập nhật hiệp vừa lưu. 5a. Bỏ nghỉ. 5b. +15 giây. 3a. Bài `perSide`: làm bên trái, nghỉ đổi bên 5 giây, làm bên phải |
| Ngoại lệ | E1. Video không phát được → hiện ảnh tĩnh và mô tả, vẫn đếm. E2. Lưu hiệp lỗi mạng → giữ trong hàng đợi, thử lại, không chặn người tập |

### UC2.3 — Điều khiển buổi

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Buổi `IN_PROGRESS`, thiết bị đang điều khiển |
| Hậu điều kiện | Trạng thái buổi phản ánh thao tác. Thời gian tạm dừng không tính |
| Luồng chính | **Tạm dừng**: dừng đồng hồ, hiệp đang làm bị bỏ. **Tiếp tục**: quay lại 3-2-1 của hiệp đó. **Bỏ bài**: đánh dấu bài SKIPPED, sang bài kế. **Kết thúc sớm**: hệ thống tính Hoàn thành / Một phần theo BT-1, mở UC2.6. **Hủy**: xác nhận, buổi thành `CANCELLED`, không đẩy con trỏ |
| Ngoại lệ | E1. Kết thúc sớm khi chưa có hiệp bài chính → chỉ cho Hủy. E2. Thiết bị đã mất quyền điều khiển → thao tác bị từ chối, chuyển chế độ xem |

### UC2.4 — Khôi phục và tiếp tục trên thiết bị khác

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Có buổi `IN_PROGRESS` |
| Hậu điều kiện | Buổi được tiếp tục trên thiết bị này, hoặc đã kết thúc/hủy |
| Luồng chính | 1. Mở app, hệ thống báo buổi đang dở và vị trí bài/hiệp. 2. Cùng ngày: người tập chọn **Tiếp tục**. 3. Nếu thiết bị khác đang điều khiển, hệ thống hiện chế độ xem với nút **Tiếp tục tại đây**. 4. Người tập bấm. Hệ thống tăng thế hệ điều khiển, giao quyền. 5. Tiếp tục từ hiệp chưa lưu gần nhất |
| Luồng phụ | 2a. Đã sang ngày khác: chỉ **Lưu phần đã tập** (→ UC2.6) hoặc **Hủy**. 2b. Người tập chọn Kết thúc ngay |
| Ngoại lệ | E1. Thiết bị này offline → không chuyển được quyền. E2. Hai thiết bị cùng bấm → thiết bị đến sau thắng, thiết bị kia chuyển chế độ xem |

### UC2.5 — Tập offline và đồng bộ (Android)

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Lần mở trước có mạng, app đã lưu sẵn buổi và video |
| Hậu điều kiện | Sau khi có mạng, buổi và các hiệp có trên hệ thống, đúng một lần |
| Luồng chính | 1. Không có mạng, người tập bấm Bắt đầu. 2. App tạo buổi với mã do máy sinh, chạy như UC2.1–UC2.3. 3. Mọi thao tác vào hàng đợi. 4. Có mạng: app gửi hàng đợi theo thứ tự. 5. Hệ thống áp dụng, trả kết quả. 6. App xóa phần đã được nhận |
| Ngoại lệ | E1. Xung đột buổi kế hoạch cùng ngày → buổi thành buổi thêm, báo người tập (BT-14). E2. Thiếu video → chỉ hiện ảnh và mô tả. E3. Phiên A hết hạn → giữ hàng đợi, yêu cầu đăng nhập lại rồi gửi |

### UC2.6 — Tổng kết và ghi cảm nhận

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập. Phụ: Chức năng 1, Chức năng 4 |
| Tiền điều kiện | Buổi vừa kết thúc bài cuối, hoặc người tập chọn Kết thúc sớm / Lưu phần đã tập |
| Hậu điều kiện | Buổi `COMPLETED` hoặc `PARTIAL`. Con trỏ kế hoạch đã đẩy (nếu buổi kế hoạch). Chức năng 4 đã nhận sự kiện |
| Luồng chính | 1. Hệ thống tính trạng thái theo BT-1, thời lượng, kcal. 2. Hiện tổng kết và so sánh lần trước. 3. Người tập chọn cảm nhận, tùy chọn báo đau và ghi chú. 4. Bấm **Lưu**. 5. Hệ thống chốt buổi trong một giao dịch, gọi Chức năng 1 đẩy con trỏ. 6. Phát sự kiện "Buổi đã kết thúc" cho Chức năng 4. 7. Nếu Chức năng 4 có điều chỉnh, hiện thông báo |
| Ngoại lệ | E1. Gửi lại khi mạng chập chờn → trả về kết quả đã chốt (BT-5). E2. Buổi kế hoạch thiếu cảm nhận → không cho lưu (BT-15) |

### UC2.7 — Xem, sửa, xóa nhật ký

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | Đã đăng nhập |
| Hậu điều kiện | Nhật ký phản ánh thay đổi. Số máy đếm không đổi |
| Luồng chính | 1. Mở **Nhật ký**, chọn buổi. 2. Xem từng bài, hiệp, nhãn nguồn, chất lượng AI. 3. Bấm **Sửa** (trong 7 ngày): đổi số xác nhận, cảm nhận, báo đau, ghi chú. 4. Lưu, kiểm tra phiên bản bản ghi |
| Luồng phụ | 3a. **Xóa**: xác nhận, xóa mềm. Buổi kế hoạch hiện "kết quả đã xóa", con trỏ giữ nguyên |
| Ngoại lệ | E1. Quá 7 ngày → chỉ xem. E2. Phiên bản cũ (sửa cùng lúc trên hai thiết bị) → báo tải lại |
