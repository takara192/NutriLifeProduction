# Chức năng 3 — Nghiệp vụ chi tiết

Ngày lập: 05/12/2026. Căn cứ: đặc tả mục 6 (AI-1…AI-9, đã xác nhận), quyết định A1 (webcam trên web), C2 (AI cho mọi bài chính), N4 (chưa tự huấn luyện, chừa đường mở rộng) và kinh nghiệm pilot của bản cũ (squat ổn, chống đẩy chỉ đếm đúng khi máy đặt ngang). Quy tắc AI-10…AI-16, ngưỡng ở mục 6 và giả định ở mục 11 là **đề xuất**.

## 1. Bài toán

Người mới tập một mình không biết mình **đã làm bao nhiêu lần đúng** và **sai ở đâu**. Chức năng 3 dùng camera để làm việc của huấn luyện viên: **đếm lần lặp hoàn chỉnh**, **đo thời gian giữ đúng tư thế** và **nhắc ngắn khi sai**.

| Đầu vào | Đầu ra |
| --- | --- |
| Hình ảnh camera điện thoại hoặc webcam (chỉ xử lý trên máy), bài/biến thể, mục tiêu hiệp | Kết quả hiệp: số máy đếm, số đạt chuẩn/cần chỉnh/không đánh giá, lỗi chính, thời gian giữ theo loại, phiên bản bộ phân tích. Người tập xác nhận số cuối cùng |

Chức năng 3 **không tự đứng một mình**. Nó là phần "Thực hiện" và "Ghi kết quả" của một bài chế độ AI bên trong khung buổi tập của Chức năng 2 (`AiExerciseRunner`).

## 2. Chức năng con

| Mã | Chức năng con | Tác nhân |
| --- | --- | --- |
| UC3.1 | Chuẩn bị camera và kiểm tra thiết bị | Người tập |
| UC3.2 | Chờ tư thế sẵn sàng và đếm ngược | Người tập (hệ thống quan sát) |
| UC3.3 | Đếm lần lặp và đánh giá tư thế (bài số lần) | Hệ thống |
| UC3.4 | Đo thời gian giữ đúng tư thế (bài thời gian) | Hệ thống |
| UC3.5 | Nhắc tư thế bằng chữ và giọng | Hệ thống |
| UC3.6 | Kết thúc và xác nhận kết quả hiệp | Người tập |
| UC3.7 | Kiểm thử chéo bộ phân tích bằng dữ liệu chung | Nhóm phát triển |

UC3.7 không phải thao tác của người tập. Nó được đưa vào để báo cáo thể hiện **cách bảo đảm Android và web cho cùng kết quả** (AI-8) và **cách đánh giá độ chính xác** (AI-9).

## 3. Chuỗi xử lý trên thiết bị

```
Camera → Mô hình tư thế (MediaPipe Pose Landmarker) → 33 điểm khớp + độ tin cậy
       → Cổng chất lượng khung (đủ cơ thể? đúng góc? đủ sáng?)
       → Bộ phân tích của bài (tính góc, máy trạng thái lần lặp, tiêu chí lỗi)
       → Sự kiện: SẴN SÀNG, MỘT LẦN (đạt/cần chỉnh + lỗi), GIÂY GIỮ, MẤT QUAN SÁT, NHẮC
       → Giao diện (số đếm, khung xương), giọng nói, bộ ghi kết quả hiệp
```

- **Mô hình tư thế** là thành phần có sẵn (MediaPipe), chạy trên thiết bị. Android dùng Tasks Vision cho Android, web dùng Tasks Vision cho trình duyệt (WebAssembly/WebGL). Mặc định bản **Lite**. Máy mạnh có thể dùng **Full**. Tên và phiên bản mô hình lưu cùng kết quả.
- **Bộ phân tích** do nhóm viết, theo **luật hình học** (góc khớp, vị trí tương đối). Mỗi bài có một bộ phân tích. Các biến thể của bài dùng chung bộ phân tích với **bộ tham số riêng**.
- **Không lưu, không gửi ảnh hay video** (AI-6). Chỉ kết quả số đi ra khỏi chuỗi xử lý.

## 4. Chuẩn bị camera (UC3.1) và chờ tư thế (UC3.2)

1. **Kiểm tra thiết bị** lần đầu dùng AI trên máy đó: có camera, được cấp quyền, chạy thử 2 giây đo tốc độ xử lý.

| Tốc độ xử lý | Xử lý |
| --- | --- |
| ≥ 15 khung/giây | Dùng AI bình thường |
| 10–14 khung/giây | Dùng AI, chuyển sang mô hình Lite nếu đang Full, báo "Máy hơi chậm, kết quả có thể kém hơn" |
| < 10 khung/giây | Không dùng AI. Bài chạy Thông thường, lý do "Máy chưa đủ nhanh cho AI" |

