# Bàn giao phần A — NutriMate

Phạm vi theo tài liệu thiết kế: A1 tài khoản và phiên, A2 hồ sơ và mục tiêu với trợ lý AI, A3 lịch nhắc và thông báo. Mã nguồn B/C/D không nằm trong bản bàn giao này.

## Các luồng đã triển khai

| Phần | Chức năng | Bằng chứng |
|---|---|---|
| A1 | Đăng ký email chuẩn hóa; đăng nhập web bằng cookie HttpOnly và mobile bằng Bearer | `back_end/tests/test_a1.py`, `back_end/tests/test_me.py` |
| A1 | Đăng xuất, xem/thu hồi phiên; đổi mật khẩu thu hồi thiết bị khác | `back_end/tests/test_a1.py` |
| A1 | Mã khôi phục có hạn, dùng một lần; cập nhật mật khẩu và thu hồi phiên trong giao dịch | `back_end/tests/test_a1.py` |
| A2 | Hồ sơ, mức vận động, sở thích, dị ứng; kiểm tra ngày sinh | `back_end/tests/test_a1.py`, `back_end/tests/test_completion_a.py` |
| A2 | Trích yêu cầu tiếng Việt, hỏi làm rõ, dự phòng nhập tay | `back_end/tests/test_goal_ai.py`, `back_end/tests/test_completion_a.py` |
| A2 | Nháp có thể mở lại, sửa có revision, hết hạn, xác nhận có thể gửi lại an toàn | `back_end/tests/test_completion_a.py` |
| A2 | Mục tiêu theo ngày, lịch sử và lịch tương lai; giao dịch xác nhận nguyên tử | `back_end/tests/test_goals.py`, `back_end/tests/test_goal_ai.py`, `back_end/tests/test_completion_a.py` |
| A3 | Ba loại lịch, bật/tắt/sửa/xóa, lịch sắp tới, dời/bỏ/khôi phục một lần nhắc | `back_end/tests/test_reminders.py`, `back_end/tests/test_reminder_exceptions.py`, `back_end/tests/test_rule_exceptions.py` |
| A3 | Worker theo UTC+7, chống trùng hộp thư, kiểm tra hoàn thành và thử lại khi lỗi | `back_end/tests/test_dispatch.py`, `back_end/tests/test_scheduler_loop.py` |
| A3 | Outbox từng thiết bị, lease khôi phục, thử lại ticket lỗi, xóa token không hợp lệ | `back_end/tests/test_dispatch.py`, `back_end/tests/test_completion_a.py` |
| A3 | Hộp thư phân trang/lọc/đọc; liên kết qua đăng nhập; push native | `back_end/tests/test_reminders.py`, `front_end/notification-links.test.mjs` |

## Chạy trên Windows

Trong thư mục gốc dự án:

```powershell
py -3.11 -m pip install -r back_end/requirements.txt -r back_end/requirements-dev.txt
```

Build web:

```powershell
cd front_end
npm.cmd ci
npm.cmd run build:web
cd ..
.\start.cmd
```

Mở `http://localhost:8000`; Swagger tại `http://localhost:8000/docs`. SQLite được tạo và nâng cấp khi khởi động. Nếu dùng SQL Server, chạy migrations 001–011 theo thứ tự trước khi bật server mới. Migration 010 đã được viết nhưng cần kiểm tra thêm trên SQL Server thực tế; kiểm thử tự động hiện chạy SQLite.

## Cấu hình dịch vụ

Sao chép `back_end/.env.example` thành `back_end/.env` nếu chưa có. Giữ `.env` riêng, không đưa khóa vào frontend.

- Gemini: `GEMINI_API_KEY`, `GEMINI_MODEL`. Không có khóa hoặc dịch vụ lỗi thì dùng nhập thủ công. Test tự động dùng kết quả AI giả lập; đánh giá với dịch vụ thật bằng `py -3.11 back_end/tests/ai_eval.py` khi đã cấu hình.

Trong lần chạy thử ngày 30/11/2026, Gemini trả HTTP 429 `RESOURCE_EXHAUSTED` do vượt hạn mức miễn phí. Cần hạn mức khả dụng để nghiệm thu AI trực tiếp; ứng dụng chuyển sang nhập thủ công khi gặp lỗi này.

Phương án hiện tại: `AI_PROVIDER=ollama`, `OLLAMA_MODEL=qwen3:0.6b`. Ollama CLI 0.40.19 được cài tại `D:\Apps\Ollama`, dữ liệu mô hình tại `D:\Ollama\models`; không cần API key. `start.cmd` tự kiểm tra và khởi động dịch vụ nền. Đây là mô hình Generative AI thực sự, chạy CPU. Adapter chuẩn hóa cách viết thứ/giờ trước khi gửi, yêu cầu JSON theo schema, kiểm tra các trường thiếu và từ chối dữ liệu không hợp lệ. Không chuyển sang bộ quy tắc để thay thế kết quả mô hình. Bộ quy tắc vẫn có thể chọn riêng bằng `AI_PROVIDER=local` và được ghi rõ không phải LLM.

