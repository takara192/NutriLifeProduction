# Tái hiện runtime và sửa lỗi · 2026-11-30

Môi trường: Node 24.21.0, pnpm 12.23.0, MySQL Community 8.0.46, instance riêng loopback 3308. API dev 3008, Vite 5178. Node/pnpm/SDK lấy từ công cụ tạm đã có; không cài dependency production mới. Cấu hình DB và mật khẩu ngẫu nhiên chỉ nằm ngoài repo. Service MySQL80 trên 3306 không được chỉnh sửa.

## Trước sửa

- `ui-before.log`: Chrome qua API/MySQL thật. Mở /shopping trả 422; nhập 1000000000000 sau 422 bị quay về override cũ; trì hoãn response thật từ tuần A làm tuần B hiện lượng 111 thay vì 222 (cả refresh/update).
- `sql-before.log`: ca mới chạy trên schema sạch. Hai ca con R02/R03 fail vì FoodReader không có transaction và không có snapshot PURCHASED sau archive. Hai ca R06/R07 xác nhận shape payload thực tế và validator decimal dạng chuỗi; đây là cơ sở sửa tài liệu.
- `android-before.log`: Gradle script không compile vì `java.net.URI(...)` bị che khuất bởi tên java trong Kotlin DSL.

## Sau sửa

| Log/ảnh | Kết quả |
| --- | --- |
| `ui-after.log`, `shopping-after.png` | 6 nhóm trình duyệt đạt; route cũ được xác nhận là route không hỗ trợ; /shopping mặc định 200; draft giữ sau 422; hai race giữ tuần mới; archive hiển thị dấu mua, lượng 6 số lẻ và món đóng góp. |
| `sql-regressions-after.log` | 5/5 tính cả parent, 4 ca con. Kiểm tra C1 tạo/sửa trong trx và writer fixture chờ commit; archive/review; numeric-vs-string; reader hiện hành/lịch sử/null. |
| `sql-all.log` | 8/8 tính cả parent và ca con, tổng 4 tệp SQL. C1/C2/C3, concurrency, migration/rollback và ca hồi quy đều đạt. Hai dòng Unhandled request error là trigger cố ý của test rollback. |
| `unit.log` | 20/20 backend unit test đạt. |
| `typecheck-build.log` | pnpm typecheck và pnpm build đạt cho backend/web trên Node 24. |
| `android-after.log`, `android-verification.log` | JDK 17/SDK 37: assembleDebug và 12 unit test hiện có đạt; APK signature v2, 1 signer. Chưa có thiết bị trong adb. |
| `migration-repeat.log` | Áp dụng lại migration sau 004: 0 migration mới. |
| `cleanup.log` | DB test không còn bảng ứng dụng/fixture sau rollback; dừng API, Vite, MySQL riêng và ADB daemon đã mở cho kiểm tra. MySQL80 vẫn Running. |

## Lệnh kiểm tra

Các lệnh dưới đây chạy từ repo root bằng Node 24; `<tmp>/test.env` là cấu hình database test riêng ngoài repo.

```text
node --test --test-isolation=none "back_end/test/*.test.ts"
node --env-file=<tmp>/test.env --test --test-isolation=none "back_end/test/sql/*.test.ts"
pnpm typecheck
pnpm build
node front_end/scripts/shopping-regressions.mjs
```

Script trình duyệt cần `PLAYWRIGHT_MODULE` là đường dẫn tới playwright/index.mjs của bộ công cụ, `UI_BASE_URL=http://127.0.0.1:5178`, `EXPECT_FIXED=true` và tùy chọn `UI_SCREENSHOT`. API dùng adapter development và DB demo riêng; script tạo dữ liệu tổng hợp qua API. Không intercept nội dung API; chỉ trì hoãn phản hồi thật ở hai ca race.

Android chạy từ bản sao source ASCII ngoài repo bằng `gradlew.bat :app:assembleDebug :app:testDebugUnitTest --no-daemon --console=plain`, với JAVA_HOME tới Temurin 17 và ANDROID_HOME tới SDK 37. APK debug ở `%TEMP%/nutrimate-runtime-android-5bb92c7ed60b497d973049536bf7a039/app/build/outputs/apk/debug/app-debug.apk`; SHA-256 `E5944B575C7FC38DEE325176E530CA0DA32AB46E4566BFA8BBEEC68B7F96A641`.

Giới hạn: B thực tế chưa có adapter; kiểm tra khóa nguồn C1 dùng bảng fixture CRegressionSourceLocks trong DB test (đã dọn), không phải schema của B. Chưa nghiệm thu API/phiên thật A/B/D hoặc chạy APK trên thiết bị. Migration 004 phải được áp dụng trước API mới; archive cũ không có bằng chứng trạng thái mua thì trả snapshot null, không tự phục dựng.
