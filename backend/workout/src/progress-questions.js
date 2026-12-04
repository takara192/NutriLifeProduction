import { invalid } from "./errors.js";
import { listQuery, weekQuery } from "./validation.js";

const timestamp = (date, days = 0) => new Date(Date.parse(date + "T00:00:00Z") + days * 86400000).toISOString().slice(0, 10);
const numeric = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
const dates = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function fold(text) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("đ", "d");
}

export function registerProgressQuestions(app, store) {
  app.get("/api/v1/progress/exercises/:id", async (req, res) => {
    const exercise = (await store.catalog()).find(({ id }) => id === req.params.id);
    if (!exercise) throw invalid("exerciseTypeId", "Bài tập không tồn tại.");
    const week = weekQuery(req.query);
    const filters = listQuery({ from: week, to: timestamp(week, 7), limit: "25" });
    const page = await store.list(req.userId, { ...filters, exerciseTypeId: exercise.id });
    const totals = { confirmedReps: 0, recordedSeconds: 0, confirmedSets: 0, cameraSets: 0,
      meetsCriteriaReps: 0, needsAdjustmentReps: 0, unassessedReps: 0, qualifiedHoldMs: 0, unobservedHoldMs: 0 };
    for (const { id } of page.items) {
      const workout = await store.detail(req.userId, id);
      for (const item of workout.items.filter(({ exerciseTypeId }) => exerciseTypeId === exercise.id)) {
        totals.recordedSeconds += item.continuousDurationSeconds ?? 0;
        for (const set of item.sets) {
          totals.confirmedSets += 1;
          totals.confirmedReps += set.confirmedReps ?? 0;
          totals.recordedSeconds += set.recordedDurationSeconds ?? 0;
          const analysis = set.analysis;
          if (!analysis) continue;
          totals.cameraSets += 1;
          totals.meetsCriteriaReps += analysis.meetsCriteriaReps ?? 0;
          totals.needsAdjustmentReps += analysis.needsAdjustmentReps ?? 0;
          totals.unassessedReps += analysis.unassessedReps ?? 0;
          totals.qualifiedHoldMs += analysis.hold?.qualifiedMs ?? 0;
          totals.unobservedHoldMs += analysis.hold?.unobservedMs ?? 0;
        }
      }
    }
    res.json({ data: { exercise, totals, workouts: page.items.map(({ id, name, startedAt }) => ({ id, title: name, startedAt })), truncated: Boolean(page.last) } });
  });

  app.post("/api/v1/progress/questions", async (req, res) => {
    const question = req.body?.question;
    if (typeof question !== "string" || !question.trim() || question.length > 250)
      throw invalid("question", "Nhập câu hỏi từ 1 đến 250 ký tự.");
    const week = weekQuery({ weekStart: req.body?.weekStart });
    const text = fold(question);
    const isRecent = /gan nhat|lan cuoi/.test(text);
    const isDuration = /bao lau|thoi luong|tong.*phut|may phut/.test(text);
    const isCount = /bao nhieu buoi|may buoi|so buoi/.test(text);
    const exercise = (await store.catalog()).find(({ name }) => fold(name).length > 2 && text.includes(fold(name)));
    const isHistory = exercise && /lich su|hiep|tap/.test(text);
    if (!isRecent && !isDuration && !isCount && !isHistory) {
      return res.json({ data: { scope: "INTERNAL", weekStart: week, evidence: [], truncated: false,
        message: "Bạn có thể hỏi số buổi tập, thời lượng, lần tập gần nhất hoặc lịch sử một bài trong tuần đã chọn." } });
    }
    if (/tuan truoc|tuan sau|thang|hom qua|nam nay/.test(text)) {
      return res.json({ data: { scope: "INTERNAL", weekStart: week, evidence: [], truncated: false,
        message: "Hãy chọn tuần cần xem ở phía trên, rồi gửi lại câu hỏi." } });
    }
    const report = await store.weekly(req.userId, week);
    const filters = listQuery({ from: week, to: timestamp(week, 7), limit: isRecent ? "1" : "25" });
    const page = await store.list(req.userId, { ...filters, exerciseTypeId: isHistory ? exercise.id : null });
    const evidence = page.items.map(({ id, name, startedAt }) => ({ id, title: name, startedAt }));
    let message;
    if (isRecent) message = evidence.length ? `Buổi gần nhất trong tuần này bắt đầu lúc ${dates.format(new Date(evidence[0].startedAt))}.` : "Chưa có buổi tập nội bộ nào trong tuần này.";
    else if (isHistory) message = evidence.length ? `Đây là các buổi có ${exercise.name} trong tuần này. Mở buổi để xem từng hiệp.` : `Chưa có buổi nào ghi ${exercise.name} trong tuần này.`;
    else if (isCount) message = `Tuần này bạn đã ghi ${report.workoutCount} buổi tập nội bộ.`;
    else message = `Tổng thời lượng đã ghi trong tuần này là ${numeric.format(report.recordedDurationSeconds / 60)} phút.`;
    res.json({ data: { scope: "INTERNAL", weekStart: week, message, evidence, truncated: !isRecent && Boolean(page.last) } });
  });
}
