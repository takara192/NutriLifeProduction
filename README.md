# NutriMate — Phần vận động, gói 9 bài

Nhật ký buổi đã tập trên Android và web, dùng API chung và SQLite cục bộ. Mốc 2 bổ sung sửa/xóa, bộ lọc, nháp và báo cáo tuần.

Mốc 3–5 bổ sung camera Android với MediaPipe Lite/Full, đếm squat/chống đẩy nhiều hiệp, xác nhận và xem kết quả trên Android/web. Đã đo mô hình và mở camera trên Pixel 4 XL Android 13; độ chính xác động tác/phản hồi còn cần dữ liệu gán nhãn độc lập.

Gói 9 bài mở rộng thành 6 camera thử nghiệm: squat, chống đẩy, plank (thời gian giữ), jumping jack, lunge, nâng hông; 3 đồng hồ: đi bộ, chạy bộ, đạp xe trên Android/web. Có mã Health Connect Mức A, nguồn được rà soát, chống trùng/cập nhật/xóa và báo cáo lọc nguồn; chưa có app nguồn để kiểm chứng đọc/nhập thật.

## Chạy nhanh

Backend:

```powershell
cd back_end
npm.cmd ci
npm.cmd run dev
```

Web, trong terminal khác:

```powershell
cd front_end
npm.cmd ci
npm.cmd run dev
```

Mở http://127.0.0.1:5173 và dùng mã phiên phát triển `dev-alice-token` hoặc `dev-bob-token`. Các mã này chỉ phục vụ local, không phải đăng nhập A của nhóm.

Android: mở `Android` trong Android Studio, chọn `fullDebug` cho Pixel có Health Connect (Full minSdk 26; tính năng cần Android 9+ và provider). `coreDebug` giữ minSdk 24, không đóng gói SDK Health Connect. Emulator dùng API `http://10.0.2.2:3000/`; thiết bị USB có thể dùng adb reverse và `http://127.0.0.1:3000/`. Dùng cùng mã phát triển để xem chung dữ liệu.

## Tài liệu

[Gói 9 bài: hướng dẫn, đặc tả và kiểm chứng mới nhất](../docs/Goi_9_bai/README.md).

[Mốc 3–5: camera, giải thích từng bước, đặc tả và bằng chứng](../docs/Moc_3_4_5/README.md).

[Mốc 2: giải thích, đặc tả và kiểm tra](../docs/Moc_2/README.md).

[Bắt đầu đọc tài liệu mốc 1](../docs/Moc_1/README.md): giải thích đơn giản, đặc tả dữ liệu/API, hướng dẫn chạy/kiểm tra và cách nối phần chung.

Phần nghiệp vụ dùng API thật. CSDL chung và đăng nhập thật của nhóm chưa chốt; adapter phát triển được tách riêng. Backend schema 4 giữ dữ liệu cũ. Báo cáo tuần/nguồn đã có; trợ lý mốc 6 chưa làm. Health Connect còn chờ kiểm chứng provider/app nguồn thật; quãng đường và Strava là mở rộng.
