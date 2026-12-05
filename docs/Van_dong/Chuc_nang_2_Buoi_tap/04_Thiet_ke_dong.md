# Chức năng 2 — Thiết kế động

Gồm 6 biểu đồ tuần tự, 2 biểu đồ trạng thái và 2 biểu đồ hoạt động.

## 1. Tuần tự — Bắt đầu buổi từ kế hoạch (UC2.1)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant App as Android / Web
    participant MR as ModeResolver
    participant C as TrainingController
    participant S as TrainingService
    participant PG as PlanGateway
    participant SF as SnapshotFactory
    participant R as TrainingRepository

    U->>App: Bấm Bắt đầu ở Buổi hôm nay
    App->>C: GET buổi hôm nay
    C->>PG: nextSession(user, today)
    PG-->>App: Buổi 5, độ dài Vừa, danh sách bài
    App->>MR: resolve từng bài với camera, quyền, sở thích
    MR-->>App: Chế độ và lý do từng bài
    U->>App: Xem màn Chuẩn bị, bấm Vào tập
    App->>C: POST /trainings (id, PLAN, deviceId, chế độ từng bài, commandId)
    C->>S: start(user, req)
    S->>R: Khóa ghi theo người dùng
    S->>R: findActive(user)
    alt Đã có buổi IN_PROGRESS
        S-->>App: 409 kèm buổi đang dở
        App->>U: Mở màn khôi phục UC2.4
    else Chưa có
        S->>PG: canStartToday(user, today)
        alt Hôm nay đã có buổi kế hoạch kết thúc
            S-->>App: 422 KH-4
        else Được bắt đầu
            S->>SF: fromPlanSession(buổi 5, Vừa)
            SF-->>S: Bản chụp bài, hiệp, mục tiêu, nghỉ
            S->>R: insert buổi IN_PROGRESS, epoch 1
            S-->>App: Buổi đã tạo
            App->>U: Giới thiệu bài đầu tiên
        end
    end
```

## 2. Tuần tự — Một hiệp Thông thường và lưu hiệp (UC2.2)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant TR as TrainingRunner
    participant ER as NormalRepsRunner
    participant Q as CommandQueue
    participant S as TrainingService
    participant R as TrainingRepository

    TR->>ER: runSet(1)
    ER->>U: Giới thiệu bài, video lặp
    ER->>U: 3, 2, 1
    loop Mỗi nhịp mẫu
        ER->>U: Video, đếm số và bíp
    end
    ER-->>TR: SetResult 10 lần, nguồn PLAN
    TR->>Q: enqueue RecordSetCommand(clientSetId, epoch)
    TR->>U: Màn Nghỉ, bài kế tiếp
    Q->>S: PUT /sets/clientSetId
    S->>R: Khóa dòng buổi, so epoch
    alt Epoch khớp
        S->>R: upsertSet, cập nhật con trỏ và activeSeconds
        S-->>Q: 200
        Q->>Q: Xóa lệnh khỏi hàng đợi
    else Epoch cũ
        S-->>Q: 409, thiết bị khác đang điều khiển
        Q->>TR: onControlLost
        TR->>U: Chuyển chế độ xem
    end
    opt Người tập bấm Chỉnh số trong lúc nghỉ
        U->>TR: Đổi 10 thành 8
        TR->>Q: enqueue AdjustSetCommand
    end
```

