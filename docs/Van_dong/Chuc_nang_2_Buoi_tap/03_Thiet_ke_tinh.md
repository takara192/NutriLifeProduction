# Chức năng 2 — Thiết kế tĩnh

Gồm: lớp thực thể, lớp thiết kế phía client và server (có mẫu thiết kế), sơ đồ CSDL và mô tả bảng. Tên lớp và bảng dùng tiếng Anh cho khớp code. Bảng thư viện và kế hoạch lấy theo migration 010 và 011.

Bảng cũ `workouts` và `training_sessions` (migration 007, 008) là của bản trước. Thiết kế này dùng **bảng mới tiền tố `workout_training`** để không đụng dữ liệu cũ.

## 1. Biểu đồ lớp thực thể

```mermaid
classDiagram
    direction LR

    class PlanSession {
        +String id
        +int seqNo
        +PlanSessionStatus status
        +String workoutId
    }
    class CustomSet {
        +String id
        +String name
    }
    class Variant {
        +String exerciseCode
        +String code
        +Measurement measurement
        +Json details
    }

    class Training {
        +String id
        +String userId
        +TrainingSource source
        +SessionLength length
        +TrainingStatus status
        +boolean paused
        +Date startedOn
        +DateTime startedAt
        +DateTime endedAt
        +int activeSeconds
        +String controllerDeviceId
        +int controlEpoch
        +int cursorExercise
        +int cursorSet
        +Feeling feeling
        +String painArea
        +String note
        +Decimal kcalEstimate
        +boolean extraByConflict
        +int version
        +DateTime deletedAt
    }
    class TrainingExercise {
        +int position
        +String itemKey
        +Category category
        +Measurement measurement
        +int plannedSets
        +int target
        +int restSeconds
        +Mode mode
        +String modeReason
        +ExerciseStatus status
        +Json snapshot
    }
    class TrainingSet {
        +String clientSetId
        +int setNo
        +Side side
        +int plannedValue
        +int machineValue
        +int confirmedValue
        +ResultSource source
        +int durationSeconds
        +DateTime endedAt
        +DateTime editedAt
    }
    class SetAnalysis {
        <<Chức năng 3>>
    }

    Training "1" *-- "1..*" TrainingExercise
    TrainingExercise "1" *-- "*" TrainingSet
    TrainingSet "1" -- "0..1" SetAnalysis
    PlanSession "0..1" <-- "*" Training : nguồn PLAN
    CustomSet "0..1" <-- "*" Training : nguồn CUSTOM_SET
    Variant "1" <-- "*" TrainingExercise
```

Kiểu liệt kê:

| Kiểu | Giá trị |
| --- | --- |
| TrainingSource | PLAN, CUSTOM_SET, FREE, TEST_RETAKE |
| TrainingStatus | IN_PROGRESS, COMPLETED, PARTIAL, CANCELLED |
| Mode | NORMAL, AI |
| ExerciseStatus | PENDING, DONE, SKIPPED |
| ResultSource | PLAN (Theo kế hoạch), AI (Đo bởi AI) |
| Feeling | EASY, OK, HARD |
| Side | BOTH, LEFT, RIGHT |
| Category, Measurement, SessionLength | Như Bước 1 và Chức năng 1 |

`machineValue` chỉ có khi `source = AI`. Với hiệp Thông thường, `machineValue` rỗng, `confirmedValue` là số theo kế hoạch hoặc số đã chỉnh giảm.

## 2. Lớp thiết kế phía client (Android và web)

Phần chạy buổi nằm ở client vì cần chạy mượt và offline. Android (Kotlin) và web (TypeScript) cài **cùng mô hình** dưới đây.

