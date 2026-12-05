# Chức năng 1 — Nghiệp vụ chi tiết

Ngày chốt: 05/12/2026. Người dùng đồng ý P1–P7. Thiết kế bám lớp mẫu đã có ở Bước 1 (`workout_programs / versions / weeks / sessions / items`, migration 009).

## 1. Bài toán

Người mới không biết **tập gì, bao nhiêu, ngày nào**. Chức năng 1 nhận vài lựa chọn đơn giản và trả về **kế hoạch cá nhân**: một dãy buổi có thứ tự, mỗi buổi có bài, biến thể, số hiệp, mục tiêu lần/giây, nghỉ; dãy được đặt lên lịch tuần.

| Đầu vào | Đầu ra |
| --- | --- |
| Mốc, mục tiêu, số buổi/tuần, ngày tập, giờ nhắc, độ dài buổi, cân nặng (nếu A thiếu) | Hồ sơ tập, kế hoạch cá nhân, lịch tuần, "Buổi hôm nay" |

Chức năng 2 đọc kế hoạch để chạy buổi tập; chức năng 4 đọc kế hoạch và kết quả để thống kê, điều chỉnh, gợi ý mốc.

## 2. Chức năng con

| Mã | Chức năng con | Tác nhân |
| --- | --- | --- |
| UC1.1 | Thiết lập hồ sơ tập | Người tập |
| UC1.2 | Nhận đề xuất chương trình | Người tập (hệ thống tính) |
| UC1.3 | Xem trước và tùy chỉnh kế hoạch | Người tập |
| UC1.4 | Xem lịch tuần và "Buổi hôm nay" | Người tập |
| UC1.5 | Quản lí set tập tự tạo | Người tập |
| UC1.6 | Lập lại kế hoạch (đổi mốc/mục tiêu/lịch/độ dài) | Người tập |

Tác nhân phụ: **Hệ thống A** (phiên đăng nhập, cân nặng, mục tiêu sức khỏe, nhắc lịch). Kịch bản chi tiết từng use case ở [02_Use_case.md](02_Use_case.md).

## 3. Sinh kế hoạch từ chương trình mẫu

Chương trình mẫu (Bước 1) có **4 tuần**, mỗi tuần có hai nhánh buổi:
- `FULL_BODY`: tối đa 3 buổi/tuần (toàn thân).
- `SPLIT`: tối đa 5 buổi/tuần (luân phiên trên/dưới).
- Tuần 4 có một buổi `ASSESSMENT` (kiểm tra) dùng chung.

Mỗi buổi mẫu có hai danh sách bài: `FULL` và `SHORT`.

**Thuật toán (luật, không dùng AI ngôn ngữ):**

```
Vào: mốc L, mục tiêu G, số buổi/tuần N, độ dài D
1. program  = chương trình (L, G); version = current_version
   Nếu chương trình đang "Tạm dừng gán mới" (QL-5) → báo lỗi, không tạo kế hoạch
2. track    = N ≤ 3 ? FULL_BODY : SPLIT
3. Với tuần w = 1..4:
       lấy buổi position 1..N của nhánh track trong tuần w
       nếu w = 4: thay buổi cuối cùng bằng buổi ASSESSMENT
4. Đánh số liên tục seq_no = 1..4N  → dãy buổi của kế hoạch
5. Sao chép cả danh sách FULL và SHORT của từng buổi vào kế hoạch (bản chụp)
6. Sinh câu giải thích từ mẫu câu
```

| N | Nhánh | Tổng buổi | Đi hết dãy mất khoảng |
| --- | --- | --- | --- |
| 2 | FULL_BODY | 8 | 4 tuần |
| 3 | FULL_BODY | 12 | 4 tuần |
| 4 | SPLIT | 16 | 4 tuần |
| 5 | SPLIT | 20 | 4 tuần |

Thời gian thực tế dài hơn nếu người tập bỏ buổi, vì kế hoạch **chạy theo thứ tự buổi** (P1).

### Độ dài buổi (P6)
| Độ dài | Danh sách dùng khi tập |
| --- | --- |
| Ngắn (~10 phút) | `SHORT` |
| Vừa | `FULL` |
| Dài | `FULL`, cộng thêm 1 hiệp cho mỗi bài **chính** (tối đa 10 hiệp) |

