# Chức năng 1 — Biểu đồ use case và kịch bản

## 1. Biểu đồ use case

```mermaid
flowchart LR
    NT(["Người tập"])
    A[["Hệ thống A<br/>(tài khoản, hồ sơ, nhắc lịch)"]]

    subgraph CN1["Chức năng 1 — Lập kế hoạch tập luyện"]
        UC11(("UC1.1<br/>Thiết lập hồ sơ tập"))
        UC12(("UC1.2<br/>Nhận đề xuất chương trình"))
        UC13(("UC1.3<br/>Xem trước và tùy chỉnh kế hoạch"))
        UC14(("UC1.4<br/>Xem lịch tuần và Buổi hôm nay"))
        UC15(("UC1.5<br/>Quản lí set tập tự tạo"))
        UC16(("UC1.6<br/>Lập lại kế hoạch"))
        UC131(("Sửa bài trong buổi"))
        UC132(("Khôi phục theo đề xuất"))
        UC151(("Xếp set vào ngày"))
        UC152(("Sao chép set từ buổi kế hoạch"))
    end

    NT --- UC11
    NT --- UC13
    NT --- UC14
    NT --- UC15
    NT --- UC16

    UC11 -.->|«include»| UC12
    UC16 -.->|«include»| UC12
    UC12 -.->|«include»| UC13
    UC131 -.->|«extend»| UC13
    UC132 -.->|«extend»| UC13
    UC151 -.->|«extend»| UC15
    UC152 -.->|«extend»| UC15

    UC11 --- A
    UC14 --- A
```

Ghi chú:
- Mọi use case yêu cầu người tập **đã đăng nhập qua A**.
- UC1.2 không có tác nhân trực tiếp: hệ thống tự chạy khi UC1.1 hoặc UC1.6 gọi tới, kết quả chuyển sang UC1.3 để người tập xem và chấp nhận.
- A cung cấp cân nặng/mục tiêu sức khỏe cho UC1.1 và nhận lịch tập để nhắc ở UC1.4.

## 2. Kịch bản

### UC1.1 — Thiết lập hồ sơ tập
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập; Hệ thống A |
| Mục đích | Thu thập thông tin để đề xuất kế hoạch |
| Tiền điều kiện | Đã đăng nhập; chưa có hồ sơ tập |
| Hậu điều kiện | Có hồ sơ tập; chuyển sang UC1.2 |
| Luồng chính | 1. Người tập mở Vận động lần đầu. 2. Hệ thống hiện lưu ý sức khỏe; người tập bấm "Tôi đã hiểu". 3. Người tập chọn mốc. 4. Chọn mục tiêu. 5. Chọn số buổi/tuần, ngày tập, giờ nhắc, độ dài buổi. 6. Hệ thống hỏi A cân nặng; A có dữ liệu → bỏ qua bước nhập. 7. Hệ thống lưu hồ sơ, gọi UC1.2 |
| Ngoại lệ | 5a. Số ngày ≠ số buổi/tuần → yêu cầu chọn lại. 5b. Beginner chọn 5 buổi → không cho phép. 5c. Hai ngày liền nhau → cảnh báo, người tập vẫn tiếp tục được. 6a. A thiếu cân nặng → mời nhập hoặc bỏ qua (không hiện kcal). 6b. A không phản hồi → coi như thiếu, cho nhập tại chỗ |

### UC1.2 — Nhận đề xuất chương trình
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Hệ thống (gọi từ UC1.1, UC1.6) |
| Mục đích | Sinh kế hoạch nháp từ chương trình mẫu |
| Tiền điều kiện | Có hồ sơ tập |
| Hậu điều kiện | Có kế hoạch nháp kèm lời giải thích, chưa lưu chính thức |
| Luồng chính | 1. Tìm chương trình theo (mốc, mục tiêu), lấy phiên bản hiện hành. 2. Chọn nhánh FULL_BODY (≤3 buổi) hoặc SPLIT (≥4). 3. Lấy N buổi mỗi tuần × 4 tuần, thay buổi cuối tuần 4 bằng buổi kiểm tra. 4. Sao chép FULL và SHORT thành bản chụp. 5. Sinh lời giải thích. 6. Chuyển sang UC1.3 |
| Ngoại lệ | 1a. Chương trình chưa công bố hoặc đang "Tạm dừng gán mới" → báo "Chương trình tạm chưa sẵn sàng", không tạo kế hoạch |