| Mẫu | Lớp | Lý do |
| --- | --- | --- |
| **State** | `TrainingRunner` + `RunnerState` (`Preparing`, `Intro`, `Ready`, `Performing`, `Resting`, `Paused`, `Summary`) | Mỗi trạng thái nhận các sự kiện khác nhau (hết giờ, bấm nút, mất quyền). Đặt luật vào từng lớp trạng thái thay cho nhiều `if/switch`, và khớp với biểu đồ trạng thái trong báo cáo |
| **Template Method** | `ExerciseRunner.runSet()` gồm `intro → countdown → perform → collectResult → rest`. Lớp con `NormalRepsRunner`, `NormalTimedRunner`, `AiExerciseRunner` (Chức năng 3) chỉ cài `perform` và `collectResult` | Mọi bài đi chung một khuôn. Thêm chế độ AI không phải viết lại luồng nghỉ, 3-2-1, lưu hiệp |
| **Command** | `TrainingCommand` (`StartCommand`, `RecordSetCommand`, `AdjustSetCommand`, `PauseCommand`, `ResumeCommand`, `SkipExerciseCommand`, `SwitchModeCommand`, `FinishCommand`, `CancelCommand`) | Mỗi thao tác là một đối tượng có mã riêng. Có thể **xếp hàng, gửi lại, chống trùng** khi offline hoặc mạng chập chờn (BT-5, UC2.5) |
| **Factory Method** | `ModeResolver` + `ExerciseRunnerFactory` | Chọn chế độ từng bài theo mục 4 nghiệp vụ và tạo runner tương ứng |

```mermaid
classDiagram
    direction TB

    class TrainingRunner {
        -RunnerState state
        -TrainingSnapshot snapshot
        -ExerciseRunner current
        +handle(event)
        +changeState(next)
        +dispatch(command)
    }
    class RunnerState {
        <<abstract>>
        +onEnter(runner)
        +onTimerEnd(runner)
        +onPause(runner)
        +onResume(runner)
        +onControlLost(runner)
    }
    class PreparingState
    class IntroState
    class ReadyState
    class PerformingState
    class RestingState
    class PausedState
    class SummaryState

    class ExerciseRunner {
        <<abstract>>
        +runSet(setNo)
        #intro()
        #countdown()
        #perform()*
        #collectResult() SetResult*
        #rest()
    }
    class NormalRepsRunner {
        -int tempoSeconds
        #perform()
        #collectResult() SetResult
    }
    class NormalTimedRunner {
        #perform()
        #collectResult() SetResult
    }
    class AiExerciseRunner {
        <<Chức năng 3>>
        #perform()
        #collectResult() SetResult
    }

    class ModeResolver {
        +resolve(exercise, device, prefs) ModeDecision
    }
    class ExerciseRunnerFactory {
        +create(exercise, decision) ExerciseRunner
    }

    class TrainingCommand {
        <<interface>>
        +String commandId
        +int controlEpoch
        +applyLocal(runner)
        +toRequest() ApiRequest
    }
    class RecordSetCommand
    class AdjustSetCommand
    class PauseCommand
    class SkipExerciseCommand
    class SwitchModeCommand
    class FinishCommand
    class CancelCommand

    class CommandQueue {
        +enqueue(cmd)
        +flush()
        +pending() List~TrainingCommand~
    }
    class OfflineStore {
        +savePlanCache()
        +saveMedia(variant)
        +saveQueue(cmds)
    }
    class TrainingApi {
        +start(req)
        +send(cmd)
        +takeOver(trainingId)
        +finish(req)
    }
    class Clock {
        +activeSeconds() int
        +pause()
        +resume()
    }

    TrainingRunner o-- RunnerState
    RunnerState <|-- PreparingState
    RunnerState <|-- IntroState
    RunnerState <|-- ReadyState
    RunnerState <|-- PerformingState
    RunnerState <|-- RestingState
    RunnerState <|-- PausedState
    RunnerState <|-- SummaryState

    TrainingRunner --> ExerciseRunnerFactory
    ExerciseRunnerFactory --> ModeResolver
    ExerciseRunnerFactory ..> ExerciseRunner : tạo
    ExerciseRunner <|-- NormalRepsRunner
    ExerciseRunner <|-- NormalTimedRunner
    ExerciseRunner <|-- AiExerciseRunner

    TrainingRunner --> CommandQueue
    TrainingRunner --> Clock
    TrainingCommand <|.. RecordSetCommand
    TrainingCommand <|.. AdjustSetCommand
    TrainingCommand <|.. PauseCommand
    TrainingCommand <|.. SkipExerciseCommand
    TrainingCommand <|.. SwitchModeCommand
    TrainingCommand <|.. FinishCommand
    TrainingCommand <|.. CancelCommand
    CommandQueue --> TrainingApi
    CommandQueue --> OfflineStore
```