Buổi kiểm tra **luôn dùng `FULL`**, không phụ thuộc độ dài (QL-6). Đổi độ dài **không tạo lại kế hoạch**: kế hoạch lưu sẵn cả `FULL` và `SHORT`, còn "Dài" được tính khi bắt đầu buổi.

### Kiểm tra giữa kỳ (P7)
Áp dụng cho chương trình mẫu **từ 6 tuần trở lên**. Lớp mẫu hiện cố định 4 tuần (`week_no` 1–4), nên **chưa phát sinh**. Kế hoạch vẫn có cột phân loại buổi kiểm tra (`MID` / `FINAL`) để khi mở rộng số tuần thì không phải đổi cấu trúc. Ngưỡng tính theo **số tuần của chương trình mẫu**, không theo số buổi, vì 20 buổi ở 5 buổi/tuần vẫn chỉ là 4 tuần.

## 4. Tùy chỉnh kế hoạch

| Thao tác | Quy tắc |
| --- | --- |
| Đổi biến thể | Trong cùng bài |
| Đổi bài | Chỉ bài **cùng nhóm** (WARMUP/MAIN/COOLDOWN), bài và biến thể còn hoạt động |
| Sửa số hiệp/mục tiêu/nghỉ | 1–10 hiệp; 1–100 lần hoặc 5–300 giây; nghỉ 0–300 giây |
| Thêm/xóa/đổi thứ tự bài | Mỗi buổi còn ít nhất 1 bài MAIN; giữ thứ tự khởi động → chính → giãn cơ |
| Phạm vi | **Chỉ buổi này** hoặc **Tất cả buổi còn lại có bài này** (P2). "Buổi còn lại" = buổi PENDING, không phải buổi kiểm tra |
| Buổi kiểm tra | Không sửa được (KH-2) |
| Buổi đã tập | Không sửa được |
| Khôi phục | "Khôi phục theo đề xuất" cho một buổi hoặc cả kế hoạch, lấy lại từ bản chụp gốc lúc tạo |

**Áp lên FULL và SHORT:** đổi bài/biến thể áp dụng cho bài tương ứng ở cả hai danh sách. Số hiệp/mục tiêu/nghỉ sửa trên danh sách người tập đang xem.

## 5. Lịch và con trỏ

- Kế hoạch có **con trỏ `next_seq_no`**. Lịch tuần **không lưu**; hệ thống tính bằng cách đặt các buổi từ con trỏ lần lượt lên các ngày tập sắp tới, cộng thêm các set tự tạo đã xếp ngày.
- **Buổi hôm nay**: hôm nay là ngày tập → buổi `next_seq_no`; không phải → "Hôm nay nghỉ" kèm nút **Tập sớm buổi kế tiếp**. Đã có một buổi kế hoạch kết thúc trong ngày → không mở thêm (KH-4).
- Buổi kết thúc **Hoàn thành** hoặc **Một phần** → đánh dấu buổi và tăng con trỏ (P3). **Hủy** → không đổi.
- Hết dãy (buổi kiểm tra cuối xong) → kế hoạch `COMPLETED`. Chức năng 4 quyết định gợi ý lên mốc.

## 6. Set tập tự tạo

- Soạn từ thư viện hoặc sao chép từ một buổi của kế hoạch. Cấu hình giống một buổi (cùng giới hạn ở mục 4).
- Dùng để **tập ngay** hoặc **xếp vào ngày** (một set có thể xếp nhiều ngày).
- Là **buổi thêm** (P4): vào nhật ký và thống kê chung, **không đẩy con trỏ**, không tính tiến độ chương trình.
- Xóa set: xóa mềm; các buổi đã tập bằng set vẫn giữ tham chiếu.

## 7. Lập lại kế hoạch

| Thay đổi | Ảnh hưởng |
| --- | --- |
| Ngày tập, giờ nhắc | Giữ kế hoạch, lịch tự tính lại |
| Độ dài buổi | Giữ kế hoạch |
| Số buổi/tuần | Cùng nhánh (2↔3 hoặc 4↔5): giữ kế hoạch, lịch tính lại. **Đổi nhánh** (≤3 ↔ ≥4): tạo kế hoạch mới vì dãy buổi khác hẳn; hỏi người tập trước |
| Mốc hoặc mục tiêu | Tạo kế hoạch mới từ buổi 1; kế hoạch cũ → `REPLACED`, vẫn xem được |

