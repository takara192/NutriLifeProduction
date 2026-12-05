# Đặc tả nghiệp vụ — Phân hệ Vận động

Ngày lập: 04/12/2026. Trạng thái: **đã được người dùng xác nhận qua bộ câu hỏi A–K và N1–N7**. Đây là đặc tả nghiệp vụ, chưa phải yêu cầu bắt đầu code.

Môn học: Kiến trúc thiết kế phần mềm. Phân hệ gồm **4 chức năng** (thầy yêu cầu 3–4), phần **Quản lí** và phần **Thống kê** theo khung đề tài của giảng viên.

---

## 1. Tổng quan

### 1.1. Định vị
**"Huấn luyện viên tại nhà"** cho **người mới**, tập ở nhà, không dụng cụ. Hệ thống đề xuất kế hoạch phù hợp trình độ và mục tiêu, dẫn người tập qua từng buổi bằng video hoặc AI camera, ghi kết quả trung thực và giúp người tập tiến dần qua 3 mốc.

### 1.2. Vai trò
| Vai trò | Mô tả |
| --- | --- |
| **Người tập** | Người dùng NutriMate, đăng nhập qua tài khoản A |
| **Admin** | Quản lí thư viện bài và chương trình mẫu trên web |

### 1.3. Nền tảng
| | Android | Web |
| --- | --- | --- |
| Lập kế hoạch | Có | Có |
| Tập chế độ Thông thường | Có | Có |
| Tập chế độ AI | Camera điện thoại | Webcam |
| Tập offline | Có | Không |
| Thống kê | Có | Có |
| Admin | — | Có |

Hai nền tảng dùng chung tài khoản và dữ liệu.

### 1.4. Ngoài phạm vi (để hẳn về sau)
Hoạt động ngoài trời/GPS/quãng đường, Health Connect, Strava, trợ lý hỏi đáp, huy hiệu, nhập tay buổi đã tập ngoài app, mô hình ngôn ngữ, **mô hình tự huấn luyện** (chỉ chừa điểm mở rộng, xem mục 9).

---

## 2. Thuật ngữ

| Thuật ngữ | Nghĩa |
| --- | --- |
| **Mốc** | Trình độ người tập: Beginner, Medium, Advanced |
| **Mục tiêu** | Giảm mỡ, Tăng sức mạnh, Dẻo dai |
| **Chương trình mẫu** | Lộ trình 4 tuần do Admin soạn cho một cặp (mốc, mục tiêu). Có 9 chương trình |
| **Kế hoạch cá nhân** | Bản sao chương trình mẫu đã gán cho người tập, có thể chỉnh sửa, kèm lịch tuần |
| **Set tập tự tạo** | Danh sách bài do người tập tự soạn từ thư viện, dùng để tập tự do hoặc xếp vào lịch |
| **Buổi tập** | Một lần tập thực tế; sinh ra từ kế hoạch, từ set tự tạo hoặc tập tự do |
| **Bài** / **Biến thể** | Bài trong thư viện (squat) và các mức của bài (squat ghế → squat thường → jump squat) |
| **Hiệp** / **Lần** | Một hiệp gồm nhiều lần lặp (bài số lần) hoặc một khoảng giữ (bài thời gian) |
| **Chế độ** | Thông thường (video + đếm ngược) hoặc AI (camera) |
| **Nhãn nguồn** | **Đo bởi AI** hoặc **Theo kế hoạch** — gắn với từng kết quả hiệp |
| **Buổi kiểm tra** | Buổi cuối chương trình, đo bằng AI, làm căn cứ gợi ý lên mốc |

---

## 3. Phần Quản lí

### 3.1. Thư viện bài (Admin quản lí)
Mỗi bài có: tên, nhóm (khởi động / chính / giãn cơ), nhóm cơ, mô tả các bước, lỗi thường gặp, video minh họa kèm **nguồn**, cách ghi (số lần hoặc thời gian), nhịp mẫu (giây lên/xuống) cho chế độ Thông thường, MET tham chiếu để ước tính kcal, có hỗ trợ AI hay không, góc đặt máy, danh sách biến thể có thứ tự từ dễ đến khó, trạng thái còn dùng.

Quy tắc:
- **QL-1** Ngừng dùng một bài không xóa lịch sử; bài ngừng dùng không được chọn mới.
- **QL-2** Bài/biến thể được dùng trong buổi đã tập thì không xóa cứng; buổi tập lưu bản chụp tên và cách ghi tại thời điểm tập.
- **QL-3** Video lấy từ nguồn trên mạng phải ghi nguồn (phục vụ trích dẫn trong báo cáo).

