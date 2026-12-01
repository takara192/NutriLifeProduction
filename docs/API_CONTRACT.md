# Hợp đồng API giữa các thành viên

Phiên bản 1 · do thành viên A soạn · **cần B, C, D xác nhận trước khi bắt đầu implement**.

Tài liệu này có hai phần với hai mức chắc chắn khác nhau:

| Phần | Trạng thái |
|---|---|
| §2 – Endpoint **A cung cấp** (`/auth/me`, `/goals/active`) | **Đã chạy và có test.** Đây là hợp đồng thật, chỉ đổi khi cả nhóm đồng ý. |
| §3 – Endpoint **B, C, D cung cấp cho A** (`meal-status`, `workout-status`, `plan-status`) | **Đề xuất, chưa ai implement.** A cần các endpoint này để quyết định có gửi nhắc nhở hay không. Mục §6 liệt kê những điểm cần chốt. |

Danh sách đầy đủ và schema chính xác của phần đã chạy luôn có ở `/docs` (Swagger) và `/openapi.json` khi chạy server.

---

## 1. Quy ước chung

### 1.1 Địa chỉ và xác thực

- Mọi đường dẫn nằm dưới tiền tố **`/api`**. Trong tài liệu này `GET /goals/active` nghĩa là `GET /api/goals/active`.
- Xác thực bằng một trong hai cách:
  - **Mobile:** header `Authorization: Bearer <token>` (token lấy từ `POST /auth/login` với `"client": "mobile"`).
  - **Web:** cookie HttpOnly do server đặt. Với request không phải GET/HEAD/OPTIONS phải thêm header `X-Nutrimate-Client: web`, nếu không server trả 403.
- Thiếu hoặc hết hạn phiên: **401** kèm header `WWW-Authenticate: Bearer`. Client phải quay về màn hình đăng nhập.
- Module viết **trong cùng ứng dụng FastAPI** không cần gọi HTTP: dùng dependency có sẵn trong `back_end/nutrimate/dependencies.py`: `Depends(current)` cho phiên, `Depends(current_user)` cho user. Chỉ dùng `GET /auth/me` khi gọi từ ngoài (app, service riêng).

### 1.2 Định danh

- Mọi `id` là chuỗi **32 ký tự hex thường**, ví dụ `"0123456789abcdef0123456789abcdef"`. Không phải số, không phải UUID có gạch ngang. Coi nó là chuỗi mờ.
- Tên trường tham chiếu luôn là `<thực thể>_id`: `user_id`, `reminder_rule_id`, `draft_id`.

### 1.3 Ngày, giờ và múi giờ

Tất cả theo **ISO 8601**.

| Loại | Định dạng | Ví dụ | Ý nghĩa |
|---|---|---|---|
| Ngày lịch (`date`) | `YYYY-MM-DD` | `2026-12-03` | Ngày **theo giờ địa phương của người dùng**. |
| Thời điểm (instant) | `YYYY-MM-DDTHH:MM:SSZ` | `2026-12-03T23:30:00Z` | **UTC.** Tên trường kết thúc bằng `_at` (`scheduled_at`, `sent_at`, `read_at`). |
| Giờ trong ngày | `HH:MM` 24 giờ | `06:30` | **Giờ địa phương**, dùng cho lịch nhắc (cron, `reminder_times`, `original_time`, `new_time`). |
| Tuần | `YYYY-Www` | `2026-W49` | Tuần ISO 8601, **bắt đầu thứ Hai** và kết thúc Chủ nhật. |

Quy tắc múi giờ:

