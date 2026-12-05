# Chức năng 3 — Thiết kế động

Gồm 6 biểu đồ tuần tự, 3 biểu đồ trạng thái và 1 biểu đồ hoạt động.

## 1. Tuần tự — Chuẩn bị camera và chờ tư thế (UC3.1, UC3.2)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant AR as AiExerciseRunner
    participant DC as DeviceCheck
    participant CS as CameraSource
    participant PE as PoseEstimator
    participant AF as AnalyzerFactory
    participant QG as FrameQualityGate
    participant AN as SquatAnalyzer

    AR->>CS: open(camera sau hoặc webcam)
    alt Bị từ chối quyền hoặc không có camera
        CS-->>AR: Lỗi
        AR-->>U: Chuyển Thông thường kèm lý do
    else Mở được
        opt Lần đầu dùng AI trên máy này
            AR->>DC: measureFps(estimator)
            DC-->>AR: 18 khung/giây, dùng Lite
        end
        AR->>AF: create(squat, chair)
        AF-->>AR: SquatAnalyzer với hồ sơ squat v1
        AR->>U: Hướng dẫn đặt máy ngang hông
        loop Mỗi khung
            CS->>PE: image
            PE-->>AR: PoseFrame
            AR->>QG: check(frame, hồ sơ)
            alt Chưa đạt
                QG-->>U: Lùi xa hơn hoặc quay ngang người
            else Đạt
                AR->>AN: onFrame(frame)
                AN-->>AR: READY sau khi giữ đứng thẳng 1 giây
            end
        end
        AR->>U: 3, 2, 1 bằng giọng
    end
```

## 2. Tuần tự — Xử lý khung hình, đếm và nhắc (UC3.3, UC3.5)

```mermaid
sequenceDiagram
    participant PE as PoseEstimator
    participant AN as SquatAnalyzer
    participant SM as RepStateMachine
    participant FT as FaultTracker
    participant BUS as AnalysisEventBus
    participant CV as CounterView
    participant VC as VoiceCoach
    participant SR as SetRecorder

    loop Mỗi khung trong hiệp
        PE->>AN: onFrame(frame)
        AN->>AN: computeMetrics, góc gối 95 độ
        AN->>FT: observe(lỗi, chỉ số)
        AN->>SM: update(góc gối, t)
        alt Về Top sau khi đã qua Bottom, đủ 0,6 giây
            SM-->>AN: REP_COMPLETED
            AN->>FT: closeRep()
            FT-->>AN: TORSO_LEAN
            AN->>BUS: publish REP, NEEDS_FIX, TORSO_LEAN
            BUS->>CV: Số đếm 7, màu cam
            BUS->>SR: Ghi lần 7
            BUS->>VC: onEvent
            opt Lỗi 2 trong 3 lần, đã qua 5 giây
                VC->>VC: Đọc Giữ ngực thẳng, im lỗi 3 lần
            end
        else Chưa đủ vòng
            SM-->>AN: Không có sự kiện
        end
    end
```

## 3. Tuần tự — Mất quan sát và quay lại (UC3.3 ngoại lệ)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant QG as FrameQualityGate
    participant AN as ExerciseAnalyzer
    participant SM as RepStateMachine
    participant BUS as AnalysisEventBus
    participant AR as AiExerciseRunner

    QG-->>AN: Thiếu điểm khớp từ thời điểm t
    AN->>AN: Chờ 1,5 giây
    AN->>SM: toLost, bỏ vòng dở
    AN->>BUS: publish LOST
    BUS-->>U: Quay lại khung hình
    alt Quay lại trong 20 giây
        QG-->>AN: Đủ điểm khớp
        AN->>SM: Chờ tư thế bắt đầu
        SM-->>AN: Top
        AN->>BUS: publish RECOVERED
        BUS-->>U: Tiếp tục đếm
    else Quá 20 giây
        AN->>BUS: publish IDLE
        BUS->>AR: Hỏi người tập
        AR-->>U: Kết thúc hiệp hay chuyển Thông thường
    end
```

