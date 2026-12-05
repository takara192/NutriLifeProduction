# Chức năng 4 — Thiết kế tĩnh

Gồm: lớp thực thể, lớp thiết kế (có mẫu thiết kế), API, sơ đồ CSDL và mô tả bảng. Thống kê **tính khi đọc** từ dữ liệu của Chức năng 1–3. Chức năng này chỉ thêm bảng cho điều chỉnh, gợi ý mốc và mục tiêu tuần.

## 1. Biểu đồ lớp thực thể

```mermaid
classDiagram
    direction LR

    class TrainingPlan {
        <<Chức năng 1>>
        +String id
        +PlanStatus status
        +Level level
    }
    class PlanItem {
        <<Chức năng 1>>
        +int sets
        +int target
        +int restSeconds
        +String variantCode
    }
    class Training {
        <<Chức năng 2>>
        +TrainingStatus status
        +Feeling feeling
        +String painArea
    }

    class Adjustment {
        +String id
        +String userId
        +String planId
        +AdjustmentKind kind
        +AdjustmentReason reason
        +String triggerTrainingId
        +AdjustmentStatus status
        +DateTime createdAt
        +DateTime undoneAt
    }
    class AdjustmentChange {
        +String planSessionId
        +Format format
        +int position
        +ChangeField field
        +String beforeValue
        +String afterValue
        +boolean reverted
    }
    class LevelSuggestion {
        +String id
        +String userId
        +String planId
        +SuggestionKind kind
        +Level fromLevel
        +Level toLevel
        +Json testSummary
        +SuggestionStatus status
        +DateTime createdAt
        +DateTime expiresAt
        +DateTime decidedAt
        +String newPlanId
    }
    class WeekTarget {
        +String userId
        +Date weekStart
        +int target
    }

    TrainingPlan "1" -- "*" Adjustment
    Adjustment "1" *-- "1..*" AdjustmentChange
    AdjustmentChange "*" --> "1" PlanItem : sửa
    Training "1" <-- "*" Adjustment : kích hoạt bởi
    TrainingPlan "1" -- "*" LevelSuggestion
```

Kiểu liệt kê:

| Kiểu | Giá trị |
| --- | --- |
| AdjustmentKind | DECREASE, INCREASE |
| AdjustmentReason | PAIN, HARD_TWICE, EASY_TWICE |
| AdjustmentStatus | APPLIED, UNDONE, CLOSED (kế hoạch đã thay/hoàn thành) |
| ChangeField | TARGET, SETS, REST, VARIANT |
| SuggestionKind | LEVEL_UP, REPEAT, RETAKE_TEST, LEVEL_DOWN, CONGRATULATE |
| SuggestionStatus | PENDING, ACCEPTED, DISMISSED, EXPIRED |

## 2. Lớp thiết kế

| Mẫu | Lớp | Lý do |
| --- | --- | --- |
| **Facade** | `ProgressFacade` | Màn Tiến độ cần nhiều nguồn (buổi, hiệp, phân tích, kế hoạch, hồ sơ, gợi ý). Facade cho client **một điểm gọi** và giấu các bộ tính bên trong |
| **Strategy** | `PeriodStrategy` (`WeekPeriod`, `MonthPeriod`, `YearPeriod`) | Cách chia kỳ và nhóm cột khác nhau. Thêm kỳ mới (quý) không sửa bộ tính |
| **Strategy** | `AdjustmentRule` (`PainRule`, `HardTwiceRule`, `EasyTwiceRule`) và `AdjustmentAction` (`DecreaseAction`, `IncreaseAction`) | Luật điều chỉnh tách khỏi cách áp dụng. Đổi ngưỡng hoặc thêm luật không đụng phần còn lại |
| **Chain of Responsibility** | Các `AdjustmentRule` xếp thành chuỗi theo ưu tiên đau → khó → dễ | Luật đầu tiên khớp sẽ quyết định. Tránh hai điều chỉnh ngược chiều trong cùng một buổi |
| **Observer** | `AdjustmentListener`, `LevelSuggestionListener` đăng ký `TrainingEvents` của Chức năng 2 | Chức năng 4 phản ứng khi buổi kết thúc mà Chức năng 2 không phụ thuộc vào nó |
| **Adapter** | `PlanGateway` (dùng lại từ Chức năng 2) | Áp điều chỉnh và mở lập lại kế hoạch qua giao diện của Chức năng 1 |

