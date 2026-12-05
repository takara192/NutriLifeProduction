import { useEffect, useRef, useState } from "react";
import { poseInstructions, WorkoutPoseCounter } from "./workout-pose.mjs";
import type { Analysis, Step } from "./workout-execution";

export function WorkoutCamera({ step, finish, fallback, announce }: {
  step: Step; finish: (analysis: Analysis, seconds: number) => void; fallback: (reason: string) => void; announce: (message: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const coaching = useRef({ finish, fallback, announce });
  coaching.current = { finish, fallback, announce };
  const [message, setMessage] = useState("Đang mở camera…");
  const [status, setStatus] = useState({ running: false, value: 0, ready: null as number | null, stalled: false });
  const capture = useRef<WorkoutPoseCounter | null>(null);
  function submit() {
    const counter = capture.current;
    if (!counter || counter.start == null || !counter.result().count) return;
    const result = counter.result() as Analysis;
    const seconds = step.snapshot.measurement === "SECONDS" ? result.count : Math.ceil((performance.now() - counter.start) / 1000);
    const duration = Math.max(1, (counter.last ?? performance.now()) - (counter.firstFrame ?? performance.now()));
    coaching.current.finish({ ...result, platform: "WEB", model: "pose-landmarker-lite", averageFps: Math.min(240, Math.round(counter.frames * 1000 / duration)) }, seconds);
  }
  const handler = useRef(submit);
  handler.current = submit;

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let closeModel: (() => void) | undefined;
    let animation = 0;
    let timer = 0;
    let lastFrame = -1;
    let lastHint = 0;
    let lastCount = -1;
    const hintCounts = new Map<string, number>();
    const counter = new WorkoutPoseCounter(step);
    capture.current = counter;
    const fail = (reason: string) => {
      if (stopped) return;
      stopped = true;
      window.clearTimeout(timer);
      cancelAnimationFrame(animation);
      stream?.getTracks().forEach(track => track.stop());
      closeModel?.();
      coaching.current.fallback(reason);
    };
    async function setup() {
      try {
        if (!navigator.mediaDevices?.getUserMedia || !video.current) return fail("Thiết bị chưa cho phép mở camera.");
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" }, audio: false });
        if (stopped || !video.current) return stream.getTracks().forEach(track => track.stop());
        stream.getVideoTracks().forEach(track => track.addEventListener("ended", () => fail("Camera đã dừng.")));
        video.current.srcObject = stream;
        await video.current.play();
        const { FilesetResolver, PoseLandmarker } = await import("@mediapipe/tasks-vision");
        const files = await FilesetResolver.forVisionTasks("/workout-pose-runtime");
        const model = await PoseLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: "/workout-pose-runtime/pose_landmarker_lite.task" },
          runningMode: "VIDEO", numPoses: 2 });
        if (stopped) return model.close();
        closeModel = () => model.close();
        let frames = 0;
        const begin = performance.now();
        function frame(time: number) {
          if (stopped || !video.current) return;
          const source = video.current;
          try {
            if (source.readyState >= 2 && source.currentTime !== lastFrame) {
              lastFrame = source.currentTime;
              frames++;
              const output = model.detectForVideo(source, time);
              const snapshot = counter.update(output.landmarks, time, source.videoWidth / source.videoHeight);
              setStatus(snapshot);
              const issue = snapshot.issue as keyof typeof poseInstructions | null;
              setMessage(issue ? poseInstructions[issue] : snapshot.running ? "Đang ghi nhận động tác" : "Giữ yên để bắt đầu");
              if (issue && snapshot.running && time - lastHint >= 5000 && (hintCounts.get(issue) ?? 0) < 3) {
                lastHint = time;
                hintCounts.set(issue, (hintCounts.get(issue) ?? 0) + 1);
                coaching.current.announce(poseInstructions[issue]);
              }
              const count = snapshot.running ? snapshot.value : snapshot.ready;
              if (count != null && count > 0 && count !== lastCount && (!snapshot.running || step.snapshot.measurement === "REPS")) coaching.current.announce(String(count));
              lastCount = count ?? -1;
              if (snapshot.complete) {
                handler.current();
                return;
              }
            }
            if (time - begin > 3500 && frames * 1000 / (time - begin) < 10) return fail("Camera xử lý dưới 10 khung/giây.");
            animation = requestAnimationFrame(frame);
          } catch {
            fail("Camera gặp lỗi khi phân tích động tác.");
          }
        }
        setMessage("Hãy vào vị trí tập.");
        animation = requestAnimationFrame(frame);
      } catch {
        fail("Không mở được camera hoặc bộ phân tích.");
      }
    }
    timer = window.setTimeout(() => { if (!closeModel) fail("Mở camera quá thời gian chờ."); }, 30_000);
    void setup();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      cancelAnimationFrame(animation);
      stream?.getTracks().forEach(track => track.stop());
      closeModel?.();
    };
  }, [step]);

  return <section className="workout-camera">
    <video ref={video} muted playsInline aria-label="Camera tập luyện" />
    <p>Đặt máy {step.snapshot.cameraAngle === "FRONT" ? "chính diện" : "ngang bên hông"} và giữ toàn thân trong khung.</p>
    <p role="status">{message}</p>
    {status.stalled && <p>Đã 20 giây chưa ghi nhận thêm. Bạn có thể kết thúc hiệp hoặc chuyển Thông thường.</p>}
    <strong>{status.running ? `${status.value}/${step.target}` : status.ready ?? "Chờ tư thế"}</strong>
    <button className="nm-button" disabled={!status.running || status.value < 1} onClick={submit}>Kết thúc hiệp AI</button>
  </section>;
}