### 3.2. Danh mục bài đề xuất (15 bài)

| Nhóm | Bài | Biến thể (dễ → khó) | AI | Góc máy |
| --- | --- | --- | --- | --- |
| Khởi động | Xoay cổ, vai | — | Không | — |
| Khởi động | Xoay hông | — | Không | — |
| Khởi động | Vung tay | — | Không | — |
| Khởi động | Nâng gối tại chỗ | — | Không | — |
| Chính | Squat | Squat ghế → Squat → Jump squat | Có | Ngang |
| Chính | Chống đẩy | Tường → Gối → Chuẩn → Chân kê cao | Có | Ngang |
| Chính | Plank (thời gian) | Plank gối → Plank chuẩn | Có | Ngang |
| Chính | Lunge | Lunge giữ ghế → Lunge lùi → Lunge bước | Có | Ngang |
| Chính | Nâng hông | Hai chân → Một chân | Có | Ngang |
| Chính | Jumping jack | Bước ngang → Nhảy | Có | Chính diện |
| Chính | Leo núi | Chậm → Nhanh | Có | Ngang |
| Chính | Gập bụng | Crunch → Sit-up | Có | Ngang |
| Giãn cơ | Giãn đùi sau | — | Không | — |
| Giãn cơ | Giãn ngực, vai | — | Không | — |
| Giãn cơ | Tư thế em bé | — | Không | — |

Danh mục có thể điều chỉnh khi triển khai. Mọi **bài chính** đều hướng tới hỗ trợ AI; khởi động và giãn cơ luôn chạy chế độ Thông thường.

### 3.3. Chương trình mẫu (Admin quản lí)
- 9 chương trình = 3 mốc × 3 mục tiêu; mỗi chương trình 4 tuần, mỗi tuần có các buổi theo thứ tự (không gắn ngày cố định).
- Mỗi buổi: khởi động → các bài chính (biến thể, số hiệp, số lần/giây, nghỉ) → giãn cơ.
- Tuần 4 kết thúc bằng **buổi kiểm tra** với chỉ tiêu cho từng bài.
- Khác biệt theo mục tiêu:

| Mục tiêu | Đặc điểm |
| --- | --- |
| Giảm mỡ | Nhiều bài toàn thân, dạng vòng, nghỉ ngắn, có jumping jack/leo núi |
| Tăng sức mạnh | Ít bài hơn, nhiều hiệp, nghỉ dài, tăng biến thể khó dần |
| Dẻo dai | Nhịp chậm, bài giữ (plank, nâng hông), khởi động và giãn cơ dài hơn |

- Khác biệt theo mốc: Beginner khoảng 15 phút/buổi, Medium khoảng 20 phút, Advanced khoảng 30 phút; mỗi buổi có bản ngắn 10 phút.
- **QL-4** Sửa chương trình mẫu chỉ ảnh hưởng người tập nhận chương trình **sau** khi sửa; kế hoạch đã gán giữ bản cũ.
- **QL-5** Nếu chương trình hiện hành còn dùng bài hoặc biến thể đã ngừng dùng, tạm dừng gán mới. Admin có thể đọc lại phiên bản và công bố bản thay thế.
- **QL-6** Các lịch 2–5 buổi/tuần, bản đầy đủ và bản ngắn của cùng phiên bản chương trình dùng một buổi kiểm tra và một bộ chỉ tiêu ở cuối tuần 4.

### 3.4. Hồ sơ tập của người tập
Mốc hiện tại, mục tiêu, số buổi/tuần (2–5), ngày tập, giờ nhắc, cân nặng (lấy từ A; thiếu thì nhập tại đây), mục tiêu sức khỏe từ A (chỉ hiển thị).

---

## 4. Chức năng 1 — Người tập lập kế hoạch tập luyện

**Mục đích:** người tập có một kế hoạch phù hợp mà không cần biết gì về tập luyện, nhưng vẫn được tùy chỉnh.