- **Lưu UTC, hiển thị giờ địa phương.** Mọi thời điểm lưu trong DB và trả qua API là UTC.
- Múi giờ địa phương hiện tại của **mọi** người dùng là `Asia/Ho_Chi_Minh` (UTC+7, không có giờ mùa hè). Giá trị này có trong `GET /auth/me` trường `timezone`; client nên đọc từ đó thay vì viết cứng, để sau này hỗ trợ múi giờ khác không phải đổi hợp đồng.
- Đổi giữa hai dạng: `ngày giờ địa phương = UTC + 7 giờ`. Ví dụ nhắc "06:30 thứ Năm" được lưu là `scheduled_at = 23:30Z` của thứ Tư.
- Tham số `date=` luôn là ngày địa phương. Một bữa ăn ghi lúc `2026-12-03T23:30:00Z` thuộc ngày **`2026-12-04`**, không phải ngày 3. Đừng cắt chuỗi UTC để lấy ngày.
- Khi so sánh thời điểm, hãy parse ISO 8601 rồi so, đừng so chuỗi: một số trường cũ của phiên đăng nhập (`created`, `last_seen`) đang trả `+00:00` thay vì `Z`. Hai dạng là cùng một thời điểm.

### 1.4 Tên trường và kiểu dữ liệu

- JSON, UTF-8, tên trường **`snake_case`**.
- Thời điểm kết thúc `_at`; ngày kết thúc `_date`; giờ trong ngày kết thúc `_time`.
- Số lượng đơn vị đi kèm tên: `height_cm`, `weight_kg`, `protein_g`, `calories_target`.
- Trường không có giá trị trả **`null`** (không bỏ trường). Danh sách rỗng là `[]`, không phải `null`.
- Boolean là `true`/`false` thật, không dùng `0/1` hay chuỗi.
- Thứ trong tuần dùng mã: `mon`, `tue`, `wed`, `thu`, `fri`, `sat`, `sun`.

### 1.5 Mã trạng thái

| Mã | Dùng khi |
|---|---|
| 200 | Đọc hoặc cập nhật thành công, có nội dung trả về. |
| 201 | Tạo mới thành công. |
| 202 | Đã tiếp nhận, không tiết lộ kết quả (đăng ký, yêu cầu đặt lại mật khẩu). |
| 204 | Thành công, không có nội dung. |
| 400 | Yêu cầu hợp lệ về cú pháp nhưng sai nghiệp vụ (mã hết hạn, ngày đã qua…). |
| 401 | Chưa đăng nhập hoặc phiên hết hạn. |
| 403 | Đã đăng nhập nhưng không có quyền với tài nguyên này. Không kèm chi tiết. |
| 404 | Không tìm thấy, **hoặc** tài nguyên thuộc người khác (hai trường hợp trông giống nhau để không dò được id). |
| 409 | Xung đột dữ liệu (vừa bị thay đổi, trùng). |
| 422 | Dữ liệu gửi lên không qua kiểm tra: thiếu trường, sai kiểu, sai định dạng ngày. |
| 429 | Gọi quá nhiều (một số endpoint giới hạn 8 lần/phút/IP). |
| 500 / 503 | Lỗi máy chủ / cơ sở dữ liệu tạm thời không phản hồi. |

Lỗi nghiệp vụ **không** dùng 200 kèm cờ `error`. Ngoại lệ duy nhất là luồng AI, nơi `status` trong body là một phần của kết quả bình thường (xem tài liệu riêng của luồng đó).

### 1.6 Định dạng lỗi

Mọi lỗi đều có cùng một hình dạng:

```json
{
  "code": 422,
  "message": "Kiểm tra lại các trường đã nhập",
  "field_errors": [{"field": "date", "message": "Input should be a valid date"}],
  "request_id": "5f0c1c9e2b7d4c3aa1d6f9a0b8e7c2d1"
}
```

- `message`: tiếng Việt, hiển thị được cho người dùng.
- `field_errors`: rỗng `[]` trừ lỗi 422.
- `request_id`: có cả trong header `X-Request-Id`. Khi báo lỗi cho nhau hãy gửi kèm mã này.

---

## 2. Endpoint A cung cấp (đã chạy)

### 2.1 `GET /auth/me`

Trả danh tính người dùng hiện tại. Dành cho B, C, D khi cần biết "ai đang gọi".

- **Xác thực:** bắt buộc.
- **Phản hồi 200:**

