# Web nhật ký vận động

React + Vite, gọi API thật, không dùng bộ nhớ trình duyệt làm CSDL buổi.

[Gói 9 bài](../../docs/Goi_9_bai/README.md): xem/sửa xác nhận plank, timer có pause/khôi phục, bản sao Health Connect và lọc nguồn báo cáo. `npm run test:nine` dùng API SQLite in-memory và nguồn fixture riêng, không tạo dữ liệu Health Connect thật; `npm run test:nine-interop` cần fixture mới từ test Android 9 bài và xóa riêng fixture sau khi kiểm tra.

- `npm ci`, `npm run dev`: mở cổng 5173; proxy API tới 3000.
- `npm test`: kiểm tra quy tắc form/phản hồi.
- `npm run test:smoke`: luồng trình duyệt với backend + Vite đang chạy; Edge headless mặc định.
- `npm run test:interop`: xem buổi do Android UI test tạo, kiểm tra dữ liệu thiếu và ngăn đọc chéo.
- `npm run test:m2`: nháp/khôi phục, sửa/xóa, xung đột và báo cáo tuần qua trình duyệt.
- `npm run build`: production, cần cầu nối phiên của A.
- `npm run build:demo`: build local có bảng phiên thử nghiệm.

Form phiên phát triển hiện trong Vite dev/build:demo; dùng mã backend local. Không coi đây là đăng nhập thật.

[Tài liệu mốc 1](../../docs/Moc_1/README.md).

[Tài liệu mốc 2](../../docs/Moc_2/README.md): localStorage giữ workspace theo phạm vi chủ do server cấp; nháp server được lưu chủ động. Không tự gửi dữ liệu nền.

[Mốc 3–5](../../docs/Moc_3_4_5/README.md): xem phân tích hiệp camera, số máy/số xác nhận, phản hồi và phiên bản. Sửa xác nhận giữ kết quả gốc; web chưa thu camera. `node test/motion-smoke.cjs` kiểm tra bằng fixture tổng hợp. `node test/motion-android-interop.cjs` cần file bằng chứng từ Android flow test, xem đúng buổi rồi xóa riêng fixture đó.
