# API vận động mốc 1–5

Phiên bản hiện tại: [gói 9 bài](../../docs/Goi_9_bai/README.md), schema 4; giữ phân tích v1, nhận v2 và HOLD/timer, thêm Health Connect/nguồn đủ điều kiện/báo cáo combined. `HEALTH_CONNECT_APPROVED_ORIGINS` mặc định rỗng: chưa cho upload nguồn chưa rà soát. Không gửi Health Connect sang AI. Đã có 39 test; chưa thử nguồn thật.

Đã mở rộng [mốc 2](../../docs/Moc_2/README.md): schema 2 giữ dữ liệu M1; PUT/DELETE buổi, nháp, context lưu trên máy và báo cáo tuần. Thao tác ghi mới cần If-Match và Idempotency-Key.

[Mốc 3–5](../../docs/Moc_3_4_5/README.md) tăng schema 3, thêm phân tích hiệp bất biến và khóa camera có thời hạn. Giữ dữ liệu M1–M2; không nhận ảnh/video. Công cụ `node tools/evaluate-motion.mjs <file.json>` tổng hợp sai số đếm từ lượt thử đã gán nhãn, không tự tạo nhãn đánh giá.

Node.js + Express + SQLite (`node:sqlite`). Đã kiểm với Node 26.13.0.

- `npm ci`: cài theo lockfile.
- `npm run dev`: chạy local với hai danh tính fixture đã ghi trong `.env.example`.
- `npm test`: kiểm tra API/DB bằng dữ liệu test riêng.
- `npm start`: yêu cầu AUTH_MODULE và CURSOR_SECRET; không tự dùng fixture.

Mặc định `http://127.0.0.1:3000`, DB `data/nutrimate.sqlite`. API dưới `/api/v1`: GET exercise-types, GET/POST workouts, GET workouts/:id. Cần phiên, POST cần Idempotency-Key.

[Đặc tả](../../docs/Moc_1/02_Dac_ta_chuc_nang_du_lieu_API.md) · [Cấu hình và kiểm tra](../../docs/Moc_1/03_Cach_chay_va_kiem_thu.md) · [Nối xác thực/CSDL nhóm](../../docs/Moc_1/04_Kien_truc_va_tich_hop_nhom.md).
