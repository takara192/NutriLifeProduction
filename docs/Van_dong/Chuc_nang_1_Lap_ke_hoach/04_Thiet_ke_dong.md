# Chức năng 1 — Thiết kế động

Gồm: biểu đồ tuần tự cho các luồng chính, biểu đồ trạng thái của kế hoạch và buổi kế hoạch, biểu đồ hoạt động của thuật toán sinh kế hoạch. Tên lớp khớp [biểu đồ lớp thiết kế](03_Thiet_ke_tinh.md#2-biểu-đồ-lớp-thiết-kế).

## 1. Tuần tự — Thiết lập hồ sơ, nhận đề xuất và bắt đầu kế hoạch (UC1.1 → UC1.2 → UC1.3)

```mermaid
sequenceDiagram
    autonumber
    actor NT as Người tập
    participant UI as SetupWizard / PlanPreview
    participant C as PlanController
    participant PS as ProfileService
    participant AG as AccountGateway
    participant PLS as PlanService
    participant R as PlanRecommender
    participant B as PlanBuilder
    participant TS as TrackStrategy
    participant DB as Repository / MySQL

    NT->>UI: Xác nhận lưu ý, chọn mốc, mục tiêu, lịch, độ dài
    UI->>C: saveProfile(input)
    C->>AG: currentUser(phiên)
    AG-->>C: userId
    C->>PS: saveProfile(userId, input)
    PS->>PS: PlanRules.validateProfile (KH-6, KH-13)
    PS->>AG: basicInfo(userId)
    alt A có cân nặng
        AG-->>PS: cân nặng
    else A thiếu hoặc lỗi
        AG-->>PS: không có
        PS-->>UI: yêu cầu nhập cân nặng (có thể bỏ qua)
        NT->>UI: Nhập hoặc bỏ qua
    end
    PS->>DB: lưu workout_profiles
    PS->>AG: syncReminder(userId, ngày, giờ)

    UI->>C: previewPlan()
    C->>PLS: preview(userId)
    PLS->>R: recommend(profile)
    R->>DB: lấy chương trình (mốc, mục tiêu), phiên bản hiện hành
    alt Chưa công bố hoặc Tạm dừng gán mới (KH-12)
        R-->>UI: "Chương trình tạm chưa sẵn sàng"
    else Sẵn sàng
        R->>B: fromVersion(v).withTrack(N ≤ 3 ? FullBody : Split)
        loop Tuần 1..4
            B->>TS: pickSessions(v, tuần, N)
            TS-->>B: N buổi mẫu
        end
        R->>B: withFinalTest().withReason(lời giải thích)
        B-->>R: PlanDraft (4N buổi, FULL + SHORT)
        R-->>UI: bản nháp + lời giải thích
    end

    NT->>UI: (tùy chọn) sửa bài — xem mục 2
    NT->>UI: Bắt đầu kế hoạch
    UI->>C: startPlan(draft)
    C->>PLS: start(userId, draft, version)
    PLS->>DB: BEGIN
    PLS->>DB: kế hoạch ACTIVE cũ → REPLACED (nếu có)
    PLS->>DB: ghi plans, plan_sessions (origin), plan_items
    PLS->>DB: COMMIT
    PLS-->>UI: kế hoạch ACTIVE, next_seq_no = 1
    UI-->>NT: Lịch tuần và Buổi hôm nay
```

## 2. Tuần tự — Sửa bài, phạm vi "Tất cả buổi còn lại" (UC1.3)

```mermaid
sequenceDiagram
    autonumber
    actor NT as Người tập
    participant UI as SessionEditor
    participant C as PlanController
    participant PLS as PlanService
    participant RU as PlanRules
    participant DB as PlanRepository / MySQL

    NT->>UI: Đổi "Chống gối" → "Chống tường"
    UI-->>NT: Hỏi phạm vi
    NT->>UI: Tất cả buổi còn lại
    UI->>C: editItem(sessionId, change, ALL_REMAINING, planVersion)
    C->>PLS: editItem(userId, ...)
    PLS->>DB: đọc kế hoạch, kiểm tra chủ sở hữu và version
    alt version cũ (KH-14)
        PLS-->>UI: Xung đột, tải lại kế hoạch
    else hợp lệ
        PLS->>RU: validateItemChange(buổi, thay đổi)
        alt Buổi kiểm tra / đã tập / sai nhóm / ngoài giới hạn
            RU-->>UI: Lỗi cụ thể
        else hợp lệ
            PLS->>DB: BEGIN
            loop Buổi PENDING, không phải TEST, có bài này
                PLS->>DB: cập nhật item FULL và SHORT, modified = true
            end
            PLS->>DB: tăng plan.version, COMMIT
            PLS-->>UI: Danh sách buổi đã cập nhật
        end
    end
```

## 3. Tuần tự — Xem Buổi hôm nay (UC1.4)

```mermaid
sequenceDiagram
    autonumber
    actor NT as Người tập
    participant UI as Today
    participant C as PlanController
    participant SC as ScheduleCalculator
    participant LP as SessionLengthPolicy
    participant DB as Repository / MySQL

    NT->>UI: Mở Vận động
    UI->>C: getToday()
    C->>DB: hồ sơ, kế hoạch ACTIVE, buổi tại next_seq_no, set xếp hôm nay, buổi kế hoạch đã xong hôm nay
    C->>SC: today(plan, profile, setDays, now)
    alt Không có kế hoạch
        SC-->>UI: Mời thiết lập (UC1.1)
    else Đã xong 1 buổi kế hoạch hôm nay (KH-4)
        SC-->>UI: "Đã tập hôm nay" + set tự tạo nếu có
    else Hôm nay là ngày tập
        SC->>LP: itemsFor(buổi kế tiếp) theo độ dài
        LP-->>SC: danh sách bài
        SC-->>UI: Buổi hôm nay
    else Không phải ngày tập
        SC-->>UI: "Hôm nay nghỉ" + nút Tập sớm buổi kế tiếp
    end
    NT->>UI: Bắt đầu
    UI->>UI: Chuyển sang chức năng 2
```

## 4. Tuần tự — Tạo set từ buổi kế hoạch và xếp ngày (UC1.5)

```mermaid
sequenceDiagram
    autonumber
    actor NT as Người tập
    participant UI as CustomSetEditor
    participant C as CustomSetController
    participant S as CustomSetService
    participant DB as Repository / MySQL

    NT->>UI: Chọn buổi kế hoạch → "Lưu thành set"
    UI->>C: copyFromPlanSession(planSessionId)
    C->>S: copyFrom(userId, planSessionId)
    S->>DB: đọc buổi kế hoạch, kiểm tra chủ sở hữu
    S-->>UI: Set nháp (bài FULL đã chụp)
    NT->>UI: Sửa bài, đặt tên "Bụng 10 phút", Lưu
    UI->>C: create(req)
    C->>S: create(userId, input)
    S->>S: kiểm tra có bài chính, bài còn hoạt động, giới hạn
    S->>DB: ghi custom_sets, custom_set_items
    NT->>UI: Xếp vào Chủ nhật
    UI->>C: schedule(setId, ngày)
    C->>S: schedule(userId, setId, ngày)
    S->>DB: ghi custom_set_days
    S-->>UI: Set hiện trên lịch (buổi thêm, không đẩy con trỏ — KH-9)
```

## 5. Tuần tự — Lập lại kế hoạch khi đổi mốc (UC1.6)

```mermaid
sequenceDiagram
    autonumber
    actor NT as Người tập
    participant UI as TrainingSettings
    participant C as PlanController
    participant PS as ProfileService
    participant PLS as PlanService
    participant DB as Repository / MySQL

    NT->>UI: Đổi mốc Beginner → Medium
    UI->>C: saveProfile(input)
    C->>DB: có buổi tập đang dở?
    alt Có
        C-->>UI: Yêu cầu kết thúc hoặc hủy buổi trước
    else Không
        C->>PS: classifyChange(cũ, mới)
        alt Chỉ đổi ngày, giờ, độ dài hoặc số buổi cùng nhánh
            PS->>DB: lưu hồ sơ
            PS-->>UI: Lịch được tính lại, giữ kế hoạch
        else Đổi mốc, mục tiêu hoặc nhánh
            PS-->>UI: Cảnh báo "Sẽ bắt đầu kế hoạch mới"
            NT->>UI: Đồng ý
            PS->>DB: lưu hồ sơ
            UI->>C: previewPlan()
            Note over C,PLS: Tiếp tục như mục 1 (đề xuất → xem trước → startPlan, kế hoạch cũ → REPLACED)
        end
    end
```

## 6. Tuần tự — Cập nhật con trỏ khi buổi tập kết thúc (giao điểm với chức năng 2)

```mermaid
sequenceDiagram
    autonumber
    participant F2 as Chức năng 2 (WorkoutService)
    participant PLS as PlanService
    participant DB as PlanRepository / MySQL

    F2->>PLS: advance(planId, planSessionId, kết quả, workoutId)
    PLS->>DB: BEGIN, khóa dòng kế hoạch
    alt Kết quả Hoàn thành hoặc Một phần (KH-8)
        PLS->>DB: plan_session → DONE / PARTIAL, workout_id, done_on
        PLS->>DB: next_seq_no + 1
        opt Vừa xong buổi cuối
            PLS->>DB: plan → COMPLETED
        end
    else Hủy
        PLS->>DB: không thay đổi
    end
    PLS->>DB: COMMIT
    Note over F2,PLS: Gửi lại cùng workoutId không đẩy con trỏ lần hai
```

## 7. Biểu đồ trạng thái

### 7.1. Kế hoạch (`workout_plans.status`)

```mermaid
stateDiagram-v2
    [*] --> Draft : Đề xuất (UC1.2)
    Draft --> [*] : Người tập rời đi, không lưu
    Draft --> ACTIVE : Bắt đầu kế hoạch
    ACTIVE --> ACTIVE : Sửa bài, đổi lịch, đổi độ dài
    ACTIVE --> COMPLETED : Xong buổi cuối
    ACTIVE --> REPLACED : Tạo kế hoạch mới
    COMPLETED --> REPLACED : Tạo kế hoạch mới (lên mốc, lặp lại)
    REPLACED --> [*]
```

Draft chỉ tồn tại trên client/phiên làm việc, không ghi vào bảng (không ghi dữ liệu chính thức từ bản xem trước).

### 7.2. Buổi kế hoạch (`workout_plan_sessions.status`)

```mermaid
stateDiagram-v2
    [*] --> PENDING
    PENDING --> PENDING : Sửa bài (trừ buổi TEST), buổi tập bị hủy
    PENDING --> DONE : Buổi tập Hoàn thành
    PENDING --> PARTIAL : Buổi tập Một phần
    DONE --> [*]
    PARTIAL --> [*]
```

## 8. Biểu đồ hoạt động — Sinh kế hoạch

```mermaid
flowchart TD
    S([Bắt đầu]) --> P[Đọc hồ sơ: mốc, mục tiêu, N, độ dài]
    P --> G{Chương trình có phiên bản hiện hành<br/>và không tạm dừng gán mới?}
    G -- Không --> E[Báo chương trình chưa sẵn sàng] --> X([Kết thúc])
    G -- Có --> T{N ≤ 3?}
    T -- Có --> FB[Nhánh FULL_BODY]
    T -- Không --> SP[Nhánh SPLIT]
    FB --> W[w = 1]
    SP --> W
    W --> PK[Lấy buổi position 1..N của nhánh trong tuần w]
    PK --> L{w = 4?}
    L -- Có --> AS[Thay buổi cuối bằng buổi ASSESSMENT, kind = TEST, FINAL]
    L -- Không --> NX[w = w + 1] --> PK
    AS --> SQ[Đánh số seq_no 1..4N]
    SQ --> CP[Sao chép FULL + SHORT, lưu origin và snapshot]
    CP --> RS[Sinh lời giải thích]
    RS --> D([Bản nháp kế hoạch])
```
