# Vận động — Hiện thực và kiểm thử các chức năng 2–4

Cập nhật ngày 05/12/2026. Màn hình Vận động dùng cùng tài khoản A và cùng MySQL trên web và Android. Tài liệu use case và thiết kế trong từng thư mục mô tả nghiệp vụ. Tệp này đối chiếu với phần đã chạy và ghi rõ các điều kiện nghiệm thu còn lại.

## 1. Nghiệp vụ

| Luồng | Hành vi |
| --- | --- |
| Tập theo kế hoạch | Chỉ mở buổi đang ở con trỏ, kể cả ngày nghỉ. Hoàn thành hoặc Một phần đẩy con trỏ một lần, theo ngày bắt đầu giờ Việt Nam. Hủy giữ nguyên con trỏ. |
| Set tự tạo, tập tự do và kiểm tra lại | Dùng chung bộ chạy và nhật ký. Set và tập tự do không thay đổi kế hoạch. Kiểm tra lại chỉ mở khi đủ điều kiện và dùng kết quả đo để xét gợi ý. |
| Điều khiển | Một buổi đang dở mỗi tài khoản. Đổi thiết bị tăng thế hệ điều khiển. Thiết bị cũ nhận lỗi khi gửi, tải lại và hiển thị tiến độ đã lưu. Mở lại cùng ngày vào đầu lượt chưa lưu. Sang ngày mới chỉ lưu phần đã tập hoặc hủy. |
| Thông thường | Video, giới thiệu, 3–2–1, nhịp lần hoặc giây, nghỉ và cộng tối đa 60 giây. Kết quả mang nhãn Theo kế hoạch. Số xác nhận có thể giảm trong thời gian nghỉ. |
| AI | Chọn cho từng bài. Tám nhóm bài chính có 20 biến thể đăng ký. Khởi động và giãn cơ chạy Thông thường. Android dùng CameraX và MediaPipe, web dùng MediaPipe trên trình duyệt. Bộ luật phân tích dùng chung. |
| Offline Android | Tải tối đa ba buổi kế hoạch sắp tới và tối đa 20 set cùng clip. Có thể mở từ gói đã tải khi mất mạng. Mỗi lệnh đưa vào hàng đợi trên thiết bị. Đồng bộ theo thứ tự, dùng lại đúng mã và nội dung khi thử lại. Kế hoạch bị thay, buổi đã qua hoặc đã tập buổi kế hoạch khác cùng ngày thì lưu thành buổi thêm. |
| Thống kê | Chỉ đọc buổi Hoàn thành/Một phần còn trong nhật ký. Tổng số theo bài và biến thể dùng số xác nhận. Chất lượng tư thế và bài kiểm tra dùng bản ghi AI. Thời lượng và các ngày tập dùng cho tiến độ tuần. |
| Điều chỉnh | Báo đau giảm ngay, hai buổi khó liên tiếp giảm, hai buổi dễ và đạt đủ tăng. Điều chỉnh các buổi thường đang chờ. Hoàn tác kiểm tra lại dòng hiện tại và bỏ qua hiệp đã mở/chỉnh. |
| Mốc | So chỉ tiêu với hiệp AI tốt nhất theo bài, biến thể và đơn vị. Mốc thay đổi qua luồng xác nhận kế hoạch. |
| Tích hợp | Màn Hôm nay có thông tin buổi và tiến độ tuần. Dịch vụ lịch nhắc A nhận quy tắc từ cài đặt kế hoạch. API kcal trả ước tính theo ngày cho chủ dữ liệu; màn ăn uống vẫn dùng dữ liệu của phân hệ dinh dưỡng. Admin xem tổng hợp và ẩn số chi tiết khi dưới ba người. |

## 2. Cơ sở dữ liệu