```mermaid
classDiagram
    direction TB

    class ProgressController {
        +overview(period, from)
        +exercise(code, period, from)
        +tests()
        +undoAdjustment(id)
        +decideSuggestion(id, decision)
    }
    class AdminStatsController {
        +exercises(period, from)
        +programs(period, from)
    }
    class IntegrationController {
        +dailyKcal(from, to)
        +homeCard()
        +progressCard()
    }

    class ProgressFacade {
        +overview(user, period, from) Overview
        +exerciseDetail(user, code, period, from) ExerciseStats
        +tests(user) List~TestResult~
        +cards(user, today) Cards
    }
    class PeriodStrategy {
        <<interface>>
        +range(from) DateRange
        +buckets(range) List~Bucket~
    }
    class WeekPeriod
    class MonthPeriod
    class YearPeriod
    class SessionStats {
        +count(user, range) SessionSummary
    }
    class StreakCalculator {
        +weeks(user, today) int
    }
    class QualityCalculator {
        +byWeek(user, exercise, range) List~QualityPoint~
        +topFaults(user, exercise, range) List~FaultStat~
    }
    class TestEvaluator {
        +evaluate(plan) TestResult
        +compare(a, b) Comparison
    }
    class KcalReport {
        +daily(user, range) List~DayKcal~
    }
    class WeekTargetService {
        +targetOf(user, weekStart) int
    }

    class AdjustmentService {
        +onTrainingFinished(event) Adjustment
        +undo(user, id)
    }
    class AdjustmentRule {
        <<interface>>
        +setNext(rule) AdjustmentRule
        +evaluate(ctx) AdjustmentDecision
    }
    class PainRule
    class HardTwiceRule
    class EasyTwiceRule
    class AdjustmentAction {
        <<interface>>
        +plan(ctx, items) List~AdjustmentChange~
    }
    class DecreaseAction
    class IncreaseAction

    class LevelSuggestionService {
        +onPlanCompleted(event) LevelSuggestion
        +decide(user, id, decision)
        +expireOld(now)
    }
    class LevelPolicy {
        +suggest(testResult, level, retakes) SuggestionKind
    }
    class AdminStatsService {
        +exerciseUsage(range) List~ExerciseUsage~
        +programUsage(range) List~ProgramUsage~
    }

    class TrainingListener {
        <<Chức năng 2>>
    }
    class AdjustmentListener
    class LevelSuggestionListener
    class PlanGateway {
        <<Chức năng 1>>
        +remainingItems(planId) List~PlanItem~
        +applyChanges(planId, changes)
        +openReplan(userId, level)
    }
    class StatsRepository
    class AdjustmentRepository
    class SuggestionRepository

    ProgressController --> ProgressFacade
    ProgressController --> AdjustmentService
    ProgressController --> LevelSuggestionService
    IntegrationController --> ProgressFacade
    IntegrationController --> KcalReport
    AdminStatsController --> AdminStatsService

    ProgressFacade --> PeriodStrategy
    ProgressFacade --> SessionStats
    ProgressFacade --> StreakCalculator
    ProgressFacade --> QualityCalculator
    ProgressFacade --> TestEvaluator
    ProgressFacade --> KcalReport
    StreakCalculator --> WeekTargetService
    PeriodStrategy <|.. WeekPeriod
    PeriodStrategy <|.. MonthPeriod
    PeriodStrategy <|.. YearPeriod
    SessionStats --> StatsRepository
    QualityCalculator --> StatsRepository
    TestEvaluator --> StatsRepository
    KcalReport --> StatsRepository
    AdminStatsService --> StatsRepository

    TrainingListener <|.. AdjustmentListener
    TrainingListener <|.. LevelSuggestionListener
    AdjustmentListener --> AdjustmentService
    LevelSuggestionListener --> LevelSuggestionService
    AdjustmentService --> AdjustmentRule
    AdjustmentRule <|.. PainRule
    AdjustmentRule <|.. HardTwiceRule
    AdjustmentRule <|.. EasyTwiceRule
    AdjustmentService --> AdjustmentAction
    AdjustmentAction <|.. DecreaseAction
    AdjustmentAction <|.. IncreaseAction
    AdjustmentService --> PlanGateway
    AdjustmentService --> AdjustmentRepository
    LevelSuggestionService --> TestEvaluator
    LevelSuggestionService --> LevelPolicy
    LevelSuggestionService --> PlanGateway
    LevelSuggestionService --> SuggestionRepository
```

Màn hình: `ProgressOverview` (UC4.1), `ExerciseProgress` (UC4.2), `TestResults` (UC4.3), thông báo điều chỉnh trong `SummaryScreen` của Chức năng 2 và `AdjustmentHistory` (UC4.4), `LevelSuggestionCard` (UC4.5), `AdminWorkoutStats` trên web (UC4.6).

### API dự kiến

