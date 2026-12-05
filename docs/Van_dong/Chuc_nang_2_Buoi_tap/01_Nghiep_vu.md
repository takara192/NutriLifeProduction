# Chức năng 2 — Nghiệp vụ chi tiết

Ngày lập: 05/12/2026. Căn cứ: đặc tả mục 5 (BT-1…BT-7, đã được xác nhận), quyết định A1, A4, B9, D8 và thiết kế Chức năng 1. Các quy tắc mới BT-8…BT-16 và giả định ở mục 11 là **đề xuất** theo cách người dùng đã duyệt Chức năng 1. Người dùng có thể đổi.

## 1. Bài toán

Người mới mở app vào giờ tập nhưng không biết **làm bài nào trước, bao nhiêu lần, nghỉ bao lâu**. Chức năng 2 biến một buổi trong kế hoạch, một set tự tạo hoặc vài bài chọn nhanh thành **một buổi tập được dẫn từng bước**. Người tập chỉ cần làm theo và bấm rất ít.

| Đầu vào | Đầu ra |
| --- | --- |
| Buổi kế hoạch (Chức năng 1), set tự tạo, hoặc bài chọn nhanh; độ dài buổi; thiết bị đang dùng | **Buổi tập** đã kết thúc trong nhật ký: từng bài, từng hiệp, nhãn nguồn, thời lượng, cảm nhận, kcal ước tính |

Chức năng 2 là **khung chạy buổi dùng chung**. Chế độ **Thông thường** do chức năng này tự chạy. Chế độ **AI** do Chức năng 3 cắm vào cùng khung. Khi buổi kết thúc, Chức năng 2 báo cho Chức năng 1 để đẩy con trỏ kế hoạch và báo cho Chức năng 4 để xét điều chỉnh.

## 2. Chức năng con

| Mã | Chức năng con | Tác nhân |
| --- | --- | --- |
| UC2.1 | Bắt đầu buổi tập (từ kế hoạch, set tự tạo, tập tự do) | Người tập |
| UC2.2 | Tập một bài ở chế độ Thông thường | Người tập |
| UC2.3 | Điều khiển buổi: tạm dừng, bỏ bài, nghỉ, kết thúc sớm, hủy | Người tập |
| UC2.4 | Khôi phục buổi dở và tiếp tục trên thiết bị khác | Người tập |
| UC2.5 | Tập offline và đồng bộ (Android) | Người tập |
| UC2.6 | Tổng kết buổi và ghi cảm nhận | Người tập |
| UC2.7 | Xem, sửa, xóa nhật ký | Người tập |

Tác nhân phụ: **Chức năng 1** (cấp nội dung buổi kế hoạch, nhận kết quả để đẩy con trỏ), **Chức năng 3** (chạy bài ở chế độ AI), **Chức năng 4** (nhận sự kiện buổi kết thúc), **Hệ thống A** (phiên đăng nhập, cân nặng).

## 3. Nguồn buổi và nội dung buổi

| Nguồn | Nội dung lấy từ | Đẩy con trỏ kế hoạch | Ghi chú |
| --- | --- | --- | --- |
| `PLAN` | Buổi `next_seq_no` của kế hoạch ACTIVE, theo độ dài trong hồ sơ (`SessionLengthPolicy` của Chức năng 1) | Có, khi Hoàn thành hoặc Một phần | Tối đa một buổi kế hoạch mỗi ngày (KH-4). Tập sớm được |
| `CUSTOM_SET` | Set tự tạo, nguyên cấu hình | Không (KH-9) | Tập bao nhiêu lần cũng được |
| `FREE` | Người tập chọn 1–10 bài từ thư viện, mỗi bài có số hiệp và mục tiêu mặc định của biến thể | Không | Hệ thống tự thêm khởi động/giãn cơ ngắn nếu người tập bật tùy chọn |
| `TEST_RETAKE` | Buổi kiểm tra của kế hoạch vừa xong (do Chức năng 4 mở) | Không | Dùng khi buổi kiểm tra trước không có đủ dữ liệu AI |

