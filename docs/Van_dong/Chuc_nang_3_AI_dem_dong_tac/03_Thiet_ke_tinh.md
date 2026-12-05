# Chức năng 3 — Thiết kế tĩnh

Gồm: lớp thực thể, lớp thiết kế trên thiết bị (có mẫu thiết kế), lớp phía server, sơ đồ CSDL và mô tả bảng. AI chạy **trên thiết bị**. Server chỉ nhận và kiểm tra kết quả số.

## 1. Biểu đồ lớp thực thể

```mermaid
classDiagram
    direction LR

    class Variant {
        +String exerciseCode
        +String code
        +Measurement measurement
        +CameraView cameraAngle
        +boolean aiPlanned
    }
    class AnalyzerProfile {
        +String analyzerCode
        +int profileVersion
        +String exerciseCode
        +String variantCode
        +AnalyzerKind kind
        +ProfileStatus status
        +CameraView cameraView
        +Json config
        +String configHash
        +DateTime releasedAt
    }
    class TrainingSet {
        +String clientSetId
        +int machineValue
        +int confirmedValue
        +ResultSource source
    }
    class SetAnalysis {
        +String clientSetId
        +String analyzerCode
        +int profileVersion
        +String poseModel
        +String poseModelVersion
        +Platform platform
        +int machineCount
        +int goodCount
        +int needsFixCount
        +int unassessedCount
        +int holdGoodSeconds
        +int holdFixSeconds
        +int holdUnobservedSeconds
        +Decimal avgFps
        +List~String~ observationIssues
    }
    class SetFault {
        +String faultCode
        +int occurrences
    }

    Variant "1" <-- "*" AnalyzerProfile : phân tích cho
    TrainingSet "1" -- "0..1" SetAnalysis
    SetAnalysis "1" *-- "*" SetFault
    AnalyzerProfile "1" <-- "*" SetAnalysis : tạo bởi
```

Kiểu liệt kê:

| Kiểu | Giá trị |
| --- | --- |
| AnalyzerKind | RULE (luật hình học), LEARNED (mô hình tự huấn luyện, để dành) |
| ProfileStatus | EXPERIMENTAL, VALIDATED, RETIRED |
| CameraView | SIDE, FRONT |
| Platform | ANDROID, WEB |
| RepRating | GOOD, NEEDS_FIX, UNASSESSED |
| HoldClass | GOOD, NEEDS_FIX, UNOBSERVED |
| FaultCode | SHALLOW, TORSO_LEAN, HIP_SAG, HIP_PIKE, NOT_EXTENDED, ARMS_LOW, FEET_NARROW, HIP_HIGH, NECK_PULL, MOMENTUM |

Với bài số lần, `TrainingSet.machineValue = SetAnalysis.machineCount`. Với bài thời gian, `machineValue = holdGoodSeconds`.

## 2. Lớp thiết kế trên thiết bị

Android (Kotlin) và web (TypeScript) cài cùng mô hình lớp. Hồ sơ phân tích là JSON dùng chung.

| Mẫu | Lớp | Lý do |
| --- | --- | --- |
| **Strategy** | `ExerciseAnalyzer` với `SquatAnalyzer`, `PushUpAnalyzer`, `PlankAnalyzer`, `LungeAnalyzer`, `GluteBridgeAnalyzer`, `JumpingJackAnalyzer`, `MountainClimberAnalyzer`, `CrunchAnalyzer` | Mỗi bài một cách tính, cùng một giao diện. `AiExerciseRunner` không cần biết đang phân tích bài nào |
| **Factory** | `AnalyzerFactory` + `AnalyzerRegistry` | Tạo bộ phân tích theo bài/biến thể và nạp hồ sơ đúng phiên bản. Thêm bài mới hoặc thay bằng `LearnedAnalyzer` chỉ cần đăng ký, không sửa nơi dùng (**điểm mở rộng N4**) |
| **Template Method** | `RuleBasedAnalyzer.onFrame()` gồm `computeMetrics → updatePhase → checkFaults → emit` | Các bài luật hình học dùng chung khuôn. Lớp con chỉ khai báo chỉ số và lỗi |
| **State** | `RepStateMachine` với `RepPhase` (`WaitingStart`, `Top`, `Descending`, `Bottom`, `Ascending`, `Lost`) | Nhận ra một lần hoàn chỉnh và xử lý mất quan sát mà không rối điều kiện |
| **Observer** | `AnalysisEventBus` phát sự kiện tới `CounterView`, `SkeletonOverlay`, `VoiceCoach`, `SetRecorder` | Bộ phân tích không phụ thuộc giao diện hay giọng. Thêm người nghe (ví dụ ghi số liệu kiểm thử) không sửa bộ phân tích |
| **Adapter** | `PoseEstimator` ← `MediaPipeAndroidEstimator`, `MediaPipeWebEstimator`, `RecordedPoseSource` | Đổi nguồn điểm khớp (camera thật, chuỗi ghi sẵn để kiểm thử, mô hình khác) mà không đổi phần còn lại |

