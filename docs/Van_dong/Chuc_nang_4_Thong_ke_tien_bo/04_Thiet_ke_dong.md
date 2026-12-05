# Chức năng 4 — Thiết kế động

Gồm 6 biểu đồ tuần tự, 2 biểu đồ trạng thái và 2 biểu đồ hoạt động.

## 1. Tuần tự — Xem thống kê tuần (UC4.1)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant App as Android / Web
    participant C as ProgressController
    participant F as ProgressFacade
    participant P as WeekPeriod
    participant SS as SessionStats
    participant SC as StreakCalculator
    participant WT as WeekTargetService
    participant K as KcalReport
    participant R as StatsRepository

    U->>App: Mở Tiến độ
    App->>C: GET /progress?period=WEEK
    C->>F: overview(user, WEEK, hôm nay)
    F->>P: range và buckets
    P-->>F: Thứ Hai đến Chủ nhật, 7 cột ngày
    F->>SS: count(user, range)
    SS->>R: Buổi COMPLETED, PARTIAL chưa xóa
    R-->>SS: Danh sách buổi
    SS-->>F: Số buổi, thời lượng, số ngày có tập
    F->>WT: targetOf(user, tuần này)
    WT-->>F: 3
    F->>SC: weeks(user, hôm nay)
    SC-->>F: Chuỗi 3 tuần
    F->>K: daily(user, range)
    K-->>F: kcal ước tính theo ngày hoặc rỗng
    F-->>C: Overview
    C-->>App: JSON
    App->>U: Tuần này 2/3, 46 phút, chuỗi 3 tuần, khoảng 120 kcal ước tính
```

## 2. Tuần tự — Điều chỉnh sau khi buổi kế hoạch kết thúc (UC4.4)

```mermaid
sequenceDiagram
    participant EV as TrainingEvents
    participant L as AdjustmentListener
    participant AS as AdjustmentService
    participant AR as AdjustmentRepository
    participant PR as PainRule
    participant HR as HardTwiceRule
    participant ER as EasyTwiceRule
    participant DA as DecreaseAction
    participant PG as PlanGateway

    EV->>L: TrainingFinished buổi 6, Khó, không đau
    L->>AS: onTrainingFinished(event)
    AS->>AR: Đã có điều chỉnh cho buổi này?
    AR-->>AS: Chưa
    AS->>AS: Dựng ngữ cảnh: hai buổi kế hoạch gần nhất, điều chỉnh trước
    AS->>PR: evaluate(ctx)
    PR->>HR: Không đau, chuyển tiếp
    HR->>HR: Buổi 5 Khó, buổi 6 Khó, qua thời gian chờ
    HR-->>AS: DECREASE, HARD_TWICE
    AS->>PG: remainingItems(plan)
    PG-->>AS: Bài chính của buổi 7 đến 11, bỏ buổi kiểm tra
    AS->>DA: plan(ctx, items)
    DA-->>AS: squat 12 thành 9, chống tường 10 thành 8
    AS->>PG: applyChanges(plan, changes, version)
    PG-->>AS: Đã cập nhật
    AS->>AR: Lưu điều chỉnh APPLIED và các thay đổi
    AS-->>EV: Thông báo cho màn tổng kết
    Note over ER: Không được gọi vì HardTwiceRule đã quyết định
```

## 3. Tuần tự — Hoàn tác điều chỉnh (UC4.4 luồng phụ)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant App as Android / Web
    participant C as ProgressController
    participant AS as AdjustmentService
    participant AR as AdjustmentRepository
    participant PG as PlanGateway

    U->>App: Bấm Hoàn tác
    App->>C: POST /adjustments/id/undo
    C->>AS: undo(user, id)
    AS->>AR: Đọc điều chỉnh và các thay đổi
    alt Không còn APPLIED hoặc kế hoạch không còn ACTIVE
        AS-->>App: 409 không còn áp dụng
    else APPLIED
        AS->>PG: Đọc giá trị hiện tại của từng mục
        loop Mỗi thay đổi
            alt Mục còn PENDING và giá trị hiện tại bằng after_value
                AS->>AS: Đưa vào danh sách trả lại
            else Đã tập hoặc đã bị sửa sau đó
                AS->>AS: Bỏ qua, ghi vào danh sách giữ nguyên
            end
        end
        AS->>PG: applyChanges(trả lại before_value)
        AS->>AR: Đánh dấu reverted, trạng thái UNDONE
        AS-->>App: Đã hoàn tác, kèm mục giữ nguyên
        App->>U: Đã trả lại khối lượng cũ
    end
```

