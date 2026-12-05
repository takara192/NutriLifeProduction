# Lộ trình triển khai — Phân hệ Vận động

Ngày lập: 04/12/2026. Căn cứ: [Đặc tả nghiệp vụ](01_Dac_ta_nghiep_vu.md). Đây là lộ trình đề xuất, **chưa phải yêu cầu bắt đầu code**.

Nguyên tắc chung:
- Làm lại từ đầu theo stack của nhóm (Kotlin, React, Express, MySQL); mã cũ chỉ để tham khảo, nhất là phần MediaPipe và bộ đếm.
- **Mỗi bước ra kèm sản phẩm cho báo cáo**: use case, kịch bản, biểu đồ lớp, biểu đồ tuần tự và mẫu thiết kế của chức năng tương ứng. Như vậy báo cáo được viết song song, không dồn về cuối.
- Mỗi bước kết thúc bằng một bản **chạy được trên Android và web**, có kiểm thử cho quy tắc nghiệp vụ.

Tổng quan:

| Bước | Tên | Chức năng | Đầu ra chính |
| --- | --- | --- | --- |
| 1 | Nền móng và phần Quản lí | Quản lí | Kiến trúc, dữ liệu, Admin, thư viện 15 bài, 9 chương trình mẫu |
| 2 | Lập kế hoạch tập luyện | Chức năng 1 | Chọn mốc/mục tiêu, đề xuất, tùy chỉnh, set tự tạo, lịch tuần |
| 3 | Buổi tập có hướng dẫn | Chức năng 2 | Buổi tập chế độ Thông thường đầy đủ, nhật ký |
| 4 | AI nhận dạng và đếm động tác | Chức năng 3 | AI 8 bài trên Android và web |
| 5 | Thống kê và tiến bộ | Chức năng 4 | Thống kê, buổi kiểm tra, điều chỉnh, gợi ý mốc |
| 6 | Hoàn thiện, đánh giá và bảo vệ | Tất cả | Đánh giá AI, kiểm thử tổng, báo cáo, kịch bản demo |

---

## Bước 1 — Nền móng và phần Quản lí

**Mục tiêu:** có khung hệ thống và dữ liệu nền để các chức năng sau chỉ việc xây lên.

**Công việc**
- **Thống nhất với nhóm:** cách lấy đăng nhập và cân nặng/mục tiêu từ A, cách gửi nhắc lịch qua A, dạng dữ liệu kcal gửi B, thẻ trên màn chung. Báo nhóm việc thay phân hệ vận động cũ.
- **Kiến trúc:** vẽ sơ đồ kiến trúc tổng thể (client Android/web, API Vận động, CSDL, A/B), chia tầng và module bên trong phân hệ.
- **Mô hình dữ liệu:** bài, biến thể, chương trình mẫu, buổi mẫu, hồ sơ tập, kế hoạch cá nhân, set tự tạo, buổi tập, hiệp, kết quả AI. Có bản chụp dữ liệu tại thời điểm tập và phiên bản bộ phân tích.
- **Admin web:** thêm/sửa/ngừng dùng bài và biến thể (video, nguồn, nhịp mẫu, MET, góc máy, hỗ trợ AI); soạn chương trình mẫu theo tuần/buổi, có buổi kiểm tra.
- **Nội dung:** nhập 15 bài kèm video (ghi nguồn) và soạn 9 chương trình mẫu (3 mốc × 3 mục tiêu).
- Gỡ hoặc tách bản vận động cũ khỏi giao diện chung theo thỏa thuận với nhóm; giữ một bản backup dữ liệu cũ.

**Hoàn thành khi:** Admin tạo/sửa được bài và chương trình; Android và web đọc được thư viện; đăng nhập A dùng được; đã có sơ đồ kiến trúc và biểu đồ lớp thực thể cho báo cáo.

Quyết định ngày 05/12/2026. Bước 1 dùng phiên tài khoản A và quyền Admin demo do server cấp trong thời gian chờ phần Admin của thành viên phụ trách. Thư viện bài tập có lối vào riêng. Chuyển màn Vận động mặc định sau khi Bước 2 có kế hoạch cá nhân và lịch tuần. Chi tiết triển khai tại [Thiết kế và bàn giao Bước 1](03_Buoc_1_Thiet_ke_va_ban_giao.md).

Cập nhật sau khi merge Admin của nhóm. Khu vực /admin đã có mục Thư viện Vận động và Chương trình mẫu. Quyền demo được thay bằng vai trò Admin của A, kiểm tra trực tiếp từ MySQL.

---