## 4. Tuần tự — Kết thúc hiệp, xác nhận và lưu (UC3.6)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant AN as SquatAnalyzer
    participant AR as AiExerciseRunner
    participant Q as CommandQueue
    participant S as TrainingService
    participant V as SetAnalysisValidator
    participant R as Repositories

    AN-->>AR: TARGET_REACHED tại lần 10
    AN-->>AR: IDLE, đứng yên 3 giây
    AR->>AN: finish()
    AN-->>AR: SetAnalysis 10 lần, 8 đạt, 2 cần chỉnh, squat v1
    AR->>U: 10 lần, 8/10 đạt chuẩn, lỗi chính chưa đủ sâu
    opt Người tập sửa thành 11
        U->>AR: Sửa số
        Note over AR: machineValue 10, confirmedValue 11
    end
    AR->>Q: RecordSetCommand có khối analysis
    Q->>S: PUT /sets/clientSetId
    S->>V: validate(set, analysis, hồ sơ)
    alt Hợp lệ
        S->>R: Ghi hiệp, phân tích, lỗi trong một giao dịch
        S-->>Q: 200
    else Tổng không khớp hoặc hồ sơ lạ
        S-->>Q: 422, ghi hiệp không có phân tích bị từ chối
    end
```

## 5. Tuần tự — Không dùng được camera giữa chừng (luồng phụ)

```mermaid
sequenceDiagram
    actor U as Người tập
    participant CS as CameraSource
    participant AR as AiExerciseRunner
    participant TR as TrainingRunner
    participant F as ExerciseRunnerFactory
    participant Q as CommandQueue

    Note over AR: Chống đẩy hiệp 2, đã lưu hiệp 1 bằng AI
    CS-->>AR: Camera bị ứng dụng khác chiếm
    AR->>U: Không dùng được camera, chuyển Thông thường?
    U->>AR: Đồng ý
    AR->>TR: requestModeSwitch(bài hiện tại, NORMAL)
    TR->>Q: enqueue SwitchModeCommand
    TR->>F: create(chống đẩy, NORMAL)
    F-->>TR: NormalRepsRunner
    TR->>U: 3, 2, 1 hiệp 2 theo nhịp mẫu
    Note over TR: Hiệp 1 giữ nhãn Đo bởi AI, hiệp 2 trở đi Theo kế hoạch
```

## 6. Tuần tự — Kiểm thử chéo hai nền tảng (UC3.7)

```mermaid
sequenceDiagram
    actor D as Nhóm phát triển
    participant CI as Kiểm thử tự động
    participant RP as RecordedPoseSource
    participant KT as Bộ phân tích Kotlin
    participant TS as Bộ phân tích TypeScript
    participant EX as Kết quả mong đợi

    D->>CI: Đổi ngưỡng squat, hồ sơ v2
    loop Mỗi tệp chuỗi điểm khớp của squat
        CI->>RP: Đọc chuỗi
        RP->>KT: Phát từng PoseFrame
        RP->>TS: Phát từng PoseFrame
        KT-->>CI: Danh sách sự kiện A
        TS-->>CI: Danh sách sự kiện B
        CI->>EX: So A, B với kỳ vọng
    end
    alt A bằng B bằng kỳ vọng
        CI-->>D: Đạt, cho phát hành squat v2
    else Lệch
        CI-->>D: Báo khung và sự kiện lệch, chặn phát hành
    end
