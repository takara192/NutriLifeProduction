# Chức năng 1 — Thiết kế tĩnh

Gồm: biểu đồ lớp thực thể, biểu đồ lớp thiết kế (có mẫu thiết kế), sơ đồ cơ sở dữ liệu và mô tả bảng. Tên lớp/bảng dùng tiếng Anh cho khớp code; lớp mẫu lấy theo migration 009 của Bước 1.

## 1. Biểu đồ lớp thực thể

```mermaid
classDiagram
    direction LR

    class Exercise {
        +String code
        +String name
        +Category category
        +boolean active
    }
    class Variant {
        +String exerciseCode
        +String code
        +String name
        +int difficulty
        +Measurement measurement
        +boolean active
    }
    class Program {
        +String id
        +Level level
        +Goal goal
        +int currentVersion
    }
    class ProgramVersion {
        +int version
        +String title
        +DateTime publishedAt
    }
    class TemplateSession {
        +String id
        +int weekNo
        +Track track
        +int position
        +String title
    }
    class TemplateItem {
        +Format format
        +int position
        +int sets
        +int target
        +int restSeconds
        +Json snapshot
    }

    class TrainingProfile {
        +String userId
        +Level level
        +Goal goal
        +int sessionsPerWeek
        +Set~Weekday~ trainingDays
        +Time reminderTime
        +SessionLength sessionLength
        +Decimal weightKg
        +WeightSource weightSource
        +DateTime healthNoticeAckAt
        +int version
    }
    class TrainingPlan {
        +String id
        +String userId
        +int programVersion
        +Track track
        +PlanStatus status
        +int totalSessions
        +int nextSeqNo
        +String recommendationReason
        +int version
    }
    class PlanSession {
        +String id
        +int seqNo
        +int weekNo
        +SessionKind kind
        +TestKind testKind
        +PlanSessionStatus status
        +Json origin
        +String workoutId
        +Date doneOn
    }
    class PlanItem {
        +Format format
        +int position
        +int sets
        +int target
        +int restSeconds
        +Json snapshot
        +boolean modified
    }
    class CustomSet {
        +String id
        +String userId
        +String name
        +DateTime deletedAt
        +int version
    }
    class CustomSetItem {
        +int position
        +int sets
        +int target
        +int restSeconds
        +Json snapshot
    }
    class CustomSetDay {
        +Date scheduledDate
    }

    Exercise "1" *-- "1..*" Variant
    Program "1" *-- "1..*" ProgramVersion
    ProgramVersion "1" *-- "*" TemplateSession
    TemplateSession "1" *-- "1..*" TemplateItem
    Variant "1" <-- "*" TemplateItem

    TrainingProfile "1" -- "*" TrainingPlan : sở hữu
    ProgramVersion "1" <.. "*" TrainingPlan : sao chép từ
    TrainingPlan "1" *-- "1..*" PlanSession
    PlanSession "1" *-- "1..*" PlanItem
    TemplateSession "1" <.. "*" PlanSession : nguồn
    Variant "1" <-- "*" PlanItem

    TrainingProfile "1" -- "*" CustomSet : sở hữu
    CustomSet "1" *-- "1..*" CustomSetItem
    CustomSet "1" *-- "*" CustomSetDay
    Variant "1" <-- "*" CustomSetItem
```

Kiểu liệt kê:

| Kiểu | Giá trị |
| --- | --- |
| Level | BEGINNER, MEDIUM, ADVANCED |
| Goal | FAT_LOSS, STRENGTH, MOBILITY |
| Track | FULL_BODY, SPLIT, ASSESSMENT |
| Format | FULL, SHORT |
| SessionLength | SHORT, MEDIUM, LONG |
| PlanStatus | ACTIVE, COMPLETED, REPLACED |
| SessionKind / TestKind | TRAINING, TEST / MID, FINAL |
| PlanSessionStatus | PENDING, DONE, PARTIAL |
| WeightSource | ACCOUNT_A, LOCAL |

## 2. Biểu đồ lớp thiết kế

Kiến trúc nhiều tầng: **giao diện (Android/web) → Controller → Service → Repository → MySQL**. Bốn mẫu thiết kế được áp dụng:

| Mẫu | Lớp | Lý do |
| --- | --- | --- |
| **Builder** | `PlanBuilder` | Kế hoạch dựng qua nhiều bước (chọn nhánh, gom buổi theo tuần, chèn buổi kiểm tra, chụp bài, lời giải thích); Builder tách các bước và đảm bảo kế hoạch hợp lệ mới được tạo |
| **Strategy** | `TrackStrategy` (`FullBodyTrack`, `SplitTrack`) | Cách lấy buổi khác nhau theo số buổi/tuần; thêm nhánh mới không sửa `PlanBuilder` |
| **Strategy** | `SessionLengthPolicy` (`ShortLength`, `MediumLength`, `LongLength`) | Ba độ dài buổi chọn danh sách/hiệp khác nhau; chức năng 2 dùng lại khi bắt đầu buổi |
| **Adapter** | `AccountGateway` ← `AccountApiAdapter` | Chuyển API của A (phiên, cân nặng, nhắc lịch) sang giao diện D cần; thay A thật hoặc bản thử không ảnh hưởng service |