## Bước 2 — Chức năng 1: Lập kế hoạch tập luyện

**Mục tiêu:** người tập mới vào có ngay kế hoạch phù hợp và tự chỉnh được.

**Công việc**
- Luồng lần đầu: lưu ý sức khỏe → chọn mốc → mục tiêu, số buổi/tuần, ngày tập, giờ nhắc → nhập thông tin cơ bản nếu A thiếu.
- **Bộ đề xuất theo luật:** chọn chương trình mẫu, chọn bản đầy đủ hoặc ngắn, chia buổi theo số buổi/tuần, sinh lời giải thích.
- Xem trước và **chỉnh sửa kế hoạch** (đổi bài/biến thể/số hiệp/lần/nghỉ/thứ tự); khóa buổi kiểm tra.
- **Set tập tự tạo:** tạo, sao chép từ buổi kế hoạch, sửa, xóa, xếp vào lịch.
- **Lịch tuần và "Buổi hôm nay"**: kế hoạch chạy theo thứ tự buổi, bỏ lỡ không bị nợ, tập sớm buổi kế tiếp, tối đa 1 buổi kế hoạch/ngày.
- Đổi mốc/mục tiêu: lưu lịch sử, tạo kế hoạch mới.
- Báo cáo: use case, kịch bản, biểu đồ lớp, tuần tự cho "lập kế hoạch"; mẫu Builder/Strategy/Adapter.

**Hoàn thành khi:** từ tài khoản mới đi hết luồng tới lịch tuần trên cả Android và web; các quy tắc KH-1 đến KH-5 có kiểm thử.

Hiện thực theo bộ quy tắc mở rộng KH-1 đến KH-14 tại [tài liệu Chức năng 1](Chuc_nang_1_Lap_ke_hoach/README.md). Hướng dẫn sử dụng, schema 011 và kết quả kiểm thử nằm ở [bàn giao Chức năng 1](Chuc_nang_1_Lap_ke_hoach/05_Hien_thuc_va_kiem_thu.md).

---

## Bước 3 — Chức năng 2: Buổi tập có hướng dẫn (chế độ Thông thường)

**Mục tiêu:** tập trọn một buổi chỉ bằng video và đếm ngược, kết quả vào nhật ký. Bước này cũng dựng **khung buổi tập chung** để bước 4 cắm AI vào.

**Công việc**
- **Máy trạng thái buổi:** chuẩn bị → đang tập ⇄ nghỉ ⇄ tạm dừng → kết thúc (Hoàn thành/Một phần)/hủy.
- Chế độ Thông thường: giới thiệu bài, video theo nhịp mẫu, đếm nhịp/đếm ngược thời gian, tự chuyển bài, nghỉ có "Bỏ nghỉ"/"+15 giây", âm thanh bíp và giọng đọc tiếng Việt.
- Tạm dừng, bỏ bài, kết thúc sớm; chỉnh nhanh số thực tế.
- **Lưu sau mỗi hiệp**, chống gửi trùng; khôi phục trong ngày khi thoát app.
- **Tiếp tục trên thiết bị khác:** chuyển quyền điều khiển, thiết bị cũ chỉ xem.
- **Offline Android:** lưu video sẵn, tập không mạng, gửi khi có mạng.
- Tập tự do và tập từ set tự tạo dùng chung khung này.
- Màn tổng kết, cảm nhận, báo đau, ghi chú; **nhật ký** xem/sửa số/xóa.
- Báo cáo: biểu đồ trạng thái buổi, tuần tự "thực hiện buổi tập"; mẫu State/Template Method/Command.

**Hoàn thành khi:** tập trọn buổi từ kế hoạch trên Android và web; thử được thoát app, mất mạng, chuyển thiết bị; quy tắc BT-1 đến BT-7 có kiểm thử.

Thiết kế chi tiết: [Chức năng 2](Chuc_nang_2_Buoi_tap/README.md).

---

## Bước 4 — Chức năng 3: AI nhận dạng và đếm động tác

**Mục tiêu:** chế độ AI chạy được cho mọi bài chính, trên cả camera điện thoại và webcam.