Màn hình: `PrepareScreen` (UC2.1), `ExerciseScreen` và `RestScreen` (UC2.2, UC2.3), `ResumeDialog` và `ViewerScreen` (UC2.4), `OfflineStatus` (UC2.5), `SummaryScreen` (UC2.6), `TrainingLog` và `TrainingDetail` (UC2.7).

## 3. Lớp thiết kế phía server

Server không chạy đồng hồ. Server **giữ sự thật** về buổi: ai điều khiển, hiệp nào đã lưu, buổi kết thúc thế nào.

| Mẫu | Lớp | Lý do |
| --- | --- | --- |
| **Facade** (nhỏ) | `TrainingService` | Một điểm vào cho controller. Bên trong phối hợp kiểm tra quyền điều khiển, chống trùng, chốt buổi, gọi Chức năng 1 và 4 |
| **Observer** | `TrainingEvents` phát `TrainingFinished`. `PlanProgressListener` (gọi `PlanService.advance` của Chức năng 1), `AdjustmentListener` (Chức năng 4) đăng ký | Chức năng 2 không phụ thuộc trực tiếp vào luật điều chỉnh. Thêm người nghe mới (ví dụ gửi kcal cho B) không sửa `TrainingService` |
| **Adapter** | `PlanGateway` ← `PlanServiceAdapter`, `AccountGateway` (dùng lại từ Chức năng 1) | Chức năng 2 chỉ phụ thuộc giao diện cần dùng của Chức năng 1 và A |
| **Strategy** (dùng lại) | `SessionLengthPolicy` của Chức năng 1 | Chọn FULL/SHORT/Dài khi chụp nội dung buổi kế hoạch |

```mermaid
classDiagram
    direction TB

    class TrainingController {
        +start(req)
        +recordSet(id, req)
        +adjustSet(id, setId, req)
        +control(id, action)
        +takeOver(id, deviceId)
        +finish(id, req)
        +cancel(id)
        +current()
        +log(filter)
        +detail(id)
        +edit(id, req)
        +remove(id)
        +sync(batch)
    }

    class TrainingService {
        +start(user, req) Training
        +recordSet(user, id, set) TrainingSet
        +adjustSet(user, id, setId, value)
        +pause(user, id)
        +resume(user, id)
        +skipExercise(user, id, position)
        +switchMode(user, id, position, mode)
        +takeOver(user, id, deviceId) Training
        +finish(user, id, feedback) Training
        +cancel(user, id)
        +sync(user, commands) SyncResult
    }
    class TrainingRules {
        +outcomeOf(training) TrainingStatus
        +checkController(training, deviceId, epoch)
        +checkActiveSeconds(old, new, elapsed)
        +canResume(training, today) boolean
        +canEditLog(training, now) boolean
    }
    class SnapshotFactory {
        +fromPlanSession(planSession, length) TrainingDraft
        +fromCustomSet(set) TrainingDraft
        +fromFreeSelection(items) TrainingDraft
    }
    class KcalEstimator {
        +estimate(training, weightKg) Decimal
    }
    class PreviousComparison {
        +compare(training) Comparison
    }

    class TrainingEvents {
        +subscribe(listener)
        +publish(event)
    }
    class TrainingListener {
        <<interface>>
        +onFinished(event)
    }
    class PlanProgressListener
    class AdjustmentListener {
        <<Chức năng 4>>
    }

    class PlanGateway {
        <<interface>>
        +nextSession(userId, today) PlanSessionView
        +canStartToday(userId, today) boolean
        +advance(userId, outcome)
    }
    class PlanServiceAdapter
    class SessionLengthPolicy {
        <<Chức năng 1>>
    }
    class AccountGateway {
        <<Chức năng 1>>
    }

    class TrainingRepository {
        +insert(training)
        +findActive(userId)
        +lockForUpdate(id)
        +upsertSet(set)
        +finish(id, result)
    }
    class CommandLog {
        +seen(userId, commandId) Result
        +remember(userId, commandId, hash, result)
    }

    TrainingController --> TrainingService
    TrainingService --> TrainingRules
    TrainingService --> SnapshotFactory
    TrainingService --> KcalEstimator
    TrainingService --> PreviousComparison
    TrainingService --> TrainingRepository
    TrainingService --> CommandLog
    TrainingService --> TrainingEvents
    TrainingService --> PlanGateway
    TrainingService --> AccountGateway
    SnapshotFactory --> SessionLengthPolicy
    SnapshotFactory --> PlanGateway
    TrainingEvents o-- TrainingListener
    TrainingListener <|.. PlanProgressListener
    TrainingListener <|.. AdjustmentListener
    PlanProgressListener --> PlanGateway
    PlanGateway <|.. PlanServiceAdapter
```

