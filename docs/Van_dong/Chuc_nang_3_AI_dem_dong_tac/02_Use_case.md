# Chức năng 3 — Use case

## 1. Biểu đồ use case

```mermaid
flowchart LR
    U(["👤 Người tập"])
    DEV(["👤 Nhóm phát triển"])
    F2(["⚙ Chức năng 2 · Khung buổi tập"])
    MP(["⚙ MediaPipe · Mô hình tư thế"])

    subgraph CN3["Chức năng 3 — AI nhận dạng và đếm động tác"]
        UC1(["UC3.1 Chuẩn bị camera và kiểm tra thiết bị"])
        UC2(["UC3.2 Chờ tư thế sẵn sàng và đếm ngược"])
        UC3(["UC3.3 Đếm lần lặp và đánh giá tư thế"])
        UC4(["UC3.4 Đo thời gian giữ đúng tư thế"])
        UC5(["UC3.5 Nhắc tư thế bằng chữ và giọng"])
        UC6(["UC3.6 Kết thúc và xác nhận kết quả hiệp"])
        UC7(["UC3.7 Kiểm thử chéo bộ phân tích"])
        RUN(["Tập một bài chế độ AI"])
        LOST(["Xử lý mất quan sát"])
        FALL(["Chuyển sang Thông thường"])
    end

    F2 --- RUN
    U --- RUN
    U --- UC6
    DEV --- UC7

    RUN -.->|«include»| UC1
    RUN -.->|«include»| UC2
    RUN -.->|«include»| UC6
    UC3 -.->|«extend»| RUN
    UC4 -.->|«extend»| RUN
    UC5 -.->|«extend»| UC3
    UC5 -.->|«extend»| UC4
    LOST -.->|«extend»| UC3
    LOST -.->|«extend»| UC4
    FALL -.->|«extend»| UC1
    FALL -.->|«extend»| LOST

    UC1 --- MP
    UC3 --- MP
    UC4 --- MP
```

Đọc biểu đồ:
- **Tập một bài chế độ AI** là điểm vào do Chức năng 2 gọi (mở rộng UC2.2). Nó luôn gồm chuẩn bị camera, chờ tư thế và xác nhận kết quả.
- Phần đo là **UC3.3** với bài số lần hoặc **UC3.4** với bài thời gian. Nhắc tư thế và mất quan sát mở rộng phần đo.
- **Chuyển sang Thông thường** xảy ra khi không dùng được camera hoặc mất quan sát quá lâu.
- **MediaPipe** là tác nhân hệ thống ngoài: cung cấp điểm khớp, không biết gì về bài tập.

## 2. Kịch bản

### UC3.1 — Chuẩn bị camera và kiểm tra thiết bị

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập. Phụ: MediaPipe |
| Tiền điều kiện | Chức năng 2 đã chọn chế độ AI cho bài |
| Hậu điều kiện | Camera mở, mô hình đã tải, khung đạt cổng chất lượng. Hoặc bài đã chuyển Thông thường |
| Luồng chính | 1. Hệ thống xin quyền camera (lần đầu). 2. Tải mô hình tư thế (đã lưu sẵn trên Android, tải và lưu bộ nhớ đệm trên web). 3. Lần đầu trên máy: chạy thử 2 giây đo tốc độ. 4. Hiện hướng dẫn đặt máy theo góc của biến thể. 5. Cổng chất lượng khung báo "Đã thấy đủ người" |
| Luồng phụ | 3a. 10–14 khung/giây: dùng Lite và cảnh báo. 5a. Chưa đạt: hiện lý do (lùi xa, quay ngang, thiếu sáng) và chờ |
| Ngoại lệ | E1. Từ chối quyền, không có camera, < 10 khung/giây → chuyển Thông thường kèm lý do. E2. Web không chạy trên HTTPS → không mở được webcam, chuyển Thông thường |

### UC3.2 — Chờ tư thế sẵn sàng và đếm ngược

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Tiền điều kiện | UC3.1 thành công |
| Hậu điều kiện | Bộ phân tích ở trạng thái đếm |
| Luồng chính | 1. Hệ thống hiện "Vào tư thế bắt đầu" và hình mẫu. 2. Bộ phân tích nhận ra tư thế bắt đầu, giữ 1 giây. 3. Đếm ngược 3-2-1 bằng giọng. 4. Bắt đầu đếm |
| Luồng phụ | 2a. Người tập rời tư thế trong lúc đếm ngược → hủy đếm ngược, chờ lại |
| Ngoại lệ | E1. Chờ quá 30 giây → hỏi chuyển Thông thường |