Khi bấm **Bắt đầu**, hệ thống **chụp** toàn bộ nội dung buổi (bài, biến thể, tên, loại đo, số hiệp, mục tiêu, nghỉ, nhịp mẫu, MET, video) vào buổi tập. Sau đó Admin hay người tập có sửa kế hoạch hoặc thư viện thì buổi đang tập và nhật ký vẫn giữ nguyên.

## 4. Chọn chế độ cho từng bài

Chế độ được quyết định **cho từng bài**, ngay ở màn Chuẩn bị, theo thứ tự:

| Bước | Điều kiện | Kết quả |
| --- | --- | --- |
| 1 | Bài khởi động hoặc giãn cơ | Thông thường |
| 2 | Biến thể không hỗ trợ AI (`aiPlanned = false`) hoặc chưa có bộ phân tích trên nền tảng này | Thông thường, lý do "Bài chưa hỗ trợ AI" |
| 3 | Người tập tắt "Dùng AI cho buổi này" | Thông thường, lý do "Bạn đã tắt AI" |
| 4 | Không có camera, bị từ chối quyền, hoặc máy quá chậm (Chức năng 3 kiểm tra) | Thông thường, lý do tương ứng |
| 5 | Còn lại | **AI** |

- Mặc định bật "Dùng AI cho buổi này" vì AI là chế độ được ưu tiên.
- Trong lúc tập, người tập được chuyển **AI → Thông thường** cho bài đang tập hoặc các bài còn lại. Chiều ngược lại chỉ áp dụng cho **bài chưa bắt đầu**.
- Bài chạy AI có thể **tự chuyển sang Thông thường** giữa chừng khi camera hỏng. Các hiệp đã đo bằng AI vẫn giữ nhãn "Đo bởi AI".
- **Buổi kiểm tra** vẫn được chạy Thông thường nếu không có camera, nhưng màn Chuẩn bị cảnh báo: *"Kết quả không đo bởi AI sẽ không dùng để gợi ý lên mốc."*

## 5. Chạy một bài ở chế độ Thông thường

Mỗi bài, dù Thông thường hay AI, đi qua **cùng một khuôn**:

```
Giới thiệu bài → (với mỗi hiệp) Sẵn sàng 3-2-1 → Thực hiện → Ghi kết quả hiệp → Nghỉ → hiệp kế tiếp
                                                               ↓ hết hiệp
                                                    Nghỉ chuyển bài → bài kế tiếp
```

Ở chế độ Thông thường:

| Bước | Bài số lần (`REPS`) | Bài thời gian (`SECONDS`) |
| --- | --- | --- |
| Giới thiệu | Tên, video lặp, các bước, lỗi thường gặp, "Hiệp 1/3 · 12 lần". Tự sang bước tiếp sau 10 giây hoặc khi bấm "Sẵn sàng" | Như bên trái, "Hiệp 1/3 · 30 giây" |
| Thực hiện | Video phát theo **nhịp mẫu** (`tempoSeconds`/lần). App đếm to "1, 2, 3…" mỗi nhịp, kèm bíp | Đếm ngược thời gian; nhắc ở mốc 10 giây và 3-2-1 cuối |
| Hết | Đủ số nhịp → tự chuyển sang Nghỉ | Hết giờ → tự chuyển sang Nghỉ |
| Kết quả | Mặc định = mục tiêu, nhãn **Theo kế hoạch**. Có nút **Chỉnh số** trong lúc nghỉ để giảm (ví dụ 12 → 9) | Mặc định = số giây đã chạy (dừng sớm thì ít hơn) |

- Bài có `perSide` (ví dụ nâng hông một chân, lunge): mỗi hiệp gồm hai lượt trái/phải, có nghỉ đổi bên 5 giây. Kết quả ghi theo lượt.
- **Nghỉ**: đếm ngược theo `rest_seconds`. Hiện bài tiếp theo. Nút **Bỏ nghỉ** và **+15 giây** (tối đa +60 giây mỗi lần nghỉ). Hết nghỉ thì tự sang 3-2-1.
- Chỉnh số ở chế độ Thông thường chỉ cho **giảm hoặc giữ** nhưng không cho tăng vượt mục tiêu. Làm thêm thì người tập ghi ở phần ghi chú. Lý do là nhãn "Theo kế hoạch" không đo được việc làm thêm.

## 6. Vòng đời buổi