### UC1.3 — Xem trước và tùy chỉnh kế hoạch
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Mục đích | Xem và chỉnh kế hoạch trước/sau khi chấp nhận |
| Tiền điều kiện | Có kế hoạch nháp (từ UC1.2) hoặc kế hoạch ACTIVE |
| Hậu điều kiện | Kế hoạch ACTIVE được lưu với các sửa đổi |
| Luồng chính | 1. Hệ thống hiện lời giải thích và danh sách buổi. 2. Người tập mở một buổi, xem các bài. 3. (Tùy chọn) Sửa bài — *extend "Sửa bài trong buổi"*. 4. Người tập bấm "Bắt đầu kế hoạch". 5. Hệ thống chuyển kế hoạch cũ (nếu có) sang REPLACED, lưu kế hoạch mới ACTIVE, `next_seq_no = 1` |
| Sửa bài trong buổi (extend) | a. Chọn bài → đổi biến thể/bài cùng nhóm/số hiệp/mục tiêu/nghỉ. b. Chọn phạm vi "Chỉ buổi này" hoặc "Tất cả buổi còn lại". c. Hệ thống kiểm tra giới hạn và lưu |
| Khôi phục theo đề xuất (extend) | Người tập chọn một buổi hoặc cả kế hoạch → hệ thống lấy lại từ bản chụp gốc |
| Ngoại lệ | 3a. Buổi kiểm tra hoặc buổi đã tập → khóa nút sửa. 3b. Xóa bài chính cuối cùng → từ chối. 3c. Giá trị ngoài giới hạn → báo lỗi tại ô. 5a. Kế hoạch đã bị sửa trên thiết bị khác (version cũ) → báo và tải bản mới |

### UC1.4 — Xem lịch tuần và Buổi hôm nay
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập; Hệ thống A (nhắc lịch) |
| Mục đích | Biết hôm nay tập gì và các buổi sắp tới |
| Tiền điều kiện | Có kế hoạch ACTIVE |
| Hậu điều kiện | Không đổi dữ liệu (chỉ đọc) |
| Luồng chính | 1. Người tập mở Vận động. 2. Hệ thống tính lịch từ con trỏ, ngày tập và set đã xếp ngày. 3. Hiện "Buổi hôm nay" và lịch 7 ngày. 4. Người tập bấm "Bắt đầu" → chuyển sang chức năng 2 |
| Luồng thay thế | 3a. Hôm nay không phải ngày tập → "Hôm nay nghỉ" + nút "Tập sớm buổi kế tiếp". 3b. Đã xong một buổi kế hoạch hôm nay → "Đã tập hôm nay", chỉ còn set tự tạo/tập tự do. 3c. Kế hoạch COMPLETED → hiện kết quả và gợi ý của chức năng 4 |

### UC1.5 — Quản lí set tập tự tạo
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Mục đích | Tập thêm theo ý mình |
| Tiền điều kiện | Đã đăng nhập (không bắt buộc có kế hoạch) |
| Hậu điều kiện | Set được tạo/sửa/xóa mềm; có thể đã xếp ngày |
| Luồng chính | 1. Mở "Set của tôi" → "Tạo set". 2. Chọn bài từ thư viện, cấu hình từng bài. 3. Đặt tên, lưu. 4. Chọn "Tập ngay" (sang chức năng 2) hoặc thoát |
| Extend | *Sao chép từ buổi kế hoạch*: chọn buổi → hệ thống tạo set từ bản chụp của buổi đó. *Xếp set vào ngày*: chọn ngày → set hiện trên lịch UC1.4 |
| Ngoại lệ | 2a. Không có bài chính → từ chối lưu. 2b. Bài ngừng dùng → không hiện trong danh sách chọn |

### UC1.6 — Lập lại kế hoạch
| Mục | Nội dung |
| --- | --- |
| Tác nhân | Người tập |
| Mục đích | Thay đổi thông tin tập luyện |
| Tiền điều kiện | Có hồ sơ tập; không có buổi tập đang dở |
| Hậu điều kiện | Hồ sơ được cập nhật; có thể có kế hoạch mới |
| Luồng chính | 1. Mở "Cài đặt tập luyện", sửa thông tin. 2. Hệ thống xác định ảnh hưởng: chỉ đổi ngày/giờ/độ dài/số buổi cùng nhánh → lưu hồ sơ, lịch tự tính lại. 3. Đổi mốc/mục tiêu/nhánh → hệ thống cảnh báo "Sẽ bắt đầu kế hoạch mới"; người tập đồng ý → gọi UC1.2 |
| Ngoại lệ | Tiền điều kiện sai (có buổi đang dở) → yêu cầu kết thúc hoặc hủy buổi trước. 3a. Người tập không đồng ý → giữ nguyên |