```mermaid
classDiagram
    direction TB

    class PlanController {
        +getProfile()
        +saveProfile(req)
        +previewPlan()
        +startPlan(draft)
        +editItem(sessionId, change, scope)
        +restore(sessionId)
        +getToday()
        +getWeek(from)
    }
    class CustomSetController {
        +list()
        +create(req)
        +copyFromPlanSession(id)
        +update(id, req)
        +delete(id)
        +schedule(id, date)
    }

    class ProfileService {
        +saveProfile(userId, input) TrainingProfile
        +classifyChange(old, new) ChangeImpact
    }
    class PlanService {
        +preview(userId) PlanDraft
        +start(userId, draft, version) TrainingPlan
        +editItem(userId, sessionId, change, scope)
        +restore(userId, sessionId)
        +advance(planId, outcome)
    }
    class ScheduleCalculator {
        +week(plan, profile, customDays, from) List~DayEntry~
        +today(plan, profile, customDays, now) TodayView
    }
    class CustomSetService {
        +create(userId, input) CustomSet
        +copyFrom(userId, planSessionId) CustomSet
        +schedule(userId, setId, date)
    }

    class PlanRecommender {
        +recommend(profile) PlanDraft
    }
    class PlanBuilder {
        -ProgramVersion version
        -TrackStrategy track
        +fromVersion(v) PlanBuilder
        +withTrack(strategy) PlanBuilder
        +sessionsPerWeek(n) PlanBuilder
        +withFinalTest() PlanBuilder
        +withReason(text) PlanBuilder
        +build() PlanDraft
    }
    class TrackStrategy {
        <<interface>>
        +pickSessions(version, weekNo, n) List~TemplateSession~
    }
    class FullBodyTrack
    class SplitTrack
    class SessionLengthPolicy {
        <<interface>>
        +itemsFor(planSession) List~PlanItem~
    }
    class ShortLength
    class MediumLength
    class LongLength
    class ExplanationGenerator {
        +explain(profile, draft) String
    }
    class PlanRules {
        +validateProfile(profile)
        +validateItemChange(session, change)
        +canStartToday(plan, now)
    }

    class AccountGateway {
        <<interface>>
        +currentUser(session) UserRef
        +basicInfo(userId) BasicInfo
        +syncReminder(userId, days, time)
    }
    class AccountApiAdapter

    class ProfileRepository
    class PlanRepository
    class CatalogRepository
    class CustomSetRepository

    PlanController --> ProfileService
    PlanController --> PlanService
    PlanController --> ScheduleCalculator
    CustomSetController --> CustomSetService

    ProfileService --> AccountGateway
    ProfileService --> ProfileRepository
    ProfileService --> PlanRules
    PlanService --> PlanRecommender
    PlanService --> PlanRepository
    PlanService --> PlanRules
    PlanRecommender --> PlanBuilder
    PlanRecommender --> CatalogRepository
    PlanRecommender --> ExplanationGenerator
    PlanBuilder --> TrackStrategy
    TrackStrategy <|.. FullBodyTrack
    TrackStrategy <|.. SplitTrack
    SessionLengthPolicy <|.. ShortLength
    SessionLengthPolicy <|.. MediumLength
    SessionLengthPolicy <|.. LongLength
    ScheduleCalculator --> SessionLengthPolicy
    CustomSetService --> CustomSetRepository
    CustomSetService --> PlanRepository
    AccountGateway <|.. AccountApiAdapter
```

Màn hình phía client (Android và web cùng bộ): `SetupWizard` (UC1.1), `PlanPreview` và `SessionEditor` (UC1.3), `Today` và `WeekCalendar` (UC1.4), `CustomSetList` và `CustomSetEditor` (UC1.5), `TrainingSettings` (UC1.6).

## 3. Cơ sở dữ liệu

### 3.1. Sơ đồ quan hệ

Phần trên là lớp mẫu đã có (migration 009); phần dưới là bảng mới của chức năng 1.