### 6.1. Trạng thái lưu ở hệ thống

| Trạng thái | Nghĩa |
| --- | --- |
| `IN_PROGRESS` | Buổi đang diễn ra. Có thêm cờ `paused` |
| `COMPLETED` | Hoàn thành: mọi bài chính đều đã làm ít nhất một hiệp và không bài chính nào bị bỏ |
| `PARTIAL` | Một phần: kết thúc sớm hoặc bỏ bài, nhưng đã xong ít nhất **một hiệp của một bài chính** |
| `CANCELLED` | Hủy: chưa có hiệp bài chính nào, hoặc người tập chọn hủy khi khôi phục |

### 6.2. Trạng thái trên thiết bị đang điều khiển

`Chuẩn bị → Giới thiệu → Sẵn sàng → Thực hiện → Nghỉ → … → Tổng kết`, cộng thêm `Tạm dừng` có thể vào từ Giới thiệu, Sẵn sàng, Thực hiện hoặc Nghỉ. Thoát Tạm dừng thì quay lại **Sẵn sàng của hiệp đang dở**. Hiệp dở không được tính. Sơ đồ ở [04_Thiet_ke_dong.md](04_Thiet_ke_dong.md).

### 6.3. Thời lượng (BT-4)

- **Thời gian hoạt động** = tổng các đoạn từ lúc bắt đầu đến lúc kết thúc, trừ thời gian Tạm dừng và thời gian app bị đóng. Có tính nghỉ giữa hiệp.
- Thiết bị điều khiển gửi thời gian hoạt động cộng dồn ở mỗi lần lưu. Hệ thống chỉ nhận giá trị **không giảm** và **không vượt** thời gian đồng hồ thực kể từ lần lưu trước.
- App bị đóng từ lần lưu cuối đến khi mở lại: khoảng đó không cộng (giống bản cũ: khôi phục không cộng thời gian đóng nền).

## 7. Lưu tiến độ, khôi phục, đổi thiết bị

### 7.1. Lưu sau mỗi hiệp (BT-3, BT-5)
Mỗi hiệp xong, thiết bị gửi **kết quả hiệp** kèm mã hiệp do máy sinh, vị trí con trỏ (bài, hiệp), thời gian hoạt động và số thế hệ điều khiển. Gửi lại cùng mã với cùng nội dung → trả lại kết quả cũ. Cùng mã mà nội dung khác → từ chối.

### 7.2. Khôi phục
- Mở app khi còn buổi `IN_PROGRESS` → màn **"Bạn đang tập dở: Buổi 5 · bài 3/6"**.
- **Cùng ngày** (giờ Việt Nam, theo ngày bắt đầu): **Tiếp tục** từ đầu hiệp chưa lưu, hoặc **Kết thúc** ngay.
- **Đã sang ngày khác**: chỉ có **Lưu phần đã tập** (thành Một phần nếu đủ điều kiện, không thì Hủy) hoặc **Hủy**. Không cho tập tiếp, vì buổi tính vào ngày bắt đầu (BT-6).
- Trong lúc còn buổi dở, người tập không bắt đầu buổi mới và không lập lại kế hoạch được (BT-2).

### 7.3. Tiếp tục trên thiết bị khác (D8)
- Mỗi buổi có **một thiết bị điều khiển** và một **số thế hệ điều khiển** (`control_epoch`).
- Thiết bị khác mở buổi thì vào **chế độ xem**: thấy bài và hiệp đã lưu, có nút **Tiếp tục tại đây**.
- Bấm nút → hệ thống tăng thế hệ và giao quyền cho thiết bị mới. Thiết bị mới tiếp tục từ **hiệp chưa lưu gần nhất**.
- Thiết bị cũ ở lần gửi kế tiếp nhận lỗi "Buổi đã chuyển sang thiết bị khác" và chuyển sang chế độ xem. Hiệp nó đang làm dở **không được ghi**. Muốn giữ thì phải lấy lại quyền.
- Đang offline thì không chuyển được (thiết bị mới cần hỏi hệ thống, thiết bị cũ không nhận được thông báo).

## 8. Tập offline (Android)

