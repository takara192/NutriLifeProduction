# Chức năng 4 — Nghiệp vụ chi tiết

Ngày lập: 05/12/2026. Căn cứ: đặc tả mục 7 (TB-1…TB-8, đã xác nhận), quyết định I3 (bỏ huy hiệu), N3 (kcal chỉ cung cấp cho B), KH-3 và thiết kế Chức năng 1–3. Cách tính chi tiết, quy tắc TB-9…TB-16 và giả định ở mục 10 là **đề xuất**.

## 1. Bài toán

Người mới dễ bỏ cuộc khi **không thấy mình tiến bộ**, và dễ đau hoặc chán khi **bài quá nặng hoặc quá nhẹ**. Chức năng 4 làm ba việc:
1. **Cho người tập thấy tiến bộ** bằng số liệu trung thực.
2. **Tự điều chỉnh khối lượng** trong mốc theo cảm nhận và kết quả.
3. **Gợi ý lên mốc** khi đã sẵn sàng, dựa trên buổi kiểm tra đo bởi AI.

Ngoài ra, chức năng này cung cấp số liệu tổng hợp cho **Admin** và cho **thành viên khác** (kcal cho B, thẻ trên màn chung).

| Đầu vào | Đầu ra |
| --- | --- |
| Buổi tập đã kết thúc (Chức năng 2), phân tích AI (Chức năng 3), kế hoạch và hồ sơ (Chức năng 1), cân nặng (A) | Biểu đồ và chỉ số, điều chỉnh khối lượng có hoàn tác, gợi ý mốc, dữ liệu kcal theo ngày, thẻ màn chung, thống kê Admin |

## 2. Chức năng con

| Mã | Chức năng con | Tác nhân |
| --- | --- | --- |
| UC4.1 | Xem thống kê buổi tập theo tuần/tháng/năm và chuỗi tuần | Người tập |
| UC4.2 | Xem thống kê theo bài và chất lượng tư thế | Người tập |
| UC4.3 | Xem và so sánh kết quả buổi kiểm tra | Người tập |
| UC4.4 | Điều chỉnh khối lượng tự động và hoàn tác | Hệ thống, Người tập |
| UC4.5 | Gợi ý lên mốc, lặp lại hoặc xuống mốc | Hệ thống, Người tập |
| UC4.6 | Xem thống kê Admin | Admin |
| UC4.7 | Cung cấp số liệu cho thành viên khác | Hệ thống B, Màn chung |

## 3. Nguồn dữ liệu và luật đếm chung

| Luật | Nội dung |
| --- | --- |
| Buổi được tính (TB-7) | `COMPLETED` hoặc `PARTIAL`, chưa xóa. Không tính `IN_PROGRESS`, `CANCELLED`, đã xóa |
| Ngày và tuần | Theo ngày bắt đầu, giờ Việt Nam. Tuần từ thứ Hai (BT-6). Tháng và năm theo lịch |
| Số lần/giây của bài | Dùng **số xác nhận** của hiệp, vì đó là số người tập công nhận |
| Chất lượng tư thế | Chỉ dùng **hiệp Đo bởi AI**, dùng **số máy đếm** và đánh giá gốc (TB-6, AI-4) |
| Không cộng chéo | Số lần của các bài khác nhau không cộng với nhau. Bài số lần và bài thời gian không trộn |
| Không có dữ liệu | Hiện "Chưa có dữ liệu", không hiện 0 hoặc nhận xét tiêu cực (TB-8) |

## 4. Thống kê cho người tập

### 4.1. Buổi tập theo kỳ (UC4.1)