**Luồng chính**
1. Lần đầu: hiện lưu ý sức khỏe ("Dừng lại nếu thấy đau; người có bệnh lý nên hỏi ý kiến bác sĩ").
2. Người tập **tự chọn mốc** (mỗi mốc có mô tả: chưa từng tập / tập thỉnh thoảng / tập đều).
3. Chọn mục tiêu, số buổi/tuần, ngày tập, giờ nhắc.
4. Nếu A thiếu cân nặng → mời nhập thông tin cơ bản (có thể bỏ qua; khi đó không hiển thị kcal).
5. Hệ thống **đề xuất chương trình** theo luật (mục 4.1) và hiển thị lý do đề xuất.
6. Người tập xem trước, **chỉnh sửa** (đổi bài, đổi biến thể, số hiệp/lần, nghỉ, thứ tự, xóa/thêm bài) hoặc chấp nhận nguyên bản.
7. Hệ thống tạo **kế hoạch cá nhân** và xếp các buổi vào lịch tuần theo ngày tập.

**Luồng phụ**
- **Tạo set tập tự tạo:** chọn bài từ thư viện, cấu hình, đặt tên; có thể sao chép từ một buổi trong kế hoạch rồi sửa. Set dùng để tập tự do hoặc xếp vào một ngày trong lịch.
- **Đổi mốc/mục tiêu:** giữ lịch sử; tạo kế hoạch mới từ tuần 1.
- **Dời buổi:** kế hoạch chạy theo thứ tự buổi; bỏ lỡ thì lần sau tập buổi kế tiếp, không bị "nợ".

### 4.1. Luật đề xuất
| Đầu vào | Tác động |
| --- | --- |
| Mốc + mục tiêu | Chọn 1 trong 9 chương trình mẫu (phiên bản hiện hành) |
| Số buổi/tuần | 2–3 buổi: nhánh toàn thân; 4–5 buổi: nhánh luân phiên trên/dưới. Kế hoạch = 4 tuần × N buổi, buổi cuối là kiểm tra |
| Độ dài buổi | Ngắn (SHORT), Vừa (FULL), Dài (FULL + 1 hiệp bài chính); buổi kiểm tra luôn FULL |
| Lịch sử điều chỉnh (chức năng 4) | Tăng/giảm khối lượng trong mốc |

Không dùng mô hình ngôn ngữ. Lời giải thích đề xuất sinh từ mẫu câu theo luật. Kế hoạch **chạy theo thứ tự buổi**: bỏ lỡ thì lần sau tập buổi kế tiếp.

### 4.2. Quy tắc
- **KH-1** Mỗi người tập có **một kế hoạch đang hiệu lực**; kế hoạch cũ chuyển sang lịch sử.
- **KH-2** **Buổi kiểm tra không được chỉnh sửa** để kết quả so sánh được.
- **KH-3** Kế hoạch bị sửa nhiều vẫn được tính tiến độ chương trình theo số buổi đã hoàn thành; gợi ý lên mốc vẫn chỉ dựa vào buổi kiểm tra.
- **KH-4** Mỗi ngày tối đa một buổi từ kế hoạch; được tập sớm buổi kế tiếp; tập thêm thì dùng set tự tạo hoặc tập tự do.
- **KH-5** Kế hoạch lưu bản chụp bài/biến thể, không phụ thuộc thay đổi sau này của chương trình mẫu.
- **KH-6 → KH-14** (chốt 05/12/2026): giới hạn số buổi theo mốc, phạm vi sửa "chỉ buổi này / tất cả buổi còn lại", buổi Một phần vẫn đẩy con trỏ, set tự tạo là buổi thêm, độ dài buổi 3 mức, kiểm tra giữa kỳ cho chương trình ≥ 6 tuần, chặn gán chương trình đang tạm dừng, xác nhận lưu ý sức khỏe, kiểm tra phiên bản khi sửa.

Chi tiết nghiệp vụ, use case, thiết kế tĩnh/động và cơ sở dữ liệu: [Chuc_nang_1_Lap_ke_hoach/](Chuc_nang_1_Lap_ke_hoach/README.md).

---

## 5. Chức năng 2 — Người tập thực hiện buổi tập có hướng dẫn

**Mục đích:** dẫn người mới qua cả buổi mà không phải tự nghĩ: tập gì, bao lâu, nghỉ bao nhiêu.

**Luồng chính**
1. Từ "Buổi hôm nay", set tự tạo hoặc tập tự do (chọn bài → số hiệp), người tập bấm **Bắt đầu**.
2. Hệ thống chọn chế độ **cho từng bài**: bài hỗ trợ AI và thiết bị dùng được camera → **AI** (chức năng 3); còn lại → **Thông thường**. Người tập có thể chuyển AI → Thông thường cho từng bài.
3. Mỗi bài ở chế độ Thông thường: giới thiệu bài và video → đếm ngược 3-2-1 → video phát theo **nhịp mẫu**, đếm số nhịp hoặc đếm ngược thời gian → hết thì **tự chuyển** sang nghỉ.
4. Nghỉ: đếm ngược theo kế hoạch; có "Bỏ nghỉ" và "+15 giây"; hiển thị bài tiếp theo.
5. Hết bài cuối → **màn tổng kết** (mục 5.2) → cảm nhận dễ/vừa/khó, tùy chọn báo đau, ghi chú → lưu vào nhật ký.