2. **Hướng dẫn đặt máy** theo góc của biến thể (AI-1): hình minh họa, "Đặt máy ngang hông, cách 2–3 m, thấy cả người từ đầu đến chân". Bài nhìn chính diện (jumping jack) thì "Đứng đối diện máy".
3. **Cổng chất lượng khung**: chỉ cho qua khi các điểm khớp cần cho bài có độ tin cậy ≥ 0,6, cơ thể nằm trọn trong khung và hướng cơ thể đúng góc yêu cầu. Màn hình hiện lý do chưa đạt: "Lùi xa hơn", "Quay ngang người", "Thiếu sáng".
4. **Chờ tư thế bắt đầu** của bài (ví dụ squat: đứng thẳng; chống đẩy: tay thẳng, thân thẳng). Giữ đúng **1 giây** → đếm ngược **3-2-1** bằng giọng → bắt đầu đếm.
5. Chờ quá **30 giây** mà chưa đạt → gợi ý "Chuyển sang Thông thường cho bài này?". Người tập chọn tiếp tục chờ hoặc chuyển.

## 5. Đếm lần lặp (UC3.3) và đo thời gian giữ (UC3.4)

### 5.1. Một lần lặp hoàn chỉnh
Mỗi bài số lần có **một chỉ số chính** (ví dụ góc gối của squat) và hai ngưỡng có **khoảng trễ**:

```
TRÊN (tư thế bắt đầu) ── chỉ số vượt ngưỡng "xuống" ──► DƯỚI ── chỉ số vượt ngưỡng "lên" ──► TRÊN  ⇒ +1 lần
```

- Chỉ tính khi đi **đủ một vòng** TRÊN → DƯỚI → TRÊN (AI-2). Xuống nửa chừng rồi lên không tính.
- Một lần phải kéo dài **≥ 0,6 giây** (chống đếm do nhiễu). Bài nhanh như jumping jack dùng 0,4 giây.
- Trong lúc đi một vòng, bộ phân tích theo dõi **tiêu chí lỗi** của bài. Kết thúc vòng:
  - Không lỗi → **đạt chuẩn**.
  - Có lỗi → **cần chỉnh**, kèm danh sách mã lỗi.
  - Hơn 30% khung trong vòng không đủ tin cậy để xét lỗi → **không đánh giá được**. Vẫn đếm lần nếu chỉ số chính đi đủ vòng.
- **AI-3:** đạt chuẩn + cần chỉnh + không đánh giá được = số máy đếm.

### 5.2. Bài thời gian (plank)
Mỗi giây sau 3-2-1 được xếp vào một trong ba loại:

| Loại | Điều kiện |
| --- | --- |
| **Giữ đúng** | Thấy đủ điểm khớp, thân thẳng trong ngưỡng |
| **Cần chỉnh** | Thấy đủ điểm khớp, thân lệch ngưỡng (hông võng, hông nhô) |
| **Không quan sát được** | Không đủ điểm khớp tin cậy |

- Mục tiêu hiệp tính theo **giây giữ đúng**. Đồng hồ trên màn hình chạy theo giây giữ đúng, kèm thanh màu cho ba loại.
- Giữ đúng + cần chỉnh + không quan sát được = tổng thời gian thực hiện.

### 5.3. Mất quan sát
- Không thấy người hoặc điểm khớp chính trong **1,5 giây** → **tạm dừng đếm**, nhắc "Quay lại khung hình".
- Quay lại: bài số lần phải về **tư thế bắt đầu** mới đếm tiếp. Vòng đang dở bị bỏ. Bài thời gian tính tiếp ngay khi thấy lại, khoảng mất tính là "không quan sát được".
- Mất quá **20 giây** → hỏi "Kết thúc hiệp hay chuyển Thông thường?".

### 5.4. Kết thúc hiệp
Hiệp kết thúc khi xảy ra điều nào trước:
- Đã đạt mục tiêu, và người tập **đứng yên hoặc về tư thế nghỉ 3 giây**. Đạt mục tiêu thì báo "Đạt!" nhưng **vẫn đếm** nếu làm thêm.
- Người tập bấm **Xong hiệp** (hoặc nói to không được hỗ trợ, chỉ bấm).
- Bài thời gian: đủ số giây giữ đúng, hoặc người tập bấm Xong.
- Không có lần nào mới trong **20 giây** → hỏi "Xong hiệp?".

## 6. Bộ phân tích từng bài (tham số khởi đầu)