### UC3.3 — Đếm lần lặp và đánh giá tư thế

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống. Phụ: MediaPipe |
| Tiền điều kiện | Đang đếm, bài loại số lần |
| Hậu điều kiện | Mỗi lần hoàn chỉnh có một đánh giá: đạt chuẩn, cần chỉnh (kèm lỗi), hoặc không đánh giá được |
| Luồng chính | 1. Mỗi khung: nhận điểm khớp, qua cổng chất lượng. 2. Bộ phân tích tính chỉ số chính và cập nhật máy trạng thái TRÊN/DƯỚI. 3. Trong vòng, ghi nhận lỗi theo tiêu chí. 4. Về TRÊN sau khi đã xuống DƯỚI, đủ thời gian tối thiểu → +1 lần, phát sự kiện. 5. Giao diện tăng số, đổi màu theo đánh giá. 6. Đạt mục tiêu → "Đạt!", tiếp tục đếm |
| Luồng phụ | 4a. Vòng ngắn hơn thời gian tối thiểu → bỏ. 4b. Xuống chưa tới ngưỡng rồi lên → không đếm, ghi nhận lỗi `SHALLOW` cho lần kế nếu lặp lại |
| Ngoại lệ | E1. Mất quan sát → dừng đếm, vòng dở bị bỏ, chờ về tư thế bắt đầu |

### UC3.4 — Đo thời gian giữ đúng tư thế

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống |
| Tiền điều kiện | Đang đếm, bài loại thời gian |
| Hậu điều kiện | Có số giây giữ đúng, cần chỉnh, không quan sát được |
| Luồng chính | 1. Mỗi khung xếp vào một trong ba loại. 2. Mỗi giây chốt loại theo đa số khung trong giây đó. 3. Đồng hồ chạy theo giây giữ đúng, thanh màu ba loại. 4. Đủ giây giữ đúng → "Đạt!" |
| Ngoại lệ | E1. Không quan sát được liên tục 20 giây → hỏi kết thúc hoặc chuyển Thông thường |

### UC3.5 — Nhắc tư thế bằng chữ và giọng

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống |
| Tiền điều kiện | Có sự kiện lần lặp hoặc giây giữ có lỗi |
| Hậu điều kiện | Người tập nghe/thấy tối đa một câu nhắc phù hợp |
| Luồng chính | 1. Bộ nhắc nhận sự kiện. 2. Lỗi xuất hiện 2 trong 3 lần gần nhất, chưa bị im, đã qua 5 giây từ câu trước → đọc câu nhắc của lỗi. 3. Im lỗi đó 3 lần kế |
| Luồng phụ | 2a. 5 lần đạt chuẩn liên tiếp → khen, một lần mỗi hiệp |
| Ngoại lệ | E1. Giọng đọc không có trên máy → chỉ hiện chữ |

### UC3.6 — Kết thúc và xác nhận kết quả hiệp

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập. Phụ: Chức năng 2 |
| Tiền điều kiện | Điều kiện kết thúc hiệp xảy ra (mục 5.4 nghiệp vụ) |
| Hậu điều kiện | Chức năng 2 nhận kết quả hiệp nhãn "Đo bởi AI" kèm phân tích |
| Luồng chính | 1. Hệ thống dừng đếm, hiện số máy đếm, "x/y đạt chuẩn", lỗi chính. 2. Mặc định chấp nhận sau 5 giây. 3. Gửi kết quả cho khung buổi tập để lưu hiệp và chuyển sang nghỉ |
| Luồng phụ | 2a. Người tập sửa số. Số xác nhận đổi, số máy đếm và đánh giá giữ nguyên |
| Ngoại lệ | E1. Máy đếm 0 lần → hỏi "Không thấy lần nào, nhập số bạn đã làm hoặc làm lại hiệp" |

### UC3.7 — Kiểm thử chéo bộ phân tích

| Mục | Nội dung |
| --- | --- |
| Tác nhân | Nhóm phát triển |
| Tiền điều kiện | Có bộ dữ liệu chung: chuỗi điểm khớp + kết quả mong đợi |
| Hậu điều kiện | Biết bộ phân tích Android và web có cùng kết quả và đúng kỳ vọng hay không |
| Luồng chính | 1. Thêm hoặc sửa hồ sơ phân tích. 2. Chạy kiểm thử tự động trên Kotlin và TypeScript. 3. So từng sự kiện với kết quả mong đợi. 4. Khớp hết → cho phát hành phiên bản hồ sơ |
| Ngoại lệ | E1. Lệch giữa hai nền tảng → chặn phát hành, sửa cài đặt |