```mermaid
erDiagram
    workout_catalog_exercises ||--|{ workout_catalog_variants : "có"
    workout_programs ||--|{ workout_program_versions : "có"
    workout_program_versions ||--o{ workout_program_sessions : "gồm"
    workout_program_sessions ||--|{ workout_program_items : "gồm"
    workout_catalog_variants ||--o{ workout_program_items : "dùng"

    workout_profiles ||--o{ workout_plans : "sở hữu"
    workout_program_versions ||--o{ workout_plans : "sao chép từ"
    workout_plans ||--|{ workout_plan_sessions : "gồm"
    workout_program_sessions ||--o{ workout_plan_sessions : "nguồn"
    workout_plan_sessions ||--|{ workout_plan_items : "gồm"
    workout_catalog_variants ||--o{ workout_plan_items : "dùng"

    workout_profiles ||--o{ workout_custom_sets : "sở hữu"
    workout_custom_sets ||--|{ workout_custom_set_items : "gồm"
    workout_custom_sets ||--o{ workout_custom_set_days : "xếp ngày"
    workout_catalog_variants ||--o{ workout_custom_set_items : "dùng"

    workout_profiles {
        varchar user_id PK "ID người dùng từ A"
        json settings "Mốc, mục tiêu, ngày tập, giờ nhắc, độ dài và cân nặng dự phòng"
        datetime health_notice_ack_at
        int version
    }
    workout_plans {
        char id PK
        varchar user_id FK
        char program_id FK
        int program_version FK
        varchar level
        varchar goal
        varchar track
        varchar status
        smallint total_sessions
        smallint next_seq_no
        varchar recommendation_reason
        varchar active_user_id UK "sinh tự động khi ACTIVE"
        int version
        date started_on
        datetime started_at
        datetime ended_at
        char request_id "Chống gửi trùng theo người dùng"
        char request_hash
    }
    workout_plan_sessions {
        char id PK
        char plan_id FK
        smallint seq_no
        tinyint week_no
        varchar kind
        varchar test_kind
        char source_session_id FK
        varchar title
        smallint minutes
        varchar status
        json origin "bản chụp gốc để khôi phục"
        char workout_id "liên kết chức năng 2"
        date done_on
    }
    workout_plan_items {
        char plan_session_id PK
        char format PK
        tinyint position PK
        char item_key "Định danh mục tương ứng giữa bản FULL và SHORT"
        varchar exercise_code FK
        varchar variant_code FK
        smallint sets
        smallint target
        smallint rest_seconds
        json snapshot
        boolean modified
    }
    workout_custom_sets {
        char id PK
        varchar user_id FK
        varchar name
        char copied_from_plan_session_id
        int version
        datetime created_at
        datetime updated_at
        datetime deleted_at
    }
    workout_custom_set_items {
        char custom_set_id PK
        tinyint position PK
        varchar exercise_code FK
        varchar variant_code FK
        smallint sets
        smallint target
        smallint rest_seconds
        json snapshot
    }
    workout_custom_set_days {
        char custom_set_id PK
        date scheduled_date PK
    }
```

### 3.2. Mô tả bảng mới

| Bảng | Vai trò | Khóa và ràng buộc chính |
| --- | --- | --- |
| `workout_profiles` | Hồ sơ tập, một dòng mỗi người | PK `user_id`. Kiểm tra số buổi theo mốc (KH-6) ở service. `version` chống ghi đè |
| `workout_plans` | Kế hoạch cá nhân | FK `(program_id, program_version)` → `workout_program_versions`. `active_user_id` là cột sinh = `user_id` khi `status='ACTIVE'`, ngược lại NULL; đặt UNIQUE để đảm bảo KH-1 (MySQL không có chỉ mục điều kiện) |
| `workout_plan_sessions` | Dãy buổi của kế hoạch | UNIQUE `(plan_id, seq_no)`. `origin` lưu FULL/SHORT gốc lúc tạo, dùng cho "Khôi phục". `workout_id` trỏ sang buổi tập thật (chức năng 2) |
| `workout_plan_items` | Bài trong buổi kế hoạch | PK `(plan_session_id, format, position)`, giống cấu trúc `workout_program_items`. `snapshot` chụp tên, loại đo, hướng dẫn. `modified` bật khi người tập sửa |
| `workout_custom_sets` | Set tự tạo | Xóa mềm bằng `deleted_at` |
| `workout_custom_set_items` | Bài trong set | PK `(custom_set_id, position)` |
| `workout_custom_set_days` | Set xếp vào ngày | PK `(custom_set_id, scheduled_date)` |

### 3.3. Ghi chú thiết kế

- **Không có bảng lịch.** Lịch tính từ `next_seq_no`, `training_days` và `workout_custom_set_days`. Đổi ngày tập không phải cập nhật hàng loạt.
- **Bản chụp, không trỏ trực tiếp vào mẫu.** Kế hoạch giữ số liệu và `snapshot` riêng (KH-5). Khóa ngoại tới biến thể vẫn giữ, để thống kê theo bài; vì vậy biến thể đã dùng chỉ được ngừng dùng, không xóa cứng (QL-2).
- **Cả FULL và SHORT được sao chép** để đổi độ dài buổi không phải tạo lại kế hoạch. "Dài" không lưu, tính khi chạy (`LongLength`).
- **Quyền sở hữu:** `user_id` lấy từ phiên A ở server; mọi truy vấn lọc theo `user_id`. Không có khóa ngoại sang bảng của A (ranh giới phân hệ).
- **Giao dịch:** tạo kế hoạch (đổi kế hoạch cũ sang REPLACED, ghi kế hoạch/buổi/bài mới) và sửa phạm vi "Tất cả buổi còn lại" đều chạy trong một giao dịch. Khi xác nhận mẫu hoặc chọn biến thể mới, khóa ghi nội dung bảo đảm Admin và người tập không cập nhật chéo.
