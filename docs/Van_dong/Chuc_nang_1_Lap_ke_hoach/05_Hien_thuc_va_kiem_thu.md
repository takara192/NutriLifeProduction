# Chức năng 1 — Hướng dẫn và bàn giao triển khai

## Phạm vi đang dùng

Web và Android mở **Vận động → Lập kế hoạch tập luyện** qua cùng API. Luồng buổi tập trước đây nằm trong **Buổi tập có hướng dẫn**. Người tập đăng nhập bằng tài khoản A.

1. Mở **Lập kế hoạch**. Xác nhận lưu ý sức khỏe, tự chọn mốc và mục tiêu, số buổi, ngày tập, độ dài và giờ nhắc nếu muốn. Hệ thống đọc cân nặng và mục tiêu năng lượng từ A. Khi A thiếu cân nặng, người tập có thể nhập tại Vận động hoặc bỏ qua.
2. Bấm **Xem đề xuất**. Ví dụ Beginner, Tăng sức mạnh, ba buổi/tuần trả 12 buổi toàn thân. Buổi cuối tuần 4 là kiểm tra. Có thể chỉnh bài và chỉ tiêu ngay khi xem trước.
3. **Bắt đầu kế hoạch** để lưu bản chụp và lịch. Mở cùng tài khoản ở nền tảng còn lại để đọc cùng kế hoạch.
4. Vào **Set của tôi** để soạn set, hoặc sao chép một buổi đã lưu. Xếp set vào ngày và xem ngày đó trên lịch. Set là buổi thêm.
5. Vào **Cài đặt tập luyện** để đổi ngày, giờ hoặc độ dài. Đổi số buổi trong cùng nhánh giữ dãy buổi. Đổi nhánh, mốc hoặc mục tiêu mở đề xuất mới để xác nhận thay kế hoạch. **Lịch sử kế hoạch** đọc được bản đã thay và các buổi của bản đó.

## Quy tắc triển khai

- Chọn phiên bản hiện hành của chương trình theo mốc và mục tiêu. Hai hoặc ba buổi dùng nhánh toàn thân. Bốn hoặc năm buổi dùng nhánh trên/dưới. Tuần 4 lấy N−1 buổi thường và chèn buổi kiểm tra chung ở cuối.
- Xem trước được tính ở server và giữ tạm trên client. Khi xác nhận, server kiểm tra lại chương trình, trạng thái gán, phiên bản hồ sơ/kế hoạch và lưu tất cả trong một giao dịch. Cùng mã yêu cầu trả lại kế hoạch đã tạo. Một mã gửi lại với nội dung khác bị từ chối.
- Hai bản FULL và SHORT được sao chép. Lần xuất hiện của cùng bài trong buổi có định danh ổn định để ghép giữa hai bản, kể cả bài lặp trong một vòng. Chỉ tiêu chỉnh ở bản đang xem. Nếu đổi sang loại đo khác, cấu hình khởi tạo là 20 giây hoặc 8 lần, rồi người tập chỉnh lại được.
- Phạm vi **Tất cả buổi còn lại** áp lên các mục cùng mã bài trong các buổi PENDING thông thường. Buổi kiểm tra và buổi đã tập luôn bị khóa. Khôi phục dùng bản gốc lúc tạo, kể cả khi Admin đã sửa chương trình mẫu sau đó.
- Lịch tính từ ngày tập và con trỏ ở server, dùng ngày Việt Nam và bắt đầu tuần vào thứ Hai. Bỏ lỡ ngày tập không tự tăng con trỏ. Thay lịch nghĩa là đổi các ngày lặp theo tuần. Màn hình hiển thị buổi có thể tập sớm.
- Độ dài Dài được tính khi lấy nội dung buổi từ FULL. Mỗi bài chính được cộng một hiệp tới tối đa 10. Buổi kiểm tra dùng nguyên FULL. Các chương trình đang có dài bốn tuần và dùng bài kiểm tra cuối kỳ.
- Màn luyện tập thật, nút bắt đầu chạy buổi kế hoạch/set và việc ghi kết quả thực tế thuộc Chức năng 2. Service lập kế hoạch có điểm nối nhận kết quả Hoàn thành, Một phần hoặc Hủy. Khi kiểm thử điểm nối, kết quả đã ghi nhận không tăng con trỏ hai lần và không cho ghi hai buổi kế hoạch cùng ngày. Giờ nhắc được lưu trong hồ sơ. Gửi thông báo qua A thuộc mốc tích hợp về sau.