| Chỉ số | Cách tính |
| --- | --- |
| Số buổi | Đếm buổi được tính, tách Hoàn thành / Một phần, tách buổi kế hoạch / buổi thêm |
| Tổng thời lượng | Tổng `active_seconds` |
| Tiến độ tuần | Số **ngày có buổi được tính** trong tuần / mục tiêu tuần. Ví dụ "2/3 buổi tuần này" |
| Tiến độ chương trình | Số buổi kế hoạch đã qua / tổng buổi (KH-3). Ví dụ "Buổi 7/12" |
| Chuỗi tuần | Số tuần liên tiếp, tính lùi từ tuần trước, đạt mục tiêu tuần. Tuần hiện tại đạt thì cộng thêm, chưa đạt thì **không làm đứt chuỗi** |
| kcal ước tính | Tổng `kcal_estimate` theo kỳ. Luôn ghi "ước tính". Không có cân nặng thì ẩn |

- **Mục tiêu tuần** của một tuần = số buổi/tuần trong hồ sơ tại thứ Hai của tuần đó. Đổi số buổi giữa tuần áp dụng từ tuần sau. Như vậy chuỗi tuần không bị đổi khi sửa hồ sơ.
- Một ngày có nhiều buổi chỉ tính **một** cho tiến độ tuần, để chuỗi tuần phản ánh thói quen tập đều.
- Kỳ tuần: cột theo ngày. Kỳ tháng: cột theo tuần. Kỳ năm: cột theo tháng.

### 4.2. Theo bài và chất lượng tư thế (UC4.2)

| Chỉ số | Cách tính |
| --- | --- |
| Tổng số lần / giây của một bài | Tổng số xác nhận theo kỳ, chia theo biến thể |
| Hiệp tốt nhất | Hiệp có số xác nhận cao nhất của biến thể đó |
| Chất lượng theo tuần | Tổng đạt chuẩn / (đạt chuẩn + cần chỉnh) của các hiệp AI trong tuần. Hiện dạng **"38/45 lần đạt chuẩn"**, đường xu hướng theo tuần (AI-5) |
| Lỗi hay gặp | Ba mã lỗi có tổng số lần cao nhất trong kỳ, kèm câu nhắc |
| Plank | Tổng giây giữ đúng và tỷ lệ giây giữ đúng / tổng giây quan sát được |

- Lần **không đánh giá được** không tính vào chất lượng.
- Khi **phiên bản hồ sơ phân tích** của bài đổi trong kỳ, biểu đồ hiện một vạch "Đổi cách chấm" để người tập không hiểu nhầm.

### 4.3. Buổi kiểm tra (UC4.3)

- Mỗi kế hoạch có một buổi kiểm tra cuối (KH-11 cho chương trình ≥ 6 tuần thì thêm giữa kỳ).
- Bảng **chỉ tiêu – kết quả**: mỗi bài kiểm tra, chỉ tiêu, kết quả đo bởi AI, Đạt/Chưa đạt.
- **Kết quả kiểm tra của một bài** = hiệp tốt nhất của bài đó trong buổi kiểm tra, lấy **số máy đếm** với bài số lần và **giây giữ đúng** với bài thời gian. Hiệp Theo kế hoạch ghi "Không đo bởi AI".
- So sánh giữa các lần kiểm tra **chỉ khi cùng bài, cùng biến thể, cùng loại đo**. Khác thì để riêng, ghi rõ "biến thể khác".

## 5. Điều chỉnh khối lượng (UC4.4)

### 5.1. Khi nào xét
Mỗi khi có **buổi kế hoạch** kết thúc (sự kiện `TrainingFinished` từ Chức năng 2). Buổi thêm, set tự tạo và tập tự do **không** kích hoạt điều chỉnh. Chúng là lựa chọn tự do của người tập.

### 5.2. Luật

| Luật | Điều kiện | Hành động |
| --- | --- | --- |
| **Giảm vì đau** (TB-1) | Buổi vừa xong có **báo đau** | Giảm ngay. Hiện lời khuyên: *"Hãy nghỉ ngơi. Nếu cơn đau kéo dài, hãy hỏi ý kiến bác sĩ."* Không chẩn đoán |
| **Giảm vì khó** (TB-1) | Hai buổi kế hoạch **liền nhau** đều cảm nhận **Khó** | Giảm |
| **Tăng** (TB-2) | Hai buổi kế hoạch liền nhau đều **Dễ**, **và** cả hai buổi đều Hoàn thành với mọi hiệp bài chính có số xác nhận ≥ mục tiêu | Tăng |