```json
{
  "id": "0123456789abcdef0123456789abcdef",
  "email": "a@example.com",
  "created": "2026-11-30T08:27:02+00:00",
  "timezone": "Asia/Ho_Chi_Minh"
}
```

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `id` | string | Dùng làm `user_id` ở mọi nơi khác. |
| `email` | string | Đã chuẩn hoá chữ thường. |
| `created` | string | Thời điểm tạo tài khoản (UTC, ISO 8601). |
| `timezone` | string | Tên múi giờ IANA dùng để hiểu mọi `date` và `HH:MM`. |

- **Lỗi:** 401 nếu chưa đăng nhập. Không bao giờ trả mật khẩu hay băm mật khẩu.

### 2.2 `GET /goals/active?date=YYYY-MM-DD`

Mục tiêu dinh dưỡng đang áp dụng cho một ngày. Dành cho C, D khi tính báo cáo.

- **Xác thực:** bắt buộc. Trả mục tiêu **của người đang đăng nhập**.
- **Tham số:** `date` (bắt buộc), ngày địa phương.
- **Quy tắc chọn bản:** bản có **`effective_date` lớn nhất mà vẫn `<= date`**. Không phải bản tạo gần nhất. Mục tiêu nhập sau nhưng ghi lùi ngày không làm đổi các ngày khác; mục tiêu đặt cho tương lai chưa áp dụng cho đến ngày đó; và nếu không có bản mới hơn thì bản cuối cùng áp dụng mãi.
- **Phản hồi 200:**

```json
{
  "id": "9f2c0b1d7e3a4c58b6a1d0e4f7c93a21",
  "effective_date": "2026-03-01",
  "calories_target": 1800,
  "protein_g": 150.5,
  "carbs_g": null,
  "fat_g": 60.0
}
```

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `effective_date` | string (ngày) | Ngày bản này bắt đầu áp dụng. **Không** phải `date` đã hỏi. |
| `calories_target` | integer | 1–20000. Luôn có. |
| `protein_g`, `carbs_g`, `fat_g` | number hoặc `null` | `null` nghĩa là người dùng không đặt mục tiêu. Đừng coi `null` là 0. |

- **Lỗi:** 404 nếu chưa có mục tiêu nào có `effective_date <= date` (ví dụ ngày trước khi người dùng đặt mục tiêu đầu tiên). Khi đó báo cáo nên hiển thị "chưa đặt mục tiêu", không phải lỗi. 422 nếu thiếu `date` hoặc sai định dạng. 401 nếu chưa đăng nhập.
- Một ngày có đúng một bản: đặt hai lần cho cùng `effective_date` thì bản sau **thay thế** bản trước.

Các endpoint khác của A đã có (không nằm trong cam kết với B, C, D nhưng có thể hữu ích): `GET /goals/history`, `POST /goals`, `GET`/`PUT /profile`, `/reminders…`, `/notifications…`, `/auth/…`.

---

## 3. Endpoint B, C, D cung cấp cho A (đề xuất)

A cần biết người dùng đã làm việc mà nhắc nhở đang nhắc hay chưa, **trước khi gửi nhắc**. Nếu đã làm rồi thì không gửi.

| Endpoint | Người cung cấp | Nhắc nhở của A dùng nó | Loại nhắc (`type`) |
|---|---|---|---|
| `GET /users/{id}/meal-status?date=` | B | "Ghi bữa ăn" | `meal_log` |
| `GET /users/{id}/workout-status?date=` | D | "Tập luyện" | `workout` |
| `GET /users/{id}/plan-status?week=` | C | "Lập thực đơn" | `meal_plan` |

> Cách gán B, C, D ở đây lấy theo bảng phân công của nhóm. Nếu sai, chỉ cần đổi người cung cấp, hợp đồng không đổi.

### 3.1 Quy tắc chung của ba endpoint