## Mã nguồn, API và CSDL

| Thành phần | Hiện thực |
| --- | --- |
| Backend | Mô-đun workout/src/planning gồm quy tắc, service và route Express. Tái sử dụng adapter A, thư viện chương trình mẫu và khóa ghi MySQL theo người dùng. Bộ dựng kế hoạch chọn nhánh và sao chép bản chụp. Bộ tính lịch dùng chung cho cả hai client. Điểm nối khi lưu buổi thật nhận planId, sessionId, workoutId, startedOn và outcome. |
| API | GET /api/workout/planning xem hồ sơ, lịch, kế hoạch, lịch sử và set. POST /planning/preview xem đề xuất, POST /planning/plans bắt đầu. GET/PATCH /planning/plans/:id đọc và sửa. PUT /planning/profile đổi cài đặt. POST/PUT/DELETE ở /planning/sets quản lí set. Các đường dẫn rút gọn trên cùng tiền tố /api/workout. |
| MySQL | Migration 011 tạo workout_profiles, workout_plans, workout_plan_sessions, workout_plan_items và ba bảng set. Khóa duy nhất active_user_id bảo đảm một kế hoạch ACTIVE. Các cột item_key, origin, snapshot, version và mã yêu cầu giữ nội dung lịch sử và kiểm soát cập nhật đồng thời. |
| Web | Vận động là điểm vào kế hoạch. Có màn cài đặt, đề xuất, chỉnh buổi, lịch, lịch sử và quản lí set. |
| Android | Điểm vào Vận động trong giao diện native Kotlin. Các thao tác dùng form/dialog và chung mô hình ngày, lịch, trạng thái với web. |

## Nghiệm thu

- Trên web, tài khoản mới lập kế hoạch ba buổi, chỉnh một chỉ tiêu khi xem trước, bắt đầu kế hoạch, xếp set vào lịch, đổi sang bốn buổi và mở bản cũ từ lịch sử.
- Trên Android, dùng cùng tài khoản để đối chiếu kế hoạch, set và lịch sử trên cùng backend. Bản Full Debug kiểm thử nối tới máy chủ local qua `adb reverse tcp:5173 tcp:5173` và cấu hình build `-PNUTRIMATE_PRODUCT_URL=http://127.0.0.1:5173/`.
- Kiểm thử tích hợp dùng MySQL riêng. Đặt NODE_ENV=test và DB_NAME có tiền tố NutriMateTest_workoutPlanning, cấu hình DB_HOST loopback cùng thông tin MySQL phù hợp, rồi chạy pnpm test:workout-planning. Bài test tạo dữ liệu tổng hợp và kiểm tra KH-1 đến KH-14 đang áp dụng, kể cả giả lập callback của buổi tập.

| Kiểm tra đã thực hiện | Kết quả |
| --- | --- |
| Migration 011 | Áp dụng thành công trên MySQL demo và trên CSDL kiểm thử mới. |
| Kiểm thử tích hợp API/MySQL | 5/5 nhóm ca đạt. Kiểm tra giới hạn ngày tập, hai nhánh, buổi cuối kỳ, tạo một lần, quyền sở hữu, bản mẫu bị khóa, sửa/khôi phục, phiên bản cũ, bỏ lỡ ngày, Một phần/Hủy, lịch set và thay kế hoạch. |
| Web | TypeScript và Vite build thành công. Edge headless đi từ đăng nhập đến đề xuất 12 buổi, sửa chỉ tiêu, bắt đầu kế hoạch, xếp set vào lịch, đổi sang 16 buổi và đọc kế hoạch cũ. |
| Android | Full Debug build thành công. Emulator đăng nhập cùng tài khoản, đọc đúng kế hoạch 16 buổi, set đã tạo trên web và lịch sử 12 buổi đã thay. Lưu cài đặt native, đổi mục tiêu, xem đề xuất rồi xác nhận kế hoạch mới thành công. API web đọc lại đúng mục tiêu mới, lịch sử và set sau thao tác Android. |