**Giảm** áp lên mọi bài chính trong **các buổi còn lại** (PENDING, không phải buổi kiểm tra):
- Lần giảm đầu tiên của một bài: mục tiêu × 0,8, làm tròn xuống. Tối thiểu 3 lần hoặc 10 giây.
- Nếu bài đó **đã bị giảm** trong kế hoạch này mà vẫn phát sinh giảm: **lùi một bậc biến thể** (ví dụ chống gối → chống tường), mục tiêu giữ nguyên. Đã là biến thể dễ nhất thì bớt một hiệp, tối thiểu một hiệp.
- Riêng giảm vì đau: thêm **+30 giây nghỉ** cho các bài chính của **buổi kế tiếp**.

**Tăng** áp lên mọi bài chính trong các buổi còn lại:
- Mục tiêu × 1,1, làm tròn lên, tăng ít nhất 1 lần hoặc 5 giây. Không vượt 100 lần hoặc 300 giây.
- **Không tự đổi sang biến thể khó hơn**, để an toàn cho người mới. Khi một bài đã được tăng 2 lần, hệ thống **gợi ý** "Thử biến thể khó hơn?" để người tập tự đổi qua Chức năng 1.

### 5.3. Giới hạn và hoàn tác
- **Nghỉ giữa hai lần điều chỉnh:** sau một điều chỉnh, cần thêm **2 buổi kế hoạch** mới xét lại cùng chiều. Giảm vì đau thì không chờ.
- **Bài người tập đã tự sửa** (`modified`) ở phạm vi "Tất cả buổi còn lại" sau lần tạo kế hoạch: vẫn được điều chỉnh, nhưng điều chỉnh lấy **giá trị hiện tại** làm gốc.
- Mỗi điều chỉnh được **thông báo** ngay ở màn tổng kết: "Buổi tới nhẹ hơn: squat 12 → 9 lần" kèm nút **Hoàn tác** (TB-3).
- **Hoàn tác** trả lại giá trị trước điều chỉnh cho những mục còn PENDING và **chưa bị sửa sau điều chỉnh**. Mục đã bị sửa sau đó thì giữ nguyên và báo lại.
- Kế hoạch thay mới hoặc hoàn thành thì điều chỉnh cũ chỉ còn để xem.

## 6. Gợi ý mốc (UC4.5)

### 6.1. Khi kế hoạch hoàn thành
Buổi kiểm tra cuối xong → kế hoạch `COMPLETED` (Chức năng 1). Chức năng 4 xét:

| Kết quả kiểm tra | Gợi ý |
| --- | --- |
| **Mọi bài kiểm tra** có kết quả đo bởi AI **≥ chỉ tiêu** | **Lên mốc** (Beginner → Medium, Medium → Advanced). Advanced thì chúc mừng và gợi ý đổi mục tiêu hoặc lặp lại |
| Có bài chưa đạt, nhưng mọi bài đều đo bởi AI | **Lặp lại chương trình** ở mốc hiện tại, hiện các bài chưa đạt |
| Có bài **không đo bởi AI** (Thông thường, thiếu camera, hoặc đã xóa) | Mời **Làm lại buổi kiểm tra** bằng AI (`TEST_RETAKE`). Vẫn cho chọn lặp lại hoặc đổi mốc thủ công |