- `{id}` là `user_id` (§1.2). **A chỉ hỏi trạng thái của chính người có nhắc nhở**, và chỉ đọc, không ghi.
- **Chỉ trả thông tin tối thiểu để quyết định.** A không cần nội dung bữa ăn, bài tập hay thực đơn, chỉ cần có hay chưa và có bao nhiêu.
- **Quyền truy cập** (cần chốt ở §6): người dùng chỉ được đọc trạng thái **của chính mình**. Gọi với `{id}` của người khác thì **403** (không kèm chi tiết). Lời gọi của scheduler của A dùng thông tin xác thực nội bộ, không phải token của người dùng.
- Định dạng ngày, giờ, lỗi theo §1.
- **Mọi trạng thái là "tính đến thời điểm gọi"**, không phải bản chụp tại giờ nhắc.

### 3.2 `GET /users/{id}/meal-status?date=YYYY-MM-DD`

Người dùng đã ghi bữa ăn nào trong ngày chưa.

```json
{
  "user_id": "0123456789abcdef0123456789abcdef",
  "date": "2026-12-03",
  "logged": true,
  "count": 2,
  "meals": [
    {"meal_type": "breakfast", "logged_at": "2026-12-03T00:40:00Z"},
    {"meal_type": "lunch", "logged_at": "2026-12-03T05:15:00Z"}
  ]
}
```

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `date` | string (ngày) | Nhắc lại ngày đã hỏi (ngày địa phương). |
| `logged` | boolean | `true` nếu `count > 0`. |
| `count` | integer | Số bữa đã ghi trong ngày. |
| `meals[].meal_type` | string | Đề xuất: `breakfast`, `lunch`, `dinner`, `snack`. **B chốt danh sách.** |
| `meals[].logged_at` | string (thời điểm UTC) | Lúc bữa ăn được **ghi** vào app. Nếu B có thêm "giờ ăn" thì dùng tên khác, ví dụ `eaten_at`, để không nhầm. |

Vì lịch nhắc của A **không có loại bữa** (một nhắc `meal_log` lúc 12:00 không nói là bữa trưa), A sẽ quyết định bằng `meals[]`. Hai cách tuỳ B chọn: (a) A coi "có bất kỳ bữa nào trong ngày" là đã làm; (b) A so `meal_type` hoặc giờ với giờ nhắc. Xem §6 câu 3.

### 3.3 `GET /users/{id}/workout-status?date=YYYY-MM-DD`

Người dùng đã lưu buổi tập nào trong ngày chưa.

```json
{
  "user_id": "0123456789abcdef0123456789abcdef",
  "date": "2026-12-03",
  "saved": true,
  "count": 1
}
```

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `saved` | boolean | `true` nếu `count > 0`. |
| `count` | integer | Số buổi tập đã lưu thuộc ngày đó (theo ngày địa phương). |

### 3.4 `GET /users/{id}/plan-status?week=YYYY-Www`

Người dùng đã lập thực đơn cho tuần đó chưa.

```json
{
  "user_id": "0123456789abcdef0123456789abcdef",
  "week": "2026-W49",
  "planned": true,
  "days_planned": 5
}
```

| Trường | Kiểu | Ghi chú |
|---|---|---|
| `week` | string | Tuần ISO 8601 (§1.3), thứ Hai đến Chủ nhật, theo giờ địa phương. |
| `planned` | boolean | `true` nếu `days_planned > 0`. |
| `days_planned` | integer 0–7 | Số ngày trong tuần đã có thực đơn. |

A đổi ngày của lần nhắc sang tuần bằng lịch ISO (`date.isocalendar()` trong Python). Ví dụ lần nhắc ngày `2026-12-03` hỏi `week=2026-W49`. **Tuần ISO có thể khác năm lịch** (ngày `2027-01-01` thuộc `2026-W53`), nên `week` phải có năm ISO chứ không phải năm của ngày.

### 3.5 Lỗi của ba endpoint

| Mã | Khi nào |
|---|---|
| 401 | Chưa xác thực. |
| 403 | Gọi trạng thái của người khác. |
| 404 | `{id}` không tồn tại. Chỉ xảy ra với lời gọi nội bộ; với token người dùng, `{id}` khác chính mình luôn là 403 để không tiết lộ tài khoản có tồn tại hay không. |
| 422 | Thiếu hoặc sai định dạng `date` / `week` (ví dụ `week=2026-49`). |