## 4. Tuần tự — Kế hoạch hoàn thành và gợi ý lên mốc (UC4.5)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant EV as TrainingEvents
    participant LS as LevelSuggestionService
    participant TE as TestEvaluator
    participant LP as LevelPolicy
    participant SR as SuggestionRepository
    participant App as Android / Web
    participant PG as PlanGateway

    EV->>LS: TrainingFinished buổi 12 kiểm tra, kế hoạch COMPLETED
    LS->>TE: evaluate(plan)
    TE-->>LS: squat 15/15 AI, chống tường 12/12 AI, plank gối 30/30 AI
    LS->>LP: suggest(kết quả, BEGINNER, 0 lần làm lại)
    LP-->>LS: LEVEL_UP lên MEDIUM
    LS->>SR: Lưu gợi ý PENDING, hết hạn sau 14 ngày
    LS-->>App: Gợi ý trên màn tổng kết
    App->>U: Bạn đạt mọi chỉ tiêu, lên Medium?
    U->>App: Đồng ý
    App->>LS: decide(id, ACCEPT)
    LS->>PG: openReplan(user, MEDIUM)
    PG-->>App: Đề xuất Medium · Giảm mỡ của Chức năng 1
    U->>App: Xác nhận kế hoạch mới
    App->>PG: startPlan (Chức năng 1)
    PG-->>LS: Kế hoạch mới đã tạo
    LS->>SR: ACCEPTED, new_plan_id
```

## 5. Tuần tự — Cung cấp kcal cho B và thẻ màn chung (UC4.7)

```mermaid
sequenceDiagram
    participant B as Hệ thống B
    participant H as Màn chung Hôm nay
    participant IC as IntegrationController
    participant A as Phiên A
    participant K as KcalReport
    participant F as ProgressFacade
    participant R as StatsRepository

    B->>IC: GET /integration/kcal?from=2026-12-01&to=2026-12-07
    IC->>A: Xác minh phiên, lấy userId
    IC->>K: daily(user, range)
    K->>R: Tổng kcal_estimate theo started_on
    R-->>K: 3 ngày có tập
    K-->>IC: Danh sách ngày, kcal, estimated true
    IC-->>B: JSON có phương pháp MET × cân nặng × thời gian
    H->>IC: GET /integration/cards
    IC->>A: Xác minh phiên
    IC->>F: cards(user, hôm nay)
    F-->>IC: Buổi hôm nay và tiến độ tuần
    IC-->>H: Thẻ Hôm nay, thẻ Tiến độ
```

## 6. Tuần tự — Thống kê Admin (UC4.6)

```mermaid
sequenceDiagram
    actor AD as Admin
    participant W as Web quản trị
    participant C as AdminStatsController
    participant A as Phiên A và quyền Admin
    participant S as AdminStatsService
    participant R as StatsRepository

    AD->>W: Mở Thống kê Vận động, chọn tháng 12
    W->>C: GET /api/admin/workout/stats/exercises
    C->>A: Xác minh phiên và vai trò Admin
    alt Không phải Admin
        C-->>W: 403
    else Admin
        C->>S: exerciseUsage(tháng 12)
        S->>R: Đếm buổi, hiệp, người tập, hiệp AI theo bài và biến thể
        R-->>S: Số tổng hợp
        S->>S: Thay nhóm dưới 3 người bằng nhỏ hơn 3
        S-->>C: Bảng bài tập
        C-->>W: JSON
        W->>C: GET /stats/programs
        C->>S: programUsage(tháng 12)
        S-->>W: ACTIVE, tỷ lệ hoàn thành, tỷ lệ đạt kiểm tra
        W->>AD: Hai bảng và biểu đồ
    end