```mermaid
classDiagram
    direction TB

    class AiExerciseRunner {
        <<Chức năng 2>>
        #perform()
        #collectResult() SetResult
    }
    class CameraSource {
        +open(facing)
        +frames() Stream~Image~
        +close()
    }
    class DeviceCheck {
        +measureFps(estimator) Decimal
        +recommendModel(fps) PoseModel
    }
    class PoseEstimator {
        <<interface>>
        +estimate(image, timestamp) PoseFrame
        +modelId() String
    }
    class MediaPipeAndroidEstimator
    class MediaPipeWebEstimator
    class RecordedPoseSource
    class FrameQualityGate {
        +check(frame, profile) GateResult
    }

    class ExerciseAnalyzer {
        <<interface>>
        +start(profile, target)
        +onFrame(frame) List~AnalysisEvent~
        +finish() SetAnalysis
        +analyzerCode() String
    }
    class RuleBasedAnalyzer {
        <<abstract>>
        -RepStateMachine machine
        -FaultTracker faults
        +onFrame(frame) List~AnalysisEvent~
        #computeMetrics(frame) Metrics*
        #faultRules()*
    }
    class HoldAnalyzer {
        <<abstract>>
        -HoldTracker tracker
        +onFrame(frame) List~AnalysisEvent~
        #classify(frame) HoldClass*
    }
    class SquatAnalyzer
    class PushUpAnalyzer
    class LungeAnalyzer
    class GluteBridgeAnalyzer
    class JumpingJackAnalyzer
    class MountainClimberAnalyzer
    class CrunchAnalyzer
    class PlankAnalyzer
    class LearnedAnalyzer {
        <<để dành>>
    }

    class AnalyzerRegistry {
        +profileFor(exercise, variant) AnalyzerProfile
    }
    class AnalyzerFactory {
        +create(exercise, variant) ExerciseAnalyzer
    }
    class RepStateMachine {
        -RepPhase phase
        +update(metric, t) RepTransition
        +reset()
    }
    class RepPhase {
        <<abstract>>
        +next(metric, thresholds, t) RepPhase
    }
    class HoldTracker {
        +add(cls, t)
        +seconds() HoldSummary
    }
    class FaultTracker {
        +observe(rules, metrics)
        +closeRep() List~FaultCode~
    }

    class AnalysisEventBus {
        +subscribe(listener)
        +publish(event)
    }
    class AnalysisListener {
        <<interface>>
        +onEvent(event)
    }
    class CounterView
    class SkeletonOverlay
    class VoiceCoach {
        -CuePolicy policy
    }
    class SetRecorder {
        +result() SetResult
    }

    AiExerciseRunner --> CameraSource
    AiExerciseRunner --> PoseEstimator
    AiExerciseRunner --> FrameQualityGate
    AiExerciseRunner --> AnalyzerFactory
    AiExerciseRunner --> AnalysisEventBus
    AiExerciseRunner --> DeviceCheck

    PoseEstimator <|.. MediaPipeAndroidEstimator
    PoseEstimator <|.. MediaPipeWebEstimator
    PoseEstimator <|.. RecordedPoseSource

    AnalyzerFactory --> AnalyzerRegistry
    AnalyzerFactory ..> ExerciseAnalyzer : tạo
    ExerciseAnalyzer <|.. RuleBasedAnalyzer
    ExerciseAnalyzer <|.. HoldAnalyzer
    ExerciseAnalyzer <|.. LearnedAnalyzer
    RuleBasedAnalyzer <|-- SquatAnalyzer
    RuleBasedAnalyzer <|-- PushUpAnalyzer
    RuleBasedAnalyzer <|-- LungeAnalyzer
    RuleBasedAnalyzer <|-- GluteBridgeAnalyzer
    RuleBasedAnalyzer <|-- JumpingJackAnalyzer
    RuleBasedAnalyzer <|-- MountainClimberAnalyzer
    RuleBasedAnalyzer <|-- CrunchAnalyzer
    HoldAnalyzer <|-- PlankAnalyzer
    RuleBasedAnalyzer *-- RepStateMachine
    RuleBasedAnalyzer *-- FaultTracker
    HoldAnalyzer *-- HoldTracker
    RepStateMachine o-- RepPhase

    AnalysisEventBus o-- AnalysisListener
    AnalysisListener <|.. CounterView
    AnalysisListener <|.. SkeletonOverlay
    AnalysisListener <|.. VoiceCoach
    AnalysisListener <|.. SetRecorder
```