---

## 4. Cách A dùng các endpoint này

> Phần này mô tả hành vi A **sẽ** cài đặt khi B, C, D có endpoint. Hiện A mới có cơ chế móc (xem cuối mục); chưa có đoạn mã nào gọi HTTP tới B, C, D.

- Scheduler của A chạy mỗi phút. Với mỗi nhắc đến hạn, A hỏi trạng thái tương ứng (§3). Nếu đã làm rồi thì **không** tạo thông báo và không gửi push; nếu chưa thì gửi.
- **Khi hàm kiểm tra lỗi: hoãn và thử lại trong cửa sổ 5 phút.** Scheduler không coi lỗi đọc trạng thái là chưa hoàn thành. Adapter tích hợp phải giới hạn thời gian truy vấn; sau cửa sổ này không gửi nhắc cũ. Lỗi kiểm tra được ghi vào log máy chủ.
- A không lưu kết quả. Một nhắc có thể bị hỏi **lặp lại mỗi phút trong tối đa 5 phút** quanh giờ đến hạn (A bù cho trường hợp server tạm dừng), cho đến khi nó được gửi hoặc bị bỏ qua. Vì vậy các endpoint này phải **nhanh và rẻ**: một truy vấn đếm theo `user_id` + ngày, có chỉ mục.
- Một nhắc đã gửi thì **không** bị thu hồi nếu người dùng ghi bữa ngay sau đó.
- Phía A, điểm gắn là `conditions.register(kind, ham_kiem_tra)` trong `back_end/nutrimate/conditions.py`. Nếu B, C, D nằm cùng ứng dụng thì có thể đăng ký thẳng một hàm Python đọc dữ liệu của mình thay vì gọi HTTP; hàm nhận `(db, user_id, due_local)` và trả `True` nếu đã làm. Cho tới khi có hàm nào được đăng ký, **mọi nhắc đều được gửi**. Hợp đồng dữ liệu ở §3 vẫn là chuẩn để hai bên hiểu giống nhau.

## Bổ sung Module A 1.1

- Web dùng `POST /setup-drafts`, `GET /setup-drafts`, `GET /setup-drafts/{id}`, `PATCH /setup-drafts/{id}` và `POST /setup-drafts/{id}/confirm`. Tất cả thuộc `/api` và chỉ đọc/sửa nháp của tài khoản hiện tại.
- Tạo nháp với `{ "text": "..." }`; chuỗi rỗng mở luồng thủ công. Kết quả có `id`, `revision`, `ai_status`, `schedule`, `missing_fields`, `question`, `expires_at`. Bản nháp sống 24 giờ. Phản hồi AI chưa tạo mục tiêu hay lịch đang chạy.
- Sửa nháp gửi `revision` hiện tại và `answer` (trả lời câu làm rõ), hoặc `goal` theo schema GoalData, `schedule` gồm `sessions_per_week`, `free_days`, `reminder_times`. Mỗi lần sửa thành công tăng revision. Sai phiên bản trả 409; hết hạn trả 410. Ngày “tuần sau” được tính bằng lịch Việt Nam và đưa lên xem trước.
- Xác nhận gửi `{ "revision": 2 }`. Ghi mục tiêu, lịch và trạng thái nháp trong cùng giao dịch. Gửi lại cùng phiên bản trả đúng kết quả đã lưu; không tạo bản ghi lần hai. Xác nhận khác phiên bản trả 409.
- Lịch tập được chia khoảng ngày `[active_from, active_until)`. Phiên bản tương lai giữ lịch trước đó cho tới ngày hiệu lực. Lịch không có `active_until` chạy không giới hạn ngày kết thúc. Số ngày nhân số giờ nhắc phải bằng số buổi tập; có thể để giờ rỗng để tắt nhắc.
- `GET /goals?at=YYYY-MM-DD` tương đương `GET /goals/active?date=YYYY-MM-DD`.
- `PATCH /reminders/{id}` sửa một phần; `PUT` thay thế toàn bộ. Danh sách lịch trả thêm `active_from`, `active_until`.
- `GET /reminders/occurrences?from=...&to=...` trả cả ba loại nhắc. Ngoại lệ thuộc đúng tài khoản và lịch nguồn. Khi nhiều lịch cùng giờ, thao tác dời phải dùng endpoint theo mã lịch cụ thể.
- Push dùng bảng `pushdeliveries` theo thông báo và token. Cùng một giao dịch tạo mục hộp thư và việc gửi. Lease 45 giây cho phép khôi phục sau khi worker dừng; `sent_at` chỉ ghi sau khi giao xong cho nhà cung cấp (hoặc inbox-only). Ticket tạm lỗi được thử lại; token không còn đăng ký bị loại. Mạng đứt sau khi nhà cung cấp nhận có thể giao lại, nên app dùng `notification_id` để chống mở trùng. `sent_at` không có nghĩa là người dùng đã nhận hoặc đã đọc.
- Khi chỉ chạy A, B/C/D chưa có dữ liệu để kiểm tra việc hoàn thành hoặc mở màn nhật ký/thực đơn/buổi tập. Hook kiểm tra và mã loại thông báo là điểm tích hợp; không tạo dữ liệu giả của B/C/D trong bản A.