**Luồng phụ**
- **Tạm dừng / Tiếp tục**; **Bỏ bài**; **Kết thúc sớm**.
- **Thoát app giữa buổi:** khôi phục được trong cùng ngày; quá hạn thì hỏi "Lưu phần đã tập hay hủy".
- **Tiếp tục trên thiết bị khác:** thiết bị khác mở buổi đang dở → bấm "Tiếp tục tại đây" → nhận **quyền điều khiển**; thiết bị cũ chuyển sang chỉ xem. Tiếp tục từ bài/hiệp đã lưu gần nhất.
- **Offline (Android):** tập bình thường với video đã lưu sẵn; kết quả gửi khi có mạng. Khi offline không chuyển thiết bị được.
- **Chỉnh số thực tế:** ở chế độ Thông thường, người tập chỉnh nhanh nếu làm ít hơn kế hoạch.

### 5.1. Vòng đời buổi
```
Chuẩn bị → Đang tập ⇄ Nghỉ
              ⇅
           Tạm dừng
              ↓
   Kết thúc (Hoàn thành | Một phần) | Hủy
```
- **BT-1** **Hoàn thành**: làm hết các bài chính. **Một phần**: kết thúc sớm sau ít nhất một bài chính. Chưa xong bài chính nào → chỉ được Hủy.
- **BT-2** Mỗi tài khoản có tối đa **một buổi đang diễn ra**; tại một thời điểm chỉ **một thiết bị điều khiển**.
- **BT-3** Lưu tiến độ lên hệ thống sau **mỗi hiệp**, để khôi phục và chuyển thiết bị.
- **BT-4** Thời lượng buổi = từ bắt đầu đến kết thúc, **trừ thời gian tạm dừng**, gồm cả nghỉ giữa hiệp. Thời gian app bị đóng không được cộng.
- **BT-5** Gửi lại cùng một kết quả (mạng chập chờn) không tạo buổi/hiệp trùng.
- **BT-6** Buổi tính vào **ngày bắt đầu**, giờ Việt Nam; tuần bắt đầu từ thứ Hai.

### 5.2. Kết quả và nhật ký
- Mỗi hiệp lưu: kế hoạch (số lần/giây), kết quả, **nhãn nguồn** (Đo bởi AI / Theo kế hoạch).
- Tổng kết: thời lượng, số bài, số lần theo từng bài, chất lượng AI (nếu có), kcal ước tính (nếu có cân nặng), so sánh với lần trước cùng buổi.
- Nhật ký: xem lịch sử; sửa số lần và ghi chú; xóa buổi (có xác nhận). Không tạo buổi bằng tay.
- **BT-7** Sửa kết quả AI không xóa số máy đếm gốc.

Chi tiết nghiệp vụ (BT-8…BT-16 đề xuất), use case, thiết kế tĩnh/động và cơ sở dữ liệu: [Chuc_nang_2_Buoi_tap/](Chuc_nang_2_Buoi_tap/README.md).

---

## 6. Chức năng 3 — Nhận dạng và đếm động tác trực tiếp từ camera (AI)

**Mục đích:** thay huấn luyện viên đếm và nhắc tư thế. Đây là chế độ **được ưu tiên**.

**Luồng chính**
1. Hệ thống hiện hướng dẫn đặt máy theo góc của bài (ngang hoặc chính diện), xin quyền camera.
2. Theo dõi khung hình; chỉ khi **thấy đủ cơ thể, đúng góc, đúng tư thế bắt đầu** mới đếm ngược 3-2-1.
3. Mỗi khung hình: mô hình tư thế trả các điểm khớp → **bộ phân tích của bài** tính góc/vị trí → máy trạng thái lên/xuống ghi nhận **một lần hoàn chỉnh** → đánh giá lần đó **đạt chuẩn / cần chỉnh** theo tiêu chí của bài.
4. Hiển thị số lần, nhắc ngắn bằng chữ và giọng (tối đa một câu sau vài lần). Bài thời gian (plank): đếm giây **giữ đúng tư thế**, tách giây cần chỉnh và giây không quan sát được.
5. Đạt số mục tiêu → báo "Đạt!", vẫn đếm nếu làm thêm. Hiệp kết thúc khi người tập đứng nghỉ vài giây hoặc bấm nút.
6. Cuối hiệp: hiện số máy đếm, "9/12 lần đạt chuẩn", lỗi chính; **mặc định chấp nhận**, cho sửa. Lưu cả số máy đếm và số xác nhận.