### 2.1. Giao diện chung của bộ phân tích (điểm mở rộng)

| Thành phần | Mô tả |
| --- | --- |
| Đầu vào | `PoseFrame`: thời điểm (ms), 33 điểm khớp chuẩn hóa (x, y, z, độ tin cậy), kích thước khung |
| Đầu ra từng khung | Danh sách `AnalysisEvent`: `READY`, `COUNTDOWN`, `REP {rating, faults}`, `HOLD_TICK {class}`, `LOST`, `RECOVERED`, `TARGET_REACHED`, `IDLE` |
| Đầu ra cuối hiệp | `SetAnalysis`: các số đếm, giây theo loại, lỗi, mã và phiên bản hồ sơ |
| Yêu cầu | Xác định (cùng đầu vào → cùng đầu ra), không giữ ảnh, chạy được trên Kotlin và TypeScript |

Mô hình tự huấn luyện sau này chỉ cần cài `ExerciseAnalyzer` (`LearnedAnalyzer`) và đăng ký hồ sơ `kind = LEARNED`. Giao diện, khung buổi, CSDL và thống kê giữ nguyên. Kết quả cũ vẫn đọc đúng nhờ mã và phiên bản hồ sơ (AI-7).

### 2.2. Hồ sơ phân tích (JSON dùng chung)

```json
{
  "analyzerCode": "squat",
  "profileVersion": 1,
  "exercise": "squat", "variant": "chair",
  "kind": "RULE", "status": "EXPERIMENTAL", "cameraView": "SIDE",
  "landmarks": ["hip", "knee", "ankle", "shoulder"],
  "minVisibility": 0.6,
  "primary": { "metric": "kneeAngle", "down": 110, "up": 160, "minRepMs": 600 },
  "faults": [
    { "code": "SHALLOW", "when": "minKneeAngle > 120" }
  ],
  "lostAfterMs": 1500, "idleEndMs": 3000
}
```

Tệp đặt trong mã nguồn chung, được đóng gói vào app Android và bản build web. Server lưu một bản trong bảng `workout_analyzer_profiles` để kiểm tra kết quả gửi lên và để thống kê theo phiên bản.

## 3. Lớp phía server

```mermaid
classDiagram
    direction LR

    class TrainingService {
        <<Chức năng 2>>
        +recordSet(user, id, set)
    }
    class SetAnalysisValidator {
        +validate(set, analysis, profile)
    }
    class AnalyzerProfileRepository {
        +find(code, version) AnalyzerProfile
        +listActive() List~AnalyzerProfile~
    }
    class SetAnalysisRepository {
        +insert(analysis, faults)
        +findBySet(clientSetId) SetAnalysis
    }

    TrainingService --> SetAnalysisValidator
    TrainingService --> SetAnalysisRepository
    SetAnalysisValidator --> AnalyzerProfileRepository
```