```

## 7. Trạng thái — Điều chỉnh khối lượng

```mermaid
stateDiagram-v2
    [*] --> APPLIED : luật khớp, đã áp lên buổi còn lại
    APPLIED --> UNDONE : người tập hoàn tác
    APPLIED --> CLOSED : kế hoạch hoàn thành hoặc bị thay
    UNDONE --> CLOSED : kế hoạch hoàn thành hoặc bị thay
    CLOSED --> [*]
```

## 8. Trạng thái — Gợi ý mốc

```mermaid
stateDiagram-v2
    [*] --> PENDING : kế hoạch hoàn thành hoặc xong làm lại kiểm tra
    PENDING --> ACCEPTED : Đồng ý và xác nhận kế hoạch mới
    PENDING --> DISMISSED : Không, cảm ơn
    PENDING --> EXPIRED : quá 14 ngày
    PENDING --> PENDING : Để sau
    PENDING --> DISMISSED : làm lại kiểm tra, sinh gợi ý mới
    ACCEPTED --> [*]
    DISMISSED --> [*]
    EXPIRED --> [*]
```

## 9. Hoạt động — Xét luật điều chỉnh

```mermaid
flowchart TD
    A([Buổi kết thúc]) --> B{Nguồn PLAN và kế hoạch ACTIVE?}
    B -- Không --> Z([Không điều chỉnh])
    B -- Có --> C{Buổi này đã có điều chỉnh?}
    C -- Có --> Z
    C -- Không --> D{Có báo đau?}
    D -- Có --> DEC[Giảm, lý do PAIN, thêm 30 giây nghỉ buổi kế tiếp]
    D -- Không --> E{Hai buổi kế hoạch gần nhất đều Khó?}
    E -- Có --> F{Đã qua 2 buổi từ lần giảm trước?}
    F -- Có --> DEC2[Giảm, lý do HARD_TWICE]
    F -- Không --> Z
    E -- Không --> G{Hai buổi gần nhất đều Dễ, Hoàn thành, đạt đủ số?}
    G -- Không --> Z
    G -- Có --> H{Đã qua 2 buổi từ lần tăng trước?}
    H -- Không --> Z
    H -- Có --> INC[Tăng ×1,1, lý do EASY_TWICE]
    DEC --> I[Với mỗi bài chính ở buổi còn lại: lần đầu ×0,8, đã giảm thì lùi biến thể]
    DEC2 --> I
    INC --> J[Với mỗi bài chính ở buổi còn lại: ×1,1, tối thiểu +1 lần hoặc +5 giây]
    I --> K[Áp qua Chức năng 1, lưu trước/sau]
    J --> K
    K --> L{Đã có 3 lần giảm trong kế hoạch?}
    L -- Có --> M[Sinh gợi ý LEVEL_DOWN]
    L -- Không --> N([Báo người tập, có Hoàn tác])
    M --> N
```

## 10. Hoạt động — Xác định gợi ý mốc

```mermaid
flowchart TD
    A([Kế hoạch COMPLETED hoặc xong làm lại kiểm tra]) --> B[Lấy hiệp tốt nhất từng bài kiểm tra, qua mọi lần làm]
    B --> C{Mọi bài đều có kết quả Đo bởi AI?}
    C -- Không --> D{Đã làm lại dưới 2 lần?}
    D -- Có --> RT[RETAKE_TEST: mời làm lại bằng AI]
    D -- Không --> RP[REPEAT: lặp lại chương trình]
    C -- Có --> E{Mọi bài đạt chỉ tiêu?}
    E -- Không --> RP
    E -- Có --> F{Mốc hiện tại là Advanced?}
    F -- Có --> CG[CONGRATULATE: gợi ý đổi mục tiêu hoặc lặp lại]
    F -- Không --> UP[LEVEL_UP lên mốc kế tiếp]
    RT --> S([Lưu gợi ý PENDING 14 ngày])
    RP --> S
    CG --> S
    UP --> S
```