| Bảng | Vai trò và ràng buộc |
| --- | --- |
| `workout_runs` | Chủ, nguồn, ngày bắt đầu Việt Nam, trạng thái, thiết bị, thế hệ điều khiển, revision, thời gian hoạt động, cân nặng, snapshot và trạng thái. Chỉ mục unique trên chủ của buổi đang diễn ra. Kết quả gồm số xác nhận, thời gian hiệp và phân tích AI nếu có. Xóa mềm qua `deleted_at`. |
| `workout_run_commands` | Khóa chính (buổi, mã lệnh). Băm payload để nhận biết gửi lại đúng nội dung. |
| `workout_adjustments` | Một thay đổi mỗi buổi kích hoạt, lưu giá trị từng mục trước và sau, thời điểm hoàn tác. |
| `workout_week_targets` | Mục tiêu tuần theo (chủ, thứ Hai); sửa hồ sơ giữa tuần áp dụng sang tuần sau. |
| `workout_plan_reminders` | Ánh xạ người dùng sang quy tắc lịch nhắc thuộc A. |
| `workout_offline_preparations` | Snapshot gói đã chuẩn bị, chủ, thiết bị, thời điểm, mã buổi đã gửi và hash gói để chống trùng. |

`workout_plan_sessions.workout_id` định danh buổi thực tế của kế hoạch. Service ghi trạng thái buổi, cập nhật con trỏ và điều chỉnh trong cùng giao dịch khóa theo người dùng. Phân tích từng lần được đóng gói trong JSON của kết quả hiệp, theo đúng thứ tự snapshot; hai lớp dữ liệu này có phiên bản và được xác thực trước khi cập nhật. Thiết kế này dùng các bảng kết hợp JSON trong một giao dịch. Các ERD nghiệp vụ mô tả thực thể logic chi tiết hơn.

```mermaid
erDiagram
    WORKOUT_PLANS ||--o{ WORKOUT_PLAN_SESSIONS : "chứa"
    WORKOUT_PLAN_SESSIONS o|--o{ WORKOUT_RUNS : "nguồn kế hoạch hoặc kiểm tra lại"
    WORKOUT_RUNS ||--o{ WORKOUT_RUN_COMMANDS : "nhận lệnh"
    WORKOUT_RUNS ||--o| WORKOUT_ADJUSTMENTS : "kích hoạt"
    WORKOUT_OFFLINE_PREPARATIONS o|--o| WORKOUT_RUNS : "gói đồng bộ"
    WORKOUT_PLAN_REMINDERS }o--|| REMINDERRULES : "dùng lịch nhắc A"
```

## 3. Kiến trúc và thiết kế động

- `backend/workout/src/execution` giữ route, kiểm tra đầu vào, giao dịch thực thi, quy tắc xác định kết quả, thống kê và gợi ý. `planning/service.js` sở hữu bước chuyển con trỏ.
- `frontend/web/src/workout-execution.tsx` và `WorkoutExecutionActivity.kt` điều khiển các pha, thời lượng, phát clip, tổng kết và nhật ký. Các lệnh `SET`, `PAUSE`, `RESUME`, `TAKE_OVER`, `FINISH` và `CANCEL` có mã và revision.
- `workout-pose.mjs` chuyển landmarks thành tín hiệu theo bài và đưa qua bộ đếm có trạng thái. Web dùng trực tiếp. Android đưa điểm khớp từ CameraX/MediaPipe sang JavaScript đi kèm APK qua WebView nội bộ chặn mạng. WebView chỉ chạy bộ đếm; giao diện và camera vẫn là Android native. Kết quả gửi đi gồm số đếm, phân loại, mốc lần lặp và metadata bộ phân tích. Ảnh, video và tọa độ khớp nằm trong bộ nhớ xử lý tại thiết bị.
- Mẫu sát mã nguồn gồm State cho pha tập và chu kỳ động tác, Command cho giao thức lưu tiến độ, Strategy cho cách lấy tín hiệu động tác, Facade cho thống kê và Adapter nối CameraX/webcam với bộ đếm.

```mermaid
sequenceDiagram
    actor U as Người tập
    participant C as Web hoặc Android
    participant P as Phân tích trên thiết bị
    participant E as API buổi tập
    participant D as MySQL
    U->>C: Mở từ lịch, set hoặc tập tự do
    C->>E: Mở buổi theo nguồn
    E->>D: Lưu snapshot và thiết bị điều khiển
    opt Hiệp AI
      C->>P: Khung hình và mốc thời gian
      P-->>C: Số đếm, chất lượng và lời nhắc
    end
    C->>E: Lưu hiệp với mã lệnh, revision và thế hệ
    E->>D: Kiểm tra và ghi checkpoint
    U->>C: Xác nhận tổng kết
    C->>E: Kết thúc
    E->>D: Cùng giao dịch lưu buổi, đẩy con trỏ và điều chỉnh
```