Kiểm tra thực tế Ollama: hỏi bổ sung giờ, cập nhật câu trả lời, xác nhận lịch và đề xuất dời buổi đã chạy với mô hình thật trong cơ sở dữ liệu tạm; báo cáo ở `back_end/data/ollama-verification.json`. Lượt cuối mất khoảng 2,8 giây cho nháp đầu, 2,9 giây cho câu trả lời bổ sung và 4 giây cho đề xuất đổi lịch. Bộ 15 câu hồi quy có 95% trường khớp nhãn, lưu ở `back_end/data/ai-eval-results.json`. Bộ này nhỏ và có cách diễn đạt tương tự ví dụ trong prompt, không phải phép đo độ chính xác tổng quát. Các lỗi còn thấy: thiếu ngày ở một số câu liệt kê/khoảng ngày, và hiểu sai số buổi trong câu có chỉ dẫn gây nhiễu. Người dùng phải xem lại bản nháp; kiểm tra số buổi/ngày/giờ và xác nhận vẫn áp dụng trước khi ghi dữ liệu thật.

Kiểm thử tự động phần kết nối, cấu hình, chuẩn hóa đầu vào và phiên bản bản nháp: 41 ca đạt, 1 ca đánh giá Gemini thật bỏ qua. Các unit test Ollama dùng phản hồi giả lập; hai script đánh giá nêu trên mới gọi mô hình thật. Export Web và Android đã thành công với thời gian chờ phù hợp cho chạy mô hình trên CPU.

- Email: `PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASSWORD`. Môi trường thử có thể bật `DEBUG_RESET_TOKENS=1` để lấy mã từ console. Không bật chế độ này khi triển khai thật.
- Push: native build Expo có push credentials và `EXPO_PUBLIC_EAS_PROJECT_ID`; người dùng bật nhận thông báo trong Lịch nhắc. `PUSH_PROVIDER=none` chạy riêng hộp thư. `EXPO_ACCESS_TOKEN` dùng khi dự án yêu cầu.
- Triển khai: `JWT_SECRET` cố định ít nhất 32 byte, HTTPS, `COOKIE_SECURE=1`. Nếu dùng scheduler độc lập thì đặt `SCHEDULER_INTERVAL_SECONDS=0` cho web và chạy `py -3.11 -m nutrimate.scheduler` mỗi phút từ thư mục `back_end/`.

## Kịch bản trình diễn

1. Tạo tài khoản; đăng nhập hai thiết bị. Từ thiết bị thứ nhất thu hồi thiết bị thứ hai; truy vấn tiếp theo trên thiết bị thứ hai phải yêu cầu đăng nhập lại.
2. Hoàn tất hồ sơ. Nhập “Tập hai buổi thứ Ba, thứ Năm, rảnh sau 19 giờ”; AI phải hỏi giờ nhắc. Bổ sung “19 giờ 30 cả hai ngày, bắt đầu tuần sau”.
3. Nhập mục tiêu dinh dưỡng, kiểm tra ngày hiệu lực và lịch; xác nhận. Mở lịch sử và lịch sắp tới để đối chiếu. Lịch trước ngày hiệu lực phải giữ nguyên.
4. Chọn một lần nhắc, đổi ngày/giờ, xem trước và xác nhận. Khôi phục lịch gốc qua danh sách ngoại lệ. Các tuần khác không bị dời.
5. Đặt nhắc đến hạn, chạy scheduler hai lần: chỉ có một mục hộp thư. Mở trên web và app để kiểm tra trạng thái đã đọc. Với push lỗi tạm thời, lần chạy sau thử lại trong cửa sổ 5 phút.
6. Cắt kết nối AI để trình diễn đường nhập tay; khôi phục mật khẩu bằng SMTP hoặc mã debug trong môi trường thử.

## Kiểm tra lại

```powershell
py -3.11 -m pytest back_end/tests -q --junitxml=back_end/data/test-results-a.xml
node --test front_end/notification-links.test.mjs
```

Đã kiểm tra trực tiếp giao diện web với dữ liệu thử riêng: đăng nhập, wizard hồ sơ, mục tiêu thủ công kèm lịch tập, xem lịch, dời một lần nhắc và hiển thị ngày mới. Chưa kiểm tra trên điện thoại vật lý, máy chủ SMTP, push Expo thật hoặc SQL Server. Liên kết notification mở hộp thư của A; mở nhật ký/thực đơn/buổi tập cần màn hình của B/C/D khi tích hợp.

Kết quả ngày 30/11/2026: lượt kiểm thử toàn bộ đạt 136 ca, bỏ qua 2 ca; lượt kiểm thử các thay đổi scheduler/ngoại lệ đạt 54 ca; sau khi thêm ba ca cuối, nhóm `test_completion_a.py` đạt 12/12 (gồm xác nhận đồng thời, sửa PATCH và chống dời trùng giờ). Bốn kiểm thử liên kết frontend đạt. Export web và Android đều thành công; Android export tạo bundle Hermes, chưa phải APK đã ký. Báo cáo JUnit lưu trong `back_end/data/test-results-a.xml` và `back_end/data/completion-results-a.xml`.