| Phương thức | Đường dẫn | Use case |
| --- | --- | --- |
| GET | `/api/workout/progress?period=WEEK&from=2026-12-01` | UC4.1 |
| GET | `/api/workout/progress/exercises/:code?period=MONTH&from=…` | UC4.2 |
| GET | `/api/workout/progress/tests` | UC4.3 |
| GET, POST | `/api/workout/adjustments`, `/adjustments/:id/undo` | UC4.4 |
| GET, POST | `/api/workout/suggestions`, `/suggestions/:id/decision` | UC4.5 |
| GET | `/api/admin/workout/stats/exercises`, `/stats/programs` | UC4.6 |
| GET | `/api/workout/integration/kcal?from&to`, `/integration/cards` | UC4.7 |

## 3. Cơ sở dữ liệu

### 3.1. Sơ đồ quan hệ

```mermaid
erDiagram
    workout_plans ||--o{ workout_adjustments : "được điều chỉnh"
    workout_trainings ||--o{ workout_adjustments : "kích hoạt"
    workout_adjustments ||--|{ workout_adjustment_changes : "gồm"
    workout_plan_items ||--o{ workout_adjustment_changes : "sửa"
    workout_plans ||--o{ workout_level_suggestions : "sinh"
    workout_plans |o--o| workout_level_suggestions : "kế hoạch mới"
    workout_profiles ||--o{ workout_week_targets : "mục tiêu tuần"

    workout_adjustments {
        char id PK
        varchar user_id
        char plan_id FK
        varchar kind "DECREASE INCREASE"
        varchar reason "PAIN HARD_TWICE EASY_TWICE"
        char trigger_training_id FK
        varchar status "APPLIED UNDONE CLOSED"
        datetime created_at
        datetime undone_at
    }
    workout_adjustment_changes {
        char adjustment_id PK
        char plan_session_id PK
        char format PK
        tinyint position PK
        varchar field PK "TARGET SETS REST VARIANT"
        varchar before_value
        varchar after_value
        boolean reverted
    }
    workout_level_suggestions {
        char id PK
        varchar user_id
        char plan_id FK
        varchar kind
        varchar from_level
        varchar to_level
        json test_summary "chỉ tiêu và kết quả từng bài"
        varchar status
        datetime created_at
        datetime expires_at
        datetime decided_at
        char new_plan_id FK
    }
    workout_week_targets {
        varchar user_id PK
        date week_start PK "thứ Hai"
        tinyint target
    }
```

### 3.2. Mô tả bảng

| Bảng | Vai trò | Khóa và ràng buộc chính |
| --- | --- | --- |
| `workout_adjustments` | Một lần điều chỉnh | Chỉ mục `(plan_id, created_at)` để xét thời gian chờ (TB-11). UNIQUE `trigger_training_id` để một buổi chỉ sinh tối đa một điều chỉnh, kể cả khi sự kiện được gửi lại |
| `workout_adjustment_changes` | Giá trị trước/sau từng mục | PK gồm mục kế hoạch và trường. `reverted` bật khi hoàn tác thành công cho mục đó |
| `workout_level_suggestions` | Gợi ý mốc | UNIQUE `(plan_id, kind)` khi `status='PENDING'` (cột sinh như KH-1) để mỗi kế hoạch chỉ có một gợi ý đang chờ. `test_summary` chụp kết quả lúc xét |
| `workout_week_targets` | Mục tiêu số buổi của từng tuần | Ghi khi người tập có buổi đầu tiên trong tuần hoặc khi đọc thống kê tuần đó lần đầu, lấy số buổi/tuần của hồ sơ. Không sửa lại sau khi đã ghi (TB-15) |

Chỉ mục bổ sung cho bảng của Chức năng 2–3 để thống kê nhanh:
- `workout_trainings (user_id, status, started_on)` cho UC4.1.
- `workout_training_exercises (exercise_code, variant_code)` cho UC4.2 và Admin.
- `workout_set_analyses (analyzer_code, profile_version)` để đánh dấu đổi cách chấm.

### 3.3. Ghi chú thiết kế

- **Không có bảng thống kê tổng hợp.** Dữ liệu một người tập nhỏ (vài trăm buổi), tính khi đọc là đủ và luôn khớp với nhật ký sau khi sửa/xóa. Thống kê Admin nếu chậm thì mới thêm bảng tổng hợp theo ngày.
- **Điều chỉnh sửa kế hoạch qua Chức năng 1.** `AdjustmentService` không ghi thẳng vào `workout_plan_items`. Nó gọi `PlanGateway.applyChanges`, nơi kiểm tra KH-2 (khóa buổi kiểm tra), buổi đã tập và phiên bản kế hoạch (KH-14).
- **Đánh dấu mục đã điều chỉnh.** Mục được sửa giữ cờ `modified` của Chức năng 1, nên "Khôi phục theo đề xuất" ở Chức năng 1 vẫn trả về bản gốc lúc tạo kế hoạch.
- **Riêng tư.** API của người tập lọc theo `user_id` từ phiên A. API Admin chỉ trả số tổng hợp.