- Gợi ý chỉ là gợi ý. Người tập **bấm Đồng ý** mới đổi mốc (TB-4). Đồng ý thì mở luồng lập lại kế hoạch của Chức năng 1 với mốc mới, mục tiêu và lịch giữ nguyên, rồi người tập xác nhận như UC1.6.
- Gợi ý **còn hiệu lực 14 ngày**. Hết hạn thì thành `EXPIRED`, người tập vẫn đổi mốc thủ công được.
- **Làm lại buổi kiểm tra** tối đa 2 lần mỗi kế hoạch, cách nhau ít nhất 1 ngày. Lấy kết quả tốt nhất của mỗi bài qua các lần.

### 6.2. Xuống mốc (TB-5)
Người tập đổi mốc xuống bất kỳ lúc nào qua Chức năng 1. Chức năng 4 chỉ **gợi ý** xuống mốc khi có **3 lần giảm khối lượng** trong cùng kế hoạch: *"Chương trình có vẻ nặng. Bạn có muốn chuyển về mốc dễ hơn?"*

## 7. Thống kê Admin (UC4.6)

| Thống kê | Cách tính |
| --- | --- |
| Bài tập theo số lượt tập | Theo kỳ: số buổi được tính có bài đó, số hiệp, số người tập khác nhau. Tách theo biến thể và chế độ AI/Thông thường |
| Tỷ lệ dùng AI | Số hiệp AI / tổng hiệp của bài chính, theo bài. Giúp Admin thấy bài nào AI hay bị bỏ |
| Chương trình mẫu theo người dùng | Số kế hoạch ACTIVE theo chương trình và phiên bản |
| Tỷ lệ hoàn thành chương trình | Trong các kế hoạch **kết thúc** trong kỳ: `COMPLETED` / (`COMPLETED` + `REPLACED`) |
| Tỷ lệ đạt kiểm tra | Trong các kế hoạch `COMPLETED`: tỷ lệ có gợi ý lên mốc |

- Admin **chỉ thấy số tổng hợp**, không xem buổi tập của từng người.
- Nhóm có **dưới 3 người tập** thì hiện "< 3" để tránh nhận ra cá nhân.

## 8. Cung cấp cho thành viên khác (UC4.7)

| Cho | Dữ liệu | Ghi chú |
| --- | --- | --- |
| **B** | kcal ước tính **theo ngày** trong khoảng ngày yêu cầu, của người dùng đang đăng nhập | Kèm cờ "ước tính" và phương pháp (MET × cân nặng × thời gian). Không có cân nặng → không trả. B tự quyết dùng hay không (N3) |
| **Màn chung "Hôm nay"** | Thẻ buổi hôm nay: tên buổi, số bài, phút dự kiến, trạng thái (chưa tập / đang dở / đã xong / hôm nay nghỉ) | Đọc từ Chức năng 1 và 2 |
| **Màn chung "Tiến độ"** | Tiến độ tuần "2/3", chuỗi tuần, tiến độ chương trình | Như mục 4.1 |
| **A** | Ngày và giờ nhắc tập | Đã thuộc Chức năng 1 (UC1.6) |

Hợp đồng dữ liệu cho B và màn chung phải được nhóm thống nhất trước khi đổi (đặc tả mục 8).

## 9. Quy tắc nghiệp vụ