**Luồng phụ**
- **Mất người khỏi khung:** tạm dừng đếm, nhắc quay lại; khi quay lại phải về tư thế bắt đầu mới đếm tiếp.
- **Không dùng được camera** (từ chối quyền, máy yếu, không có webcam): tự chuyển sang Thông thường cho bài đó.
- **Web:** dùng webcam, cùng quy tắc như Android.

### 6.1. Quy tắc
- **AI-1** Mỗi bài/biến thể có **góc máy cố định**; không hỗ trợ góc khác.
- **AI-2** Không đếm lần dở dang; tạm dừng hoặc mất quan sát không làm tăng số đếm.
- **AI-3** Số đạt chuẩn + cần chỉnh + không đánh giá được = số máy đếm. Một lần có thể có nhiều lỗi; không lấy số lỗi suy ra số lần sai.
- **AI-4** Người tập sửa số (ví dụ 9 → 10) **không** tạo đánh giá tư thế cho lần thêm.
- **AI-5** Hiển thị chất lượng dạng "x/y lần đạt chuẩn", không dùng điểm %.
- **AI-6** **Không lưu, không gửi** video hay ảnh; chỉ xử lý trên thiết bị. Chỉ lưu kết quả.
- **AI-7** Mỗi kết quả lưu **phiên bản bộ phân tích** đã tạo ra nó, để kết quả cũ vẫn đọc đúng khi thuật toán thay đổi.
- **AI-8** Android và web phải cho **cùng kết quả** trên cùng chuỗi điểm khớp (đặc tả bộ đếm dùng chung + bộ dữ liệu kiểm thử chung).
- **AI-9** Ngưỡng là thử nghiệm cho tới khi có đánh giá trên mẫu đếm tay độc lập; không công bố % chính xác khi chưa đo.

Chi tiết nghiệp vụ (ngưỡng khởi đầu từng bài, AI-10…AI-16 đề xuất), use case, thiết kế tĩnh/động và cơ sở dữ liệu: [Chuc_nang_3_AI_dem_dong_tac/](Chuc_nang_3_AI_dem_dong_tac/README.md).

---

## 7. Chức năng 4 — Thống kê và đánh giá tiến bộ

**Mục đích:** người mới thấy mình tiến bộ và hệ thống tự điều chỉnh độ khó.

### 7.1. Thống kê cho người tập (Android và web)
| Thống kê | Chi tiết |
| --- | --- |
| TK buổi tập theo tuần/tháng/năm | Số buổi Hoàn thành/Một phần, tổng thời lượng, tiến độ mục tiêu tuần |
| TK bài tập theo số lần/thời lượng | Theo từng bài; không cộng chéo squat với chống đẩy |
| TK chất lượng tư thế theo thời gian | Tỷ lệ lần đạt chuẩn của từng bài, chỉ từ dữ liệu AI |
| TK kết quả buổi kiểm tra | So sánh giữa các lần kiểm tra |
| kcal ước tính theo tuần/tháng | MET × cân nặng × thời lượng; luôn ghi "ước tính" |
| Chuỗi tuần | Số tuần liên tiếp đạt mục tiêu số buổi (không tính chuỗi ngày) |

### 7.2. Thống kê cho Admin (web)
- TK bài tập theo số lượt tập.
- TK chương trình mẫu theo số người tập đang dùng và tỷ lệ hoàn thành.

### 7.3. Điều chỉnh và gợi ý mốc
- **TB-1** Hai buổi liền "khó" hoặc có báo đau → **giảm khối lượng** (bớt hiệp/lần hoặc lùi một bậc biến thể) và hiện lời khuyên nghỉ ngơi; không chẩn đoán.
- **TB-2** Hai buổi liền "dễ" **và** đạt đủ số kế hoạch → **tăng khối lượng** trong mốc.
- **TB-3** Mọi điều chỉnh đều báo cho người tập, người tập có thể hoàn tác.
- **TB-4** Hoàn thành chương trình **và** đạt chỉ tiêu buổi kiểm tra (đo bởi AI) → **gợi ý lên mốc**; người tập bấm đồng ý mới đổi.
- **TB-5** Người tập được **xuống mốc** bất kỳ lúc nào.
- **TB-6** Tiến bộ và gợi ý mốc dựa chủ yếu vào dữ liệu **Đo bởi AI**; dữ liệu "Theo kế hoạch" chỉ dùng cho số buổi và thời lượng.
- **TB-7** Chỉ tính buổi Hoàn thành/Một phần; không tính buổi đang dở, đã hủy hoặc đã xóa.
- **TB-8** Không có dữ liệu nghĩa là "chưa có dữ liệu", không kết luận người tập không tập.