## 4. API và chạy demo

- `/api/workout/execution` mở buổi hoặc lấy buổi đang dở. `/:id/commands` ghi lệnh. `PATCH /:id` sửa, xóa mềm, hoàn tác điều chỉnh.
- `/journal`, `/progress?period=WEEK|MONTH|YEAR&date=YYYY-MM-DD`, `/today` và `/energy?from=...&to=...` đọc dữ liệu đúng tài khoản. Endpoint năng lượng dùng phương pháp `met-weight-duration` và có cờ `estimated`.
- `/offline/preparations` và `/offline/sync` phục vụ Android. Gói khóa theo tài khoản và thiết bị, hạn bắt đầu và gửi theo cửa sổ 7 ngày.
- Admin dùng `GET /api/admin/workout/statistics?from=...&to=...`, bảo vệ bởi vai trò Admin của A.
- Chạy migrate, seed thư viện nếu chưa có, mở **Vận động** → **Lập kế hoạch** hoặc **Buổi tập**. Web dùng HTTPS hoặc localhost để cấp quyền camera. Trên Android, vào **Buổi tập hoặc tập tự do** → **Chuẩn bị kế hoạch và set để tập offline** khi có mạng. Sau khi tắt mạng, mở lại màn này và chọn nội dung đã lưu. Vào **Nhật ký tập luyện** và **Thống kê và tiến bộ** để đối chiếu hai thiết bị.

## 5. Kết quả kiểm chứng

| Kiểm tra | Kết quả |
| --- | --- |
| MySQL và luật nghiệp vụ | 10 ca xác thực, lập và sửa kế hoạch, chuyển thiết bị, gửi lại, ngày Việt Nam, điều chỉnh/hoàn tác, sửa số AI, xóa mềm, gói offline thành buổi thêm, chuỗi tuần và đánh giá mốc. |
| Web unit | 19 ca, có 10 ca mới với dữ liệu tín hiệu/điểm khớp tổng hợp. Chạy cùng bộ đếm ở môi trường web và JavaScript tách biệt như Android. |
| Android | Core và Full Debug build thành công. 46 unit test Full. Emulator tải ba buổi và một set, mở set khi bật chế độ máy bay, kết thúc và tự gửi khi có mạng. Web đọc cùng buổi và số xác nhận. Android tiếp quản buổi đang dở từ web, mở pipeline CameraX–MediaPipe trên camera emulator, rồi chuyển sang Thông thường. Web bị từ chối khi gửi bằng quyền điều khiển cũ. |
| Trình duyệt | Edge mở MediaPipe với webcam giả lập, chuyển Thông thường, hoàn thành buổi, xem nhật ký, tiến độ và thẻ Hôm nay. Kiểm chứng lịch nhắc A, màn thống kê của Admin, ngưỡng ẩn nhóm nhỏ và từ chối quyền Admin cho thành viên thường. |
| Migration | 012–014 đã áp trên MySQL demo. Tệp tin ghi nguồn video giữ trong danh mục thư viện; tài nguyên MediaPipe Lite dùng chung từ APK. |
| Đóng gói web | TypeScript và Vite build đạt. Caddy kiểm tra cấu hình hợp lệ với chính sách cho WebAssembly và phát video nội bộ. |

## 6. Đánh giá AI cho buổi bảo vệ

Các phép thử tổng hợp kiểm tra trạng thái và tính nhất quán của bộ đếm. Chúng chưa đo sai số đếm trên người thật. Để chốt nghiệm thu, dùng mẫu có đồng ý cho từng bài và góc quy định, đếm tay độc lập, đối chiếu sai số tuyệt đối và tỷ lệ đúng hoặc lệch tối đa một lần. Ghi thiết bị, góc, biến thể, tốc độ khung, số tay, số máy và lỗi theo từng lượt. Plank đối chiếu cả thời gian giữ đúng và giây bị khuất. Hình ảnh phục vụ đánh giá cần lưu riêng theo sự đồng ý; tính năng tập luyện chỉ lưu kết quả.

[Google MediaPipe Pose Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/pose_landmarker?tab=Web)