`SetAnalysisValidator` kiểm tra:
- Hồ sơ `(analyzerCode, profileVersion)` tồn tại và khớp bài/biến thể của hiệp.
- Bài số lần: `goodCount + needsFixCount + unassessedCount = machineCount` (AI-3). Bài thời gian: tổng ba loại giây ≤ thời lượng hiệp.
- `machineValue` của hiệp khớp với phân tích. Số xác nhận được tự do, nhưng **không** làm đổi phân tích (AI-4).
- Không có trường ảnh/video nào trong yêu cầu (AI-6).

API: phân tích đi **kèm lệnh lưu hiệp** của Chức năng 2 (`PUT /trainings/:id/sets/:clientSetId` có thêm khối `analysis`). `GET /api/workout/analyzers` trả danh sách hồ sơ đang dùng để client kiểm tra mình có đúng phiên bản.

## 4. Cơ sở dữ liệu

### 4.1. Sơ đồ quan hệ

```mermaid
erDiagram
    workout_catalog_variants ||--o{ workout_analyzer_profiles : "có hồ sơ"
    workout_training_sets ||--o| workout_set_analyses : "phân tích"
    workout_analyzer_profiles ||--o{ workout_set_analyses : "tạo bởi"
    workout_set_analyses ||--o{ workout_set_faults : "có lỗi"

    workout_analyzer_profiles {
        varchar analyzer_code PK
        int profile_version PK
        varchar exercise_code FK
        varchar variant_code FK
        varchar kind "RULE LEARNED"
        varchar status "EXPERIMENTAL VALIDATED RETIRED"
        varchar camera_view
        json config "ngưỡng, điểm khớp, tiêu chí lỗi"
        char config_hash
        datetime released_at
        varchar note
    }
    workout_set_analyses {
        char client_set_id PK
        varchar analyzer_code FK
        int profile_version FK
        varchar pose_model "pose_landmarker_lite"
        varchar pose_model_version
        varchar platform "ANDROID WEB"
        smallint machine_count
        smallint good_count
        smallint needs_fix_count
        smallint unassessed_count
        smallint hold_good_seconds
        smallint hold_fix_seconds
        smallint hold_unobserved_seconds
        decimal avg_fps
        json observation_issues
        datetime created_at
    }
    workout_set_faults {
        char client_set_id PK
        varchar fault_code PK
        smallint occurrences
    }
```

### 4.2. Mô tả bảng

| Bảng | Vai trò | Khóa và ràng buộc chính |
| --- | --- | --- |
| `workout_analyzer_profiles` | Danh mục phiên bản hồ sơ phân tích | PK `(analyzer_code, profile_version)`. Hồ sơ đã phát hành **không sửa**, chỉ thêm phiên bản mới hoặc chuyển `RETIRED`. `config_hash` để client và server so cùng nội dung |
| `workout_set_analyses` | Kết quả AI của một hiệp | PK và FK `client_set_id` → `workout_training_sets` (1–0..1). CHECK `good_count + needs_fix_count + unassessed_count = machine_count`. Bản ghi **bất biến** sau khi lưu (BT-7) |
| `workout_set_faults` | Số lần mỗi lỗi xuất hiện trong hiệp | PK `(client_set_id, fault_code)`. Một lần có thể nhiều lỗi nên tổng `occurrences` có thể lớn hơn `needs_fix_count` (AI-3) |

### 4.3. Ghi chú thiết kế

- **Không có cột ảnh hay video** ở bất kỳ bảng nào (AI-6).
- **Phân tích bất biến, số xác nhận ở bảng hiệp.** Sửa nhật ký chỉ đổi `workout_training_sets.confirmed_value`.
- **Phiên bản trên từng kết quả.** Thống kê chất lượng (Chức năng 4) có thể lọc hoặc đánh dấu khi phiên bản hồ sơ đổi, để người tập không hiểu nhầm là mình tiến bộ hay thụt lùi chỉ vì ngưỡng đổi.
- **Bộ dữ liệu kiểm thử** (chuỗi điểm khớp + kết quả mong đợi) nằm trong mã nguồn, không nằm trong CSDL.