Ngưỡng dưới đây là **giá trị khởi đầu thử nghiệm** (AI-9). Chúng sẽ chỉnh sau khi thử trên người thật. Góc tính bằng độ, từ ba điểm khớp ở phía cơ thể gần camera hơn.

| Bài (góc máy) | Chỉ số chính | Xuống / lên | Tiêu chí lỗi | Biến thể đổi gì |
| --- | --- | --- | --- | --- |
| Squat (ngang) | Góc gối hông–gối–cổ chân | < 100 / > 160 | `SHALLOW` chưa đủ sâu (góc gối nhỏ nhất > 110); `TORSO_LEAN` thân đổ trước (thân lệch dọc > 45°) | Squat ghế: ngưỡng xuống < 110, bỏ `TORSO_LEAN`. Jump squat: thêm pha bật, lần ≥ 0,4 giây |
| Chống đẩy (ngang) | Góc khuỷu vai–khuỷu–cổ tay | < 95 / > 150 | `HIP_SAG` hông võng, `HIP_PIKE` hông nhô (đường vai–hông–cổ chân lệch > 20°); `SHALLOW` | Tường: thân gần đứng, đường thẳng vai–hông–cổ chân. Gối: thay cổ chân bằng gối. Chân kê cao: như chuẩn |
| Plank (ngang) | Đường vai–hông–cổ chân | Giữ trong 160–195 | `HIP_SAG` < 160, `HIP_PIKE` > 195 | Plank gối: thay cổ chân bằng gối |
| Lunge (ngang) | Góc gối chân trước | < 100 / > 160 | `SHALLOW`; `TORSO_LEAN` > 30° | Giữ ghế: ngưỡng xuống < 110. Bước: như lunge lùi. Đếm mỗi bên là một lần |
| Nâng hông (ngang) | Góc hông vai–hông–gối | > 160 (lên) / < 130 (xuống) | `NOT_EXTENDED` chưa duỗi hông (góc lớn nhất < 155) | Một chân: đếm theo lượt từng bên |
| Jumping jack (chính diện) | Độ mở: cổ tay so với vai, khoảng cách hai cổ chân so với độ rộng vai | Đóng: tay dưới vai, chân < 1,2 lần vai. Mở: tay trên vai, chân > 1,6 lần vai | `ARMS_LOW` tay chưa qua vai; `FEET_NARROW` chân mở chưa đủ | Step jack: chân mở > 1,3 lần vai, xét luân phiên |
| Leo núi (ngang) | Góc hông vai–hông–gối của từng chân | Kéo gối: < 90 / Trả chân: > 150 | `HIP_HIGH` hông cao hơn đường vai–cổ chân > 25° | Mỗi lần kéo gối một bên là một lần. Nhanh: lần ≥ 0,3 giây |
| Gập bụng (ngang) | Góc thân vai–hông–gối | Crunch: giảm ≥ 15° so với lúc nằm / Sit-up: < 70 | `NECK_PULL` đầu gập sâu so với vai (crunch); `MOMENTUM` lên quá nhanh < 0,5 giây (sit-up) | Crunch và sit-up dùng chung bộ, tham số khác |

- Mỗi biến thể có một **hồ sơ phân tích** (`analyzer profile`): bộ phân tích, ngưỡng, tiêu chí lỗi, góc máy, phiên bản.
- Hồ sơ lưu ở **một tệp JSON dùng chung** cho Android và web. Một thay đổi ngưỡng tạo **phiên bản mới** của hồ sơ.

## 7. Nhắc tư thế (UC3.5)

- Mỗi mã lỗi có **một câu nhắc ngắn** tiếng Việt: `SHALLOW` → "Hạ thấp hơn một chút", `HIP_SAG` → "Siết bụng, nâng hông lên", `TORSO_LEAN` → "Giữ ngực thẳng".
- Nhắc khi một lỗi xuất hiện **2 lần trong 3 lần gần nhất**. Sau khi nhắc, lỗi đó **im 3 lần** kế tiếp. Không quá **một câu mỗi 5 giây**.
- Khen ngắn "Tốt lắm" sau 5 lần đạt chuẩn liên tiếp, tối đa một lần mỗi hiệp.
- Đếm số bằng giọng ("Một, hai…") có thể tắt. Bíp khi đạt mục tiêu.
- Giọng dùng bộ đọc của hệ điều hành/trình duyệt, chạy offline được trên Android.

## 8. Xác nhận kết quả hiệp (UC3.6)