Đang có buổi tập dở (chức năng 2) thì không cho lập lại kế hoạch tới khi buổi đó kết thúc hoặc hủy.

## 8. Quy tắc nghiệp vụ

| Mã | Quy tắc |
| --- | --- |
| KH-1 | Mỗi người tập tối đa **một kế hoạch ACTIVE** |
| KH-2 | Buổi kiểm tra không sửa được |
| KH-3 | Tiến độ chương trình tính theo số buổi kế hoạch đã qua; gợi ý lên mốc chỉ dựa vào buổi kiểm tra |
| KH-4 | Tối đa một buổi kế hoạch mỗi ngày; được tập sớm buổi kế tiếp |
| KH-5 | Kế hoạch lưu bản chụp, không đổi theo chương trình mẫu sau này |
| KH-6 | Số ngày tập chọn = số buổi/tuần. Beginner 2–4, Medium/Advanced 2–5. Hai ngày liền nhau → cảnh báo, không chặn |
| KH-7 | Sửa bài có phạm vi "Chỉ buổi này" / "Tất cả buổi còn lại" |
| KH-8 | Buổi Hoàn thành hoặc Một phần đẩy con trỏ; Hủy thì không |
| KH-9 | Set tự tạo là buổi thêm, không đẩy con trỏ |
| KH-10 | Độ dài buổi 3 mức; buổi kiểm tra luôn FULL |
| KH-11 | Kiểm tra giữa kỳ cho chương trình mẫu ≥ 6 tuần (chưa phát sinh với mẫu 4 tuần) |
| KH-12 | Chương trình đang "Tạm dừng gán mới" thì không tạo kế hoạch mới; kế hoạch đã gán không bị ảnh hưởng |
| KH-13 | Lưu ý sức khỏe phải được xác nhận trước khi tạo kế hoạch đầu tiên |
| KH-14 | Sửa kế hoạch kiểm tra `version`; bản cũ hơn bị từ chối (Android và web sửa cùng lúc) |

## 9. Ví dụ

Lan: Beginner, Giảm mỡ, 3 buổi/tuần (T2/T4/T6), 19:00, độ dài Vừa, A chưa có cân nặng.

1. Xác nhận lưu ý → chọn các mục → nhập 55 kg.
2. Hệ thống chọn *Beginner · Giảm mỡ* phiên bản hiện hành, nhánh FULL_BODY, 12 buổi, buổi 12 là kiểm tra. Lời giải thích: *"Bạn chọn Beginner – Giảm mỡ, 3 buổi/tuần: 12 buổi toàn thân, nghỉ ngắn, kết thúc bằng buổi kiểm tra."*
3. Đau cổ tay → đổi chống gối → chống tường, phạm vi "Tất cả buổi còn lại". Buổi 12 (kiểm tra) giữ nguyên.
4. Chấp nhận → kế hoạch ACTIVE, `next_seq_no = 1`. Lịch: T2 buổi 1, T4 buổi 2, T6 buổi 3.
5. Bỏ T4. Thứ 6 "Buổi hôm nay" là **buổi 2**.
6. Chủ nhật tạo set "Bụng 10 phút", tập ngay → vào nhật ký; con trỏ vẫn ở buổi 3.
7. Đổi sang 4 buổi/tuần → đổi nhánh → hệ thống hỏi và tạo kế hoạch mới 16 buổi; kế hoạch cũ `REPLACED`.

## 10. Giả định đã áp dụng (có thể đổi)

1. "Dài" = FULL + 1 hiệp cho bài chính (lớp mẫu chỉ có FULL/SHORT).
2. Đổi bài/biến thể áp lên cả FULL và SHORT; số liệu sửa theo danh sách đang xem.
3. Đổi số buổi/tuần khác nhánh thì tạo kế hoạch mới.
4. Kiểm tra giữa kỳ đo theo số tuần chương trình mẫu. Muốn có chương trình dài hơn 4 tuần phải nới ràng buộc `week_no BETWEEN 1 AND 4` của Bước 1.