## 3. Tuần tự — Kết thúc buổi và báo các chức năng khác (UC2.6)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant App as Android / Web
    participant S as TrainingService
    participant TRu as TrainingRules
    participant K as KcalEstimator
    participant R as TrainingRepository
    participant PG as PlanGateway
    participant EV as TrainingEvents
    participant F4 as AdjustmentListener

    U->>App: Xong bài cuối hoặc Kết thúc sớm
    App->>U: Tổng kết tạm, hỏi cảm nhận
    U->>App: Chọn Khó, không báo đau, Lưu
    App->>S: POST /finish (feeling, pain, note, activeSeconds, commandId)
    S->>R: Bắt đầu giao dịch, khóa dòng buổi
    S->>TRu: outcomeOf(buổi)
    alt Chưa có hiệp bài chính
        TRu-->>S: Chỉ được Hủy
        S-->>App: 422
    else COMPLETED hoặc PARTIAL
        S->>K: estimate(buổi, cân nặng)
        S->>R: Ghi trạng thái, thời lượng, kcal, cảm nhận
        opt Nguồn PLAN và không xung đột
            S->>PG: advance(planSession, outcome, trainingId, startedOn)
        end
        S->>R: Commit
        S->>EV: publish TrainingFinished
        EV->>F4: onFinished
        F4-->>EV: Có thể sinh điều chỉnh
        S-->>App: Buổi đã chốt kèm điều chỉnh nếu có
        App->>U: Tổng kết, so sánh lần trước, thông báo điều chỉnh
    end
```

## 4. Tuần tự — Tiếp tục trên thiết bị khác (UC2.4)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant P as Điện thoại
    participant W as Web
    participant S as TrainingService
    participant R as TrainingRepository

    Note over P: Đang điều khiển, epoch 1, đã lưu plank hiệp 1
    U->>P: Tạm dừng
    P->>S: control PAUSE, epoch 1
    U->>W: Mở Vận động trên laptop
    W->>S: GET /trainings/current
    S-->>W: Buổi đang dở, điều khiển bởi điện thoại
    W->>U: Chế độ xem, nút Tiếp tục tại đây
    U->>W: Bấm Tiếp tục tại đây
    W->>S: POST /take-over (deviceId web)
    S->>R: Khóa dòng buổi
    S->>R: controller = web, epoch = 2
    S-->>W: Quyền điều khiển, con trỏ plank hiệp 2
    W->>U: 3, 2, 1 plank hiệp 2
    P->>S: Lệnh bất kỳ với epoch 1
    S-->>P: 409 đã chuyển thiết bị
    P->>U: Chế độ xem
```

## 5. Tuần tự — Tập offline và đồng bộ (UC2.5)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant A as Android
    participant OS as OfflineStore
    participant Q as CommandQueue
    participant S as TrainingService
    participant PG as PlanGateway

    Note over A: Không có mạng
    U->>A: Bắt đầu buổi 6
    A->>OS: Đọc kế hoạch và video đã lưu
    A->>Q: StartCommand với id do máy sinh
    loop Mỗi hiệp
        A->>Q: RecordSetCommand
        Q->>OS: Lưu hàng đợi
    end
    U->>A: Lưu tổng kết
    A->>Q: FinishCommand
    Note over A: Có mạng lại
    Q->>S: POST /trainings/sync với các lệnh theo thứ tự
    S->>S: Bỏ qua lệnh đã xử lý theo commandId
    S->>PG: canStartToday(user, startedOn)
    alt Ngày đó đã có buổi kế hoạch khác
        S->>S: Đổi buổi thành buổi thêm, extra_by_conflict
        S-->>Q: Đã lưu, cảnh báo BT-14
        Q->>U: Thông báo buổi được lưu là buổi thêm
    else Không xung đột
        S->>PG: advance(...)
        S-->>Q: Đã lưu
    end
    Q->>OS: Xóa lệnh đã được nhận
```

## 6. Tuần tự — Sửa kết quả trong nhật ký (UC2.7)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant App as Android / Web
    participant S as TrainingService
    participant TRu as TrainingRules
    participant R as TrainingRepository
    participant EV as TrainingEvents

    U->>App: Mở buổi hôm qua, sửa squat hiệp 2 từ 9 thành 10
    App->>S: PATCH /trainings/id (version, set, confirmedValue)
    S->>TRu: canEditLog(buổi, now)
    alt Quá 7 ngày
        S-->>App: 422 chỉ xem
    else Còn hạn
        S->>R: So version
        alt Version cũ
            S-->>App: 409 tải lại
        else Khớp
            S->>R: Cập nhật confirmed_value, edited_at
            Note over R: machine_value và phân tích AI giữ nguyên
            S->>EV: publish TrainingEdited
            S-->>App: Đã lưu
        end
    end
```