---

## 5. Thay đổi hợp đồng

- Thêm trường mới vào phản hồi **không** phá hợp đồng: người đọc phải bỏ qua trường lạ.
- Đổi tên, đổi kiểu, bỏ trường, hoặc đổi ý nghĩa là **thay đổi phá vỡ**: báo cả nhóm trước, tăng phiên bản ở đầu tài liệu này.
- Mọi lỗi và mã trạng thái đổi cũng tính là thay đổi phá vỡ.

---

## 6. Cần chốt trước khi implement

| # | Câu hỏi | Ai trả lời | Đề xuất mặc định |
|---|---|---|---|
| 1 | A xác thực với B/C/D thế nào khi gọi `…-status`? Token nội bộ chung, hay gọi hàm Python trực tiếp (cùng ứng dụng)? | Cả nhóm | Cùng ứng dụng: gọi hàm. Nếu tách service: một token nội bộ trong biến môi trường, không dùng token người dùng. |
| 2 | Bảng phân công B/C/D ở §3 có đúng không (ai cung cấp endpoint nào)? | B, C, D | Theo bảng trên. |
| 3 | `meal-status`: một nhắc `meal_log` được coi là "đã làm" khi có **bất kỳ** bữa nào trong ngày, hay phải đúng loại bữa/đúng khung giờ? | B cùng A | Bất kỳ bữa nào trong ngày (đơn giản, ít nhắc thừa nhất). |
| 4 | `meal_type` gồm những giá trị nào? | B | `breakfast`, `lunch`, `dinner`, `snack`. |
| 5 | Ngày của bữa ăn, buổi tập tính theo giờ **ghi** hay giờ **ăn/tập** do người dùng chọn? | B, D | Theo giờ người dùng chọn nếu có, tính theo ngày địa phương. |
| 6 | Tuần ISO bắt đầu thứ Hai (§1.3). C có dùng cùng quy ước cho thực đơn tuần không? | C | Có. |
| 7 | Múi giờ: có cần hỗ trợ người dùng ngoài UTC+7 không? Nếu có thì cần cột múi giờ theo người dùng, và mọi `date` sẽ hiểu theo múi giờ đó. | Cả nhóm | Chưa cần; giữ `Asia/Ho_Chi_Minh` cho mọi người. |
| 8 | Có cần phân trang cho các endpoint danh sách của B, C, D không? A đang dùng `page`, `page_size` (tối đa 100) và trả `{"items": [], "page", "page_size", "total"}`. | B, C, D | Dùng đúng dạng đó cho mọi danh sách có thể dài. |