| Mã | Quy tắc | Nguồn |
| --- | --- | --- |
| TB-1 | Hai buổi liền Khó hoặc có báo đau → giảm khối lượng, khuyên nghỉ, không chẩn đoán | Đặc tả |
| TB-2 | Hai buổi liền Dễ và đạt đủ số kế hoạch → tăng khối lượng trong mốc | Đặc tả |
| TB-3 | Mọi điều chỉnh đều được báo và hoàn tác được | Đặc tả |
| TB-4 | Hoàn thành chương trình và đạt chỉ tiêu kiểm tra (AI) → gợi ý lên mốc. Đồng ý mới đổi | Đặc tả |
| TB-5 | Xuống mốc bất kỳ lúc nào | Đặc tả |
| TB-6 | Tiến bộ và gợi ý mốc dựa vào dữ liệu Đo bởi AI. Theo kế hoạch chỉ dùng cho số buổi và thời lượng | Đặc tả |
| TB-7 | Chỉ tính Hoàn thành/Một phần, không tính đang dở, hủy, đã xóa | Đặc tả |
| TB-8 | Không có dữ liệu là "chưa có dữ liệu" | Đặc tả |
| TB-9 | Chỉ buổi kế hoạch kích hoạt điều chỉnh | Đề xuất |
| TB-10 | Giảm: lần đầu ×0,8, lần sau lùi một bậc biến thể. Tăng: ×1,1, không tự đổi biến thể khó hơn | Đề xuất |
| TB-11 | Sau một điều chỉnh, chờ 2 buổi kế hoạch mới xét lại cùng chiều. Đau thì không chờ | Đề xuất |
| TB-12 | Điều chỉnh không chạm buổi kiểm tra và buổi đã tập (KH-2) | Đề xuất |
| TB-13 | Kết quả kiểm tra = hiệp tốt nhất, theo số máy đếm hoặc giây giữ đúng | Đề xuất |
| TB-14 | Gợi ý mốc hết hạn sau 14 ngày. Làm lại kiểm tra tối đa 2 lần mỗi kế hoạch | Đề xuất |
| TB-15 | Mục tiêu tuần lấy theo hồ sơ tại thứ Hai. Mỗi ngày tính tối đa một buổi cho tiến độ tuần | Đề xuất |
| TB-16 | Admin chỉ thấy số tổng hợp. Nhóm dưới 3 người hiện "< 3" | Đề xuất |

## 10. Ví dụ

Lan, kế hoạch Beginner · Giảm mỡ, 3 buổi/tuần.

1. Buổi 5 chọn **Khó**, buổi 6 chọn **Khó** → giảm: squat 12 → 9, chống tường 10 → 8 cho các buổi 7–11. Buổi 12 (kiểm tra) giữ nguyên. Tổng kết buổi 6 hiện thông báo và nút Hoàn tác. Lan không hoàn tác.
2. Buổi 7, 8 không chọn Khó. Buổi 9 Lan báo **đau gối** → giảm ngay. Squat đã giảm một lần nên lùi một bậc biến thể: squat → squat ghế. Buổi 10 được thêm 30 giây nghỉ. App khuyên nghỉ ngơi.
3. Màn Tiến độ: "Tuần này 2/3", chuỗi 3 tuần, "Buổi 9/12". Chất lượng squat tuần này 21/27 lần đạt chuẩn, tăng so với 15/24 tuần đầu. Có vạch "Đổi cách chấm" vì squat lên hồ sơ v2.
4. Buổi 12 kiểm tra bằng AI: squat 15 (chỉ tiêu 15), chống tường 12 (12), plank gối 30 giây giữ đúng (30). Đạt hết → **gợi ý lên Medium**. Lan bấm Đồng ý → Chức năng 1 mở đề xuất Medium · Giảm mỡ.
5. Cuối ngày, B gọi API nhận kcal ước tính theo ngày của Lan cho tuần này.

## 11. Giả định đã áp dụng (có thể đổi)

1. **Đau thì giảm ngay**, không chờ hai buổi. Đặc tả viết "hai buổi liền khó **hoặc** có báo đau".
2. **Tăng không tự đổi sang biến thể khó hơn**, chỉ gợi ý.
3. **Tiến độ tuần đếm ngày có tập**, không đếm số buổi, và tính mọi nguồn buổi (kế hoạch, set, tự do).
4. **Chưa đạt tuần hiện tại không làm đứt chuỗi** cho tới khi tuần kết thúc.
5. **Kết quả kiểm tra lấy số máy đếm**, không lấy số người tập sửa.
6. **Gợi ý xuống mốc** sau 3 lần giảm trong một kế hoạch.
7. **Admin thấy tỷ lệ dùng AI theo bài** để phát hiện bài AI hay bị bỏ. Đây là chỉ số thêm ngoài đặc tả.