API dự kiến (cùng tiền tố `/api/workout`):

| Phương thức | Đường dẫn | Use case |
| --- | --- | --- |
| POST | `/trainings` | UC2.1, mã buổi có thể do client sinh (offline) |
| GET | `/trainings/current` | UC2.4 |
| PUT | `/trainings/:id/sets/:clientSetId` | Lưu hiệp, chống trùng theo mã hiệp |
| PATCH | `/trainings/:id/sets/:clientSetId` | Chỉnh số |
| POST | `/trainings/:id/control` | Tạm dừng, tiếp tục, bỏ bài, đổi chế độ |
| POST | `/trainings/:id/take-over` | Tiếp tục tại đây |
| POST | `/trainings/:id/finish`, `/cancel` | UC2.6, hủy |
| POST | `/trainings/sync` | Gửi hàng đợi offline |
| GET, PATCH, DELETE | `/trainings`, `/trainings/:id` | UC2.7 |

Mọi lệnh ghi mang `commandId` và `controlEpoch`. Các lệnh có thể gửi lại an toàn.

## 4. Cơ sở dữ liệu

### 4.1. Sơ đồ quan hệ

```mermaid
erDiagram
    workout_plans ||--|{ workout_plan_sessions : "gồm"
    workout_plan_sessions |o--o{ workout_trainings : "chạy thành"
    workout_custom_sets |o--o{ workout_trainings : "chạy thành"
    workout_trainings ||--|{ workout_training_exercises : "gồm"
    workout_training_exercises ||--o{ workout_training_sets : "gồm"
    workout_catalog_variants ||--o{ workout_training_exercises : "dùng"
    workout_training_sets ||--o| workout_set_analyses : "Chức năng 3"
    workout_trainings ||--o{ workout_training_commands : "chống trùng"

    workout_trainings {
        char id PK "client có thể sinh UUID"
        varchar user_id "từ phiên A"
        varchar source "PLAN CUSTOM_SET FREE TEST_RETAKE"
        char plan_id FK
        char plan_session_id FK
        char custom_set_id FK
        varchar session_length
        varchar title
        varchar status
        boolean paused
        date started_on "ngày Việt Nam"
        datetime started_at
        datetime ended_at
        int active_seconds
        varchar controller_device_id
        int control_epoch
        tinyint cursor_exercise
        tinyint cursor_set
        varchar feeling
        varchar pain_area
        varchar note
        decimal weight_kg_used
        decimal kcal_estimate
        boolean extra_by_conflict "BT-14"
        varchar active_user_id UK "sinh khi IN_PROGRESS"
        int version
        datetime deleted_at
    }
    workout_training_exercises {
        char training_id PK
        tinyint position PK
        char item_key
        varchar exercise_code FK
        varchar variant_code FK
        varchar category
        varchar measurement
        tinyint planned_sets
        smallint target
        smallint rest_seconds
        varchar mode "NORMAL AI"
        varchar mode_reason
        varchar status "PENDING DONE SKIPPED"
        json snapshot "tên, nhịp, MET, video, perSide, góc máy"
    }
    workout_training_sets {
        char client_set_id PK
        char training_id FK
        tinyint exercise_position FK
        tinyint set_no
        varchar side
        smallint planned_value
        smallint machine_value "chỉ AI"
        smallint confirmed_value
        varchar source "PLAN AI"
        smallint duration_seconds
        datetime ended_at
        datetime edited_at
    }
    workout_training_commands {
        varchar user_id PK
        char command_id PK
        char training_id FK
        char request_hash
        json response
        datetime created_at
    }
    workout_set_analyses {
        char client_set_id PK "xem Chức năng 3"
    }
```