## 7. Trạng thái — Buổi tập trên hệ thống

```mermaid
stateDiagram-v2
    [*] --> IN_PROGRESS : start
    state IN_PROGRESS {
        [*] --> Running
        Running --> Paused : pause
        Paused --> Running : resume hoặc take-over
    }
    IN_PROGRESS --> COMPLETED : finish, đủ bài chính
    IN_PROGRESS --> PARTIAL : finish, có ít nhất một hiệp bài chính
    IN_PROGRESS --> CANCELLED : cancel, hoặc chưa có hiệp bài chính
    COMPLETED --> Deleted : xóa mềm
    PARTIAL --> Deleted : xóa mềm
    CANCELLED --> [*]
    Deleted --> [*]
```

## 8. Trạng thái — Thiết bị đang điều khiển

```mermaid
stateDiagram-v2
    [*] --> Preparing
    Preparing --> Intro : Vào tập
    Intro --> Ready : 10 giây hoặc Sẵn sàng
    Ready --> Performing : hết 3-2-1
    Performing --> Resting : hết nhịp hoặc hết giờ, lưu hiệp
    Resting --> Ready : hết nghỉ, còn hiệp
    Resting --> Intro : hết nghỉ, sang bài mới
    Resting --> Summary : hết bài
    Intro --> Paused : Tạm dừng
    Ready --> Paused : Tạm dừng
    Performing --> Paused : Tạm dừng, bỏ hiệp dở
    Resting --> Paused : Tạm dừng
    Paused --> Ready : Tiếp tục
    Performing --> Intro : Bỏ bài
    Resting --> Summary : Kết thúc sớm
    Paused --> Summary : Kết thúc sớm
    Summary --> [*] : Lưu
    Preparing --> Viewer : mất quyền
    Intro --> Viewer : mất quyền
    Ready --> Viewer : mất quyền
    Performing --> Viewer : mất quyền
    Resting --> Viewer : mất quyền
    Viewer --> Ready : Tiếp tục tại đây
```

## 9. Hoạt động — Chọn chế độ cho một bài

```mermaid
flowchart TD
    A([Bài trong buổi]) --> B{Khởi động hoặc giãn cơ?}
    B -- Có --> N1[Thông thường]
    B -- Không --> C{Biến thể hỗ trợ AI và có bộ phân tích trên nền tảng này?}
    C -- Không --> N2[Thông thường: Bài chưa hỗ trợ AI]
    C -- Có --> D{Người tập bật AI cho buổi và bài này?}
    D -- Không --> N3[Thông thường: Bạn đã tắt AI]
    D -- Có --> E{Camera có, được cấp quyền, máy đủ nhanh?}
    E -- Không --> N4[Thông thường: lý do camera]
    E -- Có --> AI[Chế độ AI]
    N1 --> Z([Ghi chế độ và lý do vào buổi])
    N2 --> Z
    N3 --> Z
    N4 --> Z
    AI --> Z
```

## 10. Hoạt động — Xác định kết quả khi kết thúc buổi

```mermaid
flowchart TD
    A([Kết thúc hoặc Lưu phần đã tập]) --> B{Có hiệp nào của bài chính?}
    B -- Không --> X[CANCELLED, không đẩy con trỏ]
    B -- Có --> C{Mọi bài chính đều có hiệp và không bài chính nào bị bỏ?}
    C -- Có --> D[COMPLETED]
    C -- Không --> E[PARTIAL]
    D --> F{Nguồn PLAN?}
    E --> F
    F -- Không --> H[Lưu buổi thêm]
    F -- Có --> G{Ngày bắt đầu đã có buổi kế hoạch khác?}
    G -- Có --> H2[Lưu thành buổi thêm, báo người tập]
    G -- Không --> I[Chức năng 1 đẩy con trỏ]
    H --> J([Phát sự kiện TrainingFinished])
    H2 --> J
    I --> J
```