```

## 7. Trạng thái — Phiên camera của một bài

```mermaid
stateDiagram-v2
    [*] --> CameraSetup
    CameraSetup --> FallbackNormal : không có quyền, không camera, máy chậm
    CameraSetup --> Framing : camera và mô hình sẵn sàng
    Framing --> WaitingStartPose : khung đạt cổng chất lượng
    WaitingStartPose --> Countdown : giữ tư thế bắt đầu 1 giây
    Countdown --> WaitingStartPose : rời tư thế
    Countdown --> Tracking : hết 3-2-1
    Tracking --> Lost : mất điểm khớp 1,5 giây
    Lost --> WaitingStartPose : thấy lại
    Lost --> AskUser : quá 20 giây
    Tracking --> Confirming : đạt mục tiêu và đứng yên, hoặc bấm Xong
    AskUser --> Confirming : Kết thúc hiệp
    AskUser --> FallbackNormal : Chuyển Thông thường
    WaitingStartPose --> AskUser : chờ quá 30 giây
    Confirming --> [*] : chấp nhận hoặc sửa số
    FallbackNormal --> [*]
```

## 8. Trạng thái — Máy trạng thái một lần lặp (bài số lần)

```mermaid
stateDiagram-v2
    [*] --> WaitingStart
    WaitingStart --> Top : chỉ số ở vùng TRÊN đủ 1 giây
    Top --> Descending : chỉ số rời vùng TRÊN
    Descending --> Top : quay lên khi chưa tới ngưỡng xuống, không đếm
    Descending --> Bottom : vượt ngưỡng xuống
    Bottom --> Ascending : chỉ số rời vùng DƯỚI
    Ascending --> Bottom : quay xuống lại
    Ascending --> Top : vượt ngưỡng lên và đủ thời gian tối thiểu, đếm thêm 1
    Top --> Lost : mất quan sát
    Descending --> Lost : mất quan sát, bỏ vòng
    Bottom --> Lost : mất quan sát, bỏ vòng
    Ascending --> Lost : mất quan sát, bỏ vòng
    Lost --> WaitingStart : thấy lại
```

## 9. Trạng thái — Phân loại giây khi giữ tư thế (plank)

```mermaid
stateDiagram-v2
    [*] --> Good
    Good --> NeedsFix : thân lệch ngoài 160 đến 195 độ
    NeedsFix --> Good : thân về trong ngưỡng
    Good --> Unobserved : thiếu điểm khớp
    NeedsFix --> Unobserved : thiếu điểm khớp
    Unobserved --> Good : thấy lại, thân thẳng
    Unobserved --> NeedsFix : thấy lại, thân lệch
    Good --> [*] : đủ giây giữ đúng hoặc bấm Xong
    NeedsFix --> [*] : bấm Xong
    Unobserved --> [*] : bấm Xong
```

## 10. Hoạt động — Xử lý một khung hình

```mermaid
flowchart TD
    A([Khung hình mới]) --> B[Mô hình tư thế trả 33 điểm khớp]
    B --> C{Điểm khớp cần cho bài đủ tin cậy?}
    C -- Không --> D{Đã thiếu quá 1,5 giây?}
    D -- Không --> Z([Chờ khung kế])
    D -- Có --> E[Phát LOST, bỏ vòng dở]
    E --> Z
    C -- Có --> F{Đúng góc máy yêu cầu?}
    F -- Không --> G[Nhắc quay người, không xét lỗi]
    G --> Z
    F -- Có --> H[Tính chỉ số chính và chỉ số lỗi]
    H --> I[Cập nhật máy trạng thái lần lặp]
    I --> J{Vừa xong một vòng hợp lệ?}
    J -- Không --> K[Ghi nhận lỗi của khung vào vòng hiện tại]
    K --> Z
    J -- Có --> L{Quá 30% khung trong vòng thiếu tin cậy?}
    L -- Có --> M[Lần không đánh giá được]
    L -- Không --> N{Có lỗi trong vòng?}
    N -- Có --> O[Lần cần chỉnh kèm mã lỗi]
    N -- Không --> P[Lần đạt chuẩn]
    M --> Q[Phát sự kiện REP]
    O --> Q
    P --> Q
    Q --> R{Đạt mục tiêu lần đầu?}
    R -- Có --> S[Phát TARGET_REACHED]
    R -- Không --> Z
    S --> Z
```