- **Chuẩn bị trước:** khi có mạng, app tải và lưu sẵn kế hoạch, các buổi sắp tới, set tự tạo và **video của các bài trong đó**. Màn hình báo "Sẵn sàng tập offline: 3 buổi tới".
- **Khi không có mạng:** bắt đầu buổi bằng mã buổi do máy sinh. Mọi thao tác ghi vào **hàng đợi** trên máy theo thứ tự. Chế độ AI vẫn chạy vì AI xử lý trên máy.
- **Khi có mạng lại:** gửi hàng đợi theo thứ tự. Hệ thống áp dụng như lúc online, có chống trùng.
- **Xung đột khi đồng bộ:**

| Tình huống | Xử lý |
| --- | --- |
| Hôm đó đã có buổi kế hoạch khác (tập trên web) | Buổi offline vẫn lưu nhưng **thành buổi thêm** và không đẩy con trỏ. Báo người tập |
| Kế hoạch đã bị thay trong lúc offline | Lưu thành buổi thêm, giữ nội dung đã tập |
| Có buổi khác đang `IN_PROGRESS` trên thiết bị khác | Buổi offline đã kết thúc vẫn được lưu (không vi phạm BT-2 vì nó không còn đang diễn ra) |
| Buổi offline chưa kết thúc | Gửi dần như online. Nếu đụng BT-2 thì hiện màn khôi phục để người tập chọn |

- Web không tập offline. Web vẫn có thể mất mạng giữa buổi. Khi đó web giữ hàng đợi trong phiên trình duyệt và gửi lại, nhưng đóng tab thì mất phần chưa gửi.

## 9. Tổng kết và nhật ký

### 9.1. Màn tổng kết
- Thời lượng hoạt động, số bài, số hiệp, số lần/giây theo từng bài, nhãn nguồn từng hiệp.
- Chất lượng AI dạng **"9/12 lần đạt chuẩn"** cho bài có AI (AI-5).
- **kcal ước tính** = Σ(MET của bài × cân nặng × thời gian thực hiện của bài). Nghỉ không tính. Không có cân nặng thì ẩn. Luôn ghi "ước tính".
- **So sánh lần trước cùng buổi**: cùng buổi mẫu nguồn (với buổi kế hoạch) hoặc cùng set (với set tự tạo), so sánh theo bài cùng biến thể.
- Người tập chọn **cảm nhận Dễ / Vừa / Khó** (bắt buộc với buổi kế hoạch, vì Chức năng 4 dùng), tùy chọn **báo đau** (vị trí: cổ tay, vai, lưng, gối, khác) và **ghi chú**.

### 9.2. Nhật ký
- Danh sách buổi đã kết thúc theo ngày, lọc theo nguồn và trạng thái. Buổi Hủy không hiện mặc định.
- **Sửa** trong 7 ngày: số xác nhận của từng hiệp, cảm nhận, báo đau, ghi chú. Không sửa bài, thời gian hay nguồn.
- Sửa số của hiệp AI chỉ đổi **số xác nhận**. Số máy đếm và đánh giá tư thế giữ nguyên (BT-7, AI-4).
- **Xóa** có xác nhận, xóa mềm. Buổi đã xóa không tính thống kê. Xóa buổi kế hoạch **không lùi con trỏ**. Buổi kế hoạch đó hiển thị "kết quả đã xóa".
- Không tạo buổi bằng tay (A3).

## 10. Quy tắc nghiệp vụ