**Công việc**
- **Đặc tả bộ phân tích dùng chung:** giao diện chung cho mọi bài (đầu vào điểm khớp, đầu ra lần lặp/đánh giá/lỗi), máy trạng thái lần lặp, điều kiện bắt đầu, xử lý mất quan sát, phiên bản bộ phân tích. Đây cũng là điểm mở rộng để sau thay bằng mô hình tự huấn luyện.
- **Bộ dữ liệu kiểm thử chung:** chuỗi điểm khớp ghi sẵn cho từng bài, dùng để kiểm tra Android và web ra cùng kết quả.
- **Android** (camera, MediaPipe) rồi **web** (webcam, MediaPipe bản trình duyệt), cùng luồng: hướng dẫn đặt máy → chờ đúng tư thế → 3-2-1 → đếm và nhắc → đạt mục tiêu → kết thúc hiệp → xác nhận.
- Thứ tự bài: **squat, chống đẩy, plank** trước (dựng xong khung), sau đó lunge, nâng hông, jumping jack, leo núi, gập bụng; mỗi bài kèm các biến thể.
- Cắm vào khung buổi tập của bước 3: chọn chế độ theo bài, chuyển AI → Thông thường, tự chuyển khi không dùng được camera.
- Thử trên thiết bị thật với người tập thật ở các góc quy định; ghi lại lỗi để chỉnh ngưỡng.
- Báo cáo: kiến trúc AI trên thiết bị, tuần tự "khung hình → bộ phân tích → giao diện/giọng"; mẫu Strategy + Factory/Observer/State.

**Hoàn thành khi:** 8 bài chính có AI trên Android và web; bộ kiểm thử chung cho kết quả giống nhau trên hai nền tảng; quy tắc AI-1 đến AI-9 có kiểm thử; không lưu/gửi ảnh hay video.

Thiết kế chi tiết: [Chức năng 3](Chuc_nang_3_AI_dem_dong_tac/README.md).

---

## Bước 5 — Chức năng 4: Thống kê và tiến bộ

**Mục tiêu:** người tập thấy mình tiến bộ, hệ thống tự điều chỉnh và gợi ý mốc.

**Công việc**
- Thống kê người tập: buổi theo tuần/tháng/năm, bài theo số lần/thời lượng, chất lượng tư thế theo thời gian, kết quả buổi kiểm tra, kcal ước tính, chuỗi tuần.
- Thống kê Admin: bài theo số lượt tập, chương trình theo số người dùng và tỷ lệ hoàn thành.
- **Buổi kiểm tra** cuối chương trình và so sánh giữa các lần.
- **Luật điều chỉnh** tăng/giảm khối lượng theo cảm nhận và báo đau, có thông báo và hoàn tác.
- **Gợi ý lên mốc** khi đạt chỉ tiêu; xuống mốc bất kỳ lúc nào.
- Tích hợp: nhắc lịch qua A, kcal cho B, thẻ "Buổi hôm nay" và tiến độ tuần trên màn chung.
- Báo cáo: tuần tự "xem thống kê" và "gợi ý lên mốc"; mẫu Facade/Strategy.

**Hoàn thành khi:** số liệu trên Android và web khớp nhau với cùng bộ lọc; quy tắc TB-1 đến TB-8 có kiểm thử; dữ liệu thử nhiều tuần cho ra gợi ý đúng.

Thiết kế chi tiết: [Chức năng 4](Chuc_nang_4_Thong_ke_tien_bo/README.md).

---

## Bước 6 — Hoàn thiện, đánh giá và bảo vệ

**Mục tiêu:** sẵn sàng nộp báo cáo và demo.

**Công việc**
- **Đánh giá AI:** quay mẫu có đồng ý (bản thân, bạn bè), đếm tay độc lập; đo sai số số lần, tỷ lệ đúng/±1 theo bài và góc; ghi rõ giới hạn.
- Kiểm thử tổng cho cả luồng: tài khoản mới → kế hoạch → buổi tập (Thông thường + AI) → thống kê → lên mốc, trên Android và web, gồm cả offline và chuyển thiết bị.
- Hoàn thiện báo cáo theo mẫu: kiến trúc, mẫu thiết kế, thiết kế tĩnh và động của 4 chức năng, bảng/hình có đánh số và nguồn (gồm nguồn video).
- Chuẩn bị dữ liệu demo và kịch bản trình bày; dự kiến câu hỏi của thầy (vì sao chưa tự huấn luyện mô hình, độ chính xác AI, chế độ Thông thường không xác minh được việc tập…).

**Hoàn thành khi:** báo cáo đủ các phần theo tiêu chí chấm; demo chạy trọn trên máy thật; số liệu đánh giá AI có căn cứ.

---

## Sau khi xong toàn bộ (tùy chọn)

Tự huấn luyện mô hình thay cho bộ luật ở một số bài, dùng điểm mở rộng đã chừa ở bước 4. Các phần mở rộng khác (Health Connect, hoạt động ngoài trời, trợ lý…) xem xét sau.