### 4.2. Mô tả bảng

| Bảng | Vai trò | Khóa và ràng buộc chính |
| --- | --- | --- |
| `workout_trainings` | Một buổi tập thực tế | `active_user_id` là cột sinh = `user_id` khi `status='IN_PROGRESS'`, ngược lại NULL. UNIQUE bảo đảm BT-2. Chỉ mục `(user_id, started_on)` cho nhật ký và thống kê. KH-4 kiểm tra ở service trong cùng giao dịch, khóa ghi theo người dùng |
| `workout_training_exercises` | Bài trong buổi, bản chụp lúc bắt đầu | PK `(training_id, position)`. FK biến thể để thống kê theo bài. `snapshot` giữ tên, nhịp, MET, video tại thời điểm tập (QL-2, BT-8) |
| `workout_training_sets` | Kết quả từng hiệp | PK `client_set_id` do client sinh (BT-5). UNIQUE `(training_id, exercise_position, set_no, side)`. CHECK `confirmed_value ≥ 0`. `machine_value` NULL khi `source='PLAN'` |
| `workout_training_commands` | Nhật ký lệnh đã xử lý | PK `(user_id, command_id)`. Cùng mã, cùng `request_hash` → trả `response` cũ. Khác hash → từ chối. Dọn bản ghi cũ hơn 30 ngày |
| `workout_plan_sessions.workout_id` | Đã có ở Chức năng 1 | Trỏ tới `workout_trainings.id` khi buổi kế hoạch kết thúc |

### 4.3. Ghi chú thiết kế

- **Một buổi một giao dịch khi chốt.** `finish` khóa dòng buổi, tính trạng thái theo BT-1, tính kcal, ghi kết quả, gọi `advance` của Chức năng 1 và ghi sự kiện trong cùng giao dịch. Người nghe của Chức năng 4 chạy sau khi giao dịch thành công.
- **Thế hệ điều khiển.** Mọi lệnh ghi so `control_epoch` của lệnh với giá trị trong dòng buổi. Lệch thì trả 409 kèm thiết bị đang điều khiển.
- **Không lưu từng giây.** Server chỉ nhận mốc theo hiệp và lệnh điều khiển. Đồng hồ chạy ở client (`Clock`). Server kiểm tra `active_seconds` không giảm và không vượt thời gian thực.
- **Xóa mềm.** `deleted_at` loại buổi khỏi nhật ký và thống kê. Dòng hiệp và phân tích AI giữ nguyên để dùng khi cần khôi phục.
- **Quyền sở hữu.** Mọi truy vấn lọc theo `user_id` từ phiên A. Không có khóa ngoại sang bảng của A.