- Màn kết quả: **"12 lần · 9/12 đạt chuẩn"**, lỗi chính (lỗi xuất hiện nhiều nhất, kèm số lần), với plank là "Giữ đúng 25 giây · cần chỉnh 6 giây · không quan sát 2 giây".
- **Mặc định chấp nhận** sau 5 giây hoặc khi hết nghỉ. Người tập có thể **sửa số** (tăng hoặc giảm).
- Lưu cả **số máy đếm** (bất biến) và **số xác nhận**. Sửa số **không tạo đánh giá tư thế** cho lần thêm (AI-4). Chất lượng luôn hiển thị theo số máy đếm: sửa 9 → 12 vẫn là "7/9 đạt chuẩn".
- Kết quả gửi lên kèm: mã bộ phân tích, phiên bản hồ sơ, tên và phiên bản mô hình tư thế, nền tảng, tốc độ xử lý trung bình, các vấn đề quan sát (thiếu sáng, mất người…).

## 9. Kiểm thử chéo và đánh giá (UC3.7)

- **Bộ dữ liệu chung**: các tệp chuỗi điểm khớp ghi sẵn (đã là số, không phải video) cho mỗi bài và biến thể, kèm **kết quả mong đợi** (số lần, đánh giá từng lần, giây giữ đúng).
- Bộ phân tích Android (Kotlin) và web (TypeScript) cùng chạy trên bộ này trong kiểm thử tự động. Kết quả phải **giống hệt** (AI-8).
- **Đánh giá độ chính xác** (Bước 6 lộ trình): quay mẫu có đồng ý, đếm tay độc lập, so số máy đếm theo bài/góc. Báo cáo sai số tuyệt đối và tỷ lệ đúng/±1. Chưa có số này thì không công bố % (AI-9).
- Chuỗi điểm khớp dùng cho kiểm thử được tạo từ video của nhóm. Không thu từ người dùng thật.

## 10. Quy tắc nghiệp vụ

| Mã | Quy tắc | Nguồn |
| --- | --- | --- |
| AI-1 | Mỗi biến thể một góc máy cố định | Đặc tả |
| AI-2 | Không đếm lần dở. Tạm dừng, mất quan sát không tăng số | Đặc tả |
| AI-3 | Đạt chuẩn + cần chỉnh + không đánh giá được = số máy đếm | Đặc tả |
| AI-4 | Sửa số không tạo đánh giá tư thế cho lần thêm | Đặc tả |
| AI-5 | Chất lượng dạng "x/y lần đạt chuẩn", không dùng % | Đặc tả |
| AI-6 | Không lưu, không gửi ảnh/video | Đặc tả |
| AI-7 | Kết quả lưu phiên bản bộ phân tích | Đặc tả |
| AI-8 | Android và web cùng kết quả trên cùng chuỗi điểm khớp | Đặc tả |
| AI-9 | Ngưỡng là thử nghiệm tới khi có đánh giá độc lập | Đặc tả |
| AI-10 | Chỉ đếm sau khi giữ tư thế bắt đầu 1 giây và đếm ngược 3-2-1 | Đề xuất |
| AI-11 | Một lần phải dài tối thiểu theo bài (mặc định 0,6 giây) | Đề xuất |
| AI-12 | Mất quan sát 1,5 giây thì dừng đếm. Quay lại phải về tư thế bắt đầu | Đề xuất |
| AI-13 | Bài thời gian tách giây giữ đúng / cần chỉnh / không quan sát. Mục tiêu tính theo giây giữ đúng | Đề xuất |
| AI-14 | Nhắc tối đa một câu mỗi 5 giây, lỗi đã nhắc im 3 lần | Đề xuất |
| AI-15 | Máy dưới 10 khung/giây không dùng AI | Đề xuất |
| AI-16 | Bộ phân tích cài theo một giao diện chung, chọn qua sổ đăng ký theo bài/biến thể. Đây là điểm thay bằng mô hình tự huấn luyện | Quyết định N4 |

## 11. Giả định đã áp dụng (có thể đổi)

1. **Lunge và nâng hông một chân đếm mỗi bên là một lần.** Mục tiêu "10 lần" nghĩa là 10 lượt cộng cả hai bên. Leo núi cũng vậy.
2. **Plank tính mục tiêu theo giây giữ đúng**, không theo tổng thời gian.
3. **Bộ phân tích dùng phía cơ thể gần camera hơn** (độ tin cậy cao hơn), không xét đối xứng trái/phải.
4. **Ngưỡng ở mục 6 là điểm xuất phát.** Chúng sẽ đổi sau khi thử, mỗi lần đổi là một phiên bản hồ sơ mới.
5. **Kết thúc hiệp chỉ bằng đứng yên hoặc bấm nút**, không dùng lệnh giọng nói.
6. **Mô hình mặc định Lite.** Full chỉ dùng khi máy đạt ≥ 25 khung/giây trong lần kiểm tra.