### 7.4. Nhắc tập
Nhắc theo ngày và giờ đã chọn, dùng hệ thống nhắc lịch của A.

Chi tiết nghiệp vụ (cách tính, TB-9…TB-16 đề xuất), use case, thiết kế tĩnh/động và cơ sở dữ liệu: [Chuc_nang_4_Thong_ke_tien_bo/](Chuc_nang_4_Thong_ke_tien_bo/README.md).

---

## 8. Tích hợp nhóm

| Với | D nhận | D cung cấp |
| --- | --- | --- |
| A | Đăng nhập, cân nặng, mục tiêu sức khỏe, gửi nhắc lịch | Lịch tập để nhắc |
| B | — | kcal ước tính theo ngày (B tự quyết dùng hay không) |
| Màn chung "Hôm nay"/"Tiến độ" | — | Thẻ "Buổi hôm nay", số buổi tuần / mục tiêu |

Thiếu cân nặng hoặc mục tiêu từ A: D cho nhập thông tin cơ bản trong phần Vận động. Xóa tài khoản: xóa toàn bộ dữ liệu vận động. Thay đổi hợp đồng API vận động cần báo nhóm trước khi thay bản cũ.

---

## 9. Điểm mở rộng: tự huấn luyện mô hình (chưa làm)

Người dùng quyết định **triển khai xong toàn bộ trước**, chỉ chừa đường cho tự huấn luyện:
- Bộ phân tích mỗi bài cài theo **một giao diện chung** (đầu vào: chuỗi điểm khớp; đầu ra: sự kiện lần lặp, đánh giá, lỗi). Sau này có thể thay bộ luật bằng mô hình tự huấn luyện mà không đổi phần còn lại.
- Kết quả đã lưu phiên bản bộ phân tích (AI-7), nên hai loại bộ phân tích cùng tồn tại được.
- Khi làm: thu mẫu bằng công cụ riêng của nhóm, có sự đồng ý của người được quay; không lấy dữ liệu từ người dùng thật.

---

## 10. Gợi ý kiến trúc và mẫu thiết kế cho báo cáo

| Chức năng | Mẫu thiết kế | Áp dụng vào |
| --- | --- | --- |
| 1 Lập kế hoạch | Builder, Strategy, Adapter | Dựng kế hoạch từ chương trình mẫu; luật đề xuất theo mục tiêu; lấy dữ liệu A |
| 2 Buổi tập | State, Template Method, Command | Vòng đời buổi; luồng chung của một bài; thao tác tạm dừng/bỏ bài/kết thúc |
| 3 AI | Strategy + Factory, Observer, State | Bộ phân tích theo bài; khung hình → bộ đếm → giao diện/giọng; máy trạng thái lần lặp |
| 4 Thống kê | Facade, Strategy | Gom dữ liệu báo cáo; cách tính chỉ số và luật điều chỉnh |

Kiến trúc: client Android/web ↔ API phân hệ Vận động (dùng chung đăng nhập A, CSDL nhóm). AI chạy trên thiết bị, server chỉ nhận kết quả.

---

## 11. Rủi ro chính

| Rủi ro | Hướng xử lý |
| --- | --- |
| Khối lượng AI lớn (8 bài, nhiều biến thể, 2 nền tảng) | Làm theo thứ tự ưu tiên; đặc tả bộ đếm dùng chung và bộ kiểm thử chung |
| Độ chính xác AI chưa chứng minh được | Thu mẫu đếm tay để đánh giá; báo cáo ghi rõ mức thử nghiệm |
| Chế độ Thông thường không xác minh được việc tập | Nhãn nguồn; tiến bộ dựa vào dữ liệu AI |
| Video từ nguồn mạng | Ghi nguồn đầy đủ trong dữ liệu và báo cáo |
| Ảnh hưởng tích hợp nhóm khi thay bản cũ | Thống nhất hợp đồng với nhóm trước |