| Mã | Quy tắc | Nguồn |
| --- | --- | --- |
| BT-1 | Hoàn thành: làm hết các bài chính. Một phần: kết thúc sớm sau ít nhất một hiệp bài chính. Chưa có thì chỉ được Hủy | Đặc tả |
| BT-2 | Mỗi tài khoản tối đa một buổi `IN_PROGRESS`. Mỗi buổi chỉ một thiết bị điều khiển | Đặc tả |
| BT-3 | Lưu tiến độ sau mỗi hiệp | Đặc tả |
| BT-4 | Thời lượng trừ tạm dừng và thời gian app đóng, gồm cả nghỉ | Đặc tả |
| BT-5 | Gửi lại cùng kết quả không tạo bản trùng | Đặc tả |
| BT-6 | Buổi tính vào ngày bắt đầu theo giờ Việt Nam. Tuần bắt đầu thứ Hai | Đặc tả |
| BT-7 | Sửa kết quả AI không xóa số máy đếm gốc | Đặc tả |
| BT-8 | Nội dung buổi được chụp khi bắt đầu, không đổi theo kế hoạch hay thư viện về sau | Đề xuất |
| BT-9 | Chế độ quyết định theo từng bài. Khởi động và giãn cơ luôn Thông thường. Chỉ chuyển AI → Thông thường giữa chừng | Đề xuất |
| BT-10 | Hiệp Thông thường mang nhãn "Theo kế hoạch". Chỉnh số chỉ được giảm, không vượt mục tiêu | Đề xuất |
| BT-11 | Hiệp dở khi tạm dừng, mất quyền điều khiển hoặc thoát app không được tính | Đề xuất |
| BT-12 | Buổi dở cùng ngày thì tiếp tục được. Sang ngày khác chỉ lưu Một phần hoặc Hủy | Đề xuất |
| BT-13 | Chuyển thiết bị tăng thế hệ điều khiển. Ghi với thế hệ cũ bị từ chối | Đề xuất |
| BT-14 | Buổi offline xung đột với buổi kế hoạch khác cùng ngày thì thành buổi thêm | Đề xuất |
| BT-15 | Cảm nhận là bắt buộc với buổi kế hoạch. Báo đau là tùy chọn | Đề xuất |
| BT-16 | Nhật ký sửa trong 7 ngày. Xóa là xóa mềm và không lùi con trỏ kế hoạch | Đề xuất |

## 11. Ví dụ

Lan, kế hoạch Beginner · Giảm mỡ, độ dài Vừa, buổi 5 có: xoay hông, squat ghế 3×10, chống tường 3×8, plank gối 3×20 giây, giãn đùi sau.

1. 19:00 Lan mở **Buổi hôm nay → Bắt đầu** trên điện thoại. Màn Chuẩn bị: khởi động và giãn cơ chạy Thông thường. Squat, chống tường, plank chạy AI.
2. Xoay hông: video và đếm ngược 40 giây, xong tự chuyển.
3. Squat hiệp 1 qua AI (Chức năng 3): 10 lần, 8/10 đạt chuẩn. Lưu hiệp. Nghỉ 45 giây, Lan bấm +15 giây.
4. Xong squat, Lan chuyển chống tường sang Thông thường vì góc đặt máy trong phòng không thuận. Hai hiệp chống tường mang nhãn "Theo kế hoạch".
5. Đang plank hiệp 2 thì có cuộc gọi, Lan bấm **Tạm dừng**, rồi mở web trên laptop. Web hiện "Đang tập dở" ở chế độ xem. Lan bấm **Tiếp tục tại đây**, bật webcam, làm lại plank hiệp 2 từ đầu.
6. Lan bấm **Kết thúc sớm**, bỏ giãn cơ. Tất cả bài chính đã có hiệp nên buổi là **Hoàn thành**. Giãn cơ là bài phụ nên không ảnh hưởng.
7. Tổng kết: 17 phút, kcal ước tính 62, squat 30 lần (24/30 đạt chuẩn). Lan chọn **Khó**, không báo đau.
8. Hệ thống báo Chức năng 1 đẩy con trỏ lên buổi 6, báo Chức năng 4 ghi nhận một buổi "khó".

## 12. Giả định đã áp dụng (có thể đổi)

1. **Hoàn thành không cần giãn cơ:** chỉ xét bài chính (BT-1). Bỏ khởi động/giãn cơ vẫn là Hoàn thành.
2. **Bài chính có ít nhất một hiệp là "đã làm"** khi xét Hoàn thành. Bỏ hẳn một bài chính → Một phần.
3. **Chỉnh số Thông thường chỉ được giảm.** Muốn cho tăng thì nhãn "Theo kế hoạch" không còn nghĩa là đã theo kế hoạch.
4. **Sang ngày khác không cho tập tiếp** buổi dở (BT-12).
5. **Sửa nhật ký trong 7 ngày.** Xóa không lùi con trỏ kế hoạch.
6. **kcal không tính thời gian nghỉ.**
7. **Thiết bị cũ mất hiệp đang làm** khi thiết bị khác giành quyền điều khiển.
