export const goalLabels = {
  CONSISTENCY: 'Tập đều',
  TECHNIQUE: 'Cải thiện kỹ thuật',
  ENDURANCE: 'Tăng thể lực',
};

const camera = (exerciseCode, targetReps, restSeconds) => exerciseCode === 'squat' ? {
  exerciseCode, targetReps, restSeconds, mode: 'CAMERA', title: 'Squat',
  instruction: 'Đặt máy ngang bên hông, thấy vai đến cổ chân. Bắt đầu ở tư thế đứng và trở về tư thế trên sau mỗi lần.',
  activityCode: '02056', met: 3,
} : {
  exerciseCode, targetReps, restSeconds, mode: 'CAMERA', title: 'Chống đẩy',
  instruction: 'Đặt máy ngang bên hông, thấy vai, khuỷu, cổ tay, hông và cổ chân. Bắt đầu ở tư thế tay duỗi.',
  activityCode: '02056', met: 3,
};

const walk = (targetSeconds, title = 'Đi bộ nhẹ', restSeconds = 0) => ({
  exerciseCode: 'walking', targetSeconds, restSeconds, mode: 'TIMER', title,
  instruction: 'Đi chậm trên mặt phẳng ở nhịp thoải mái. Dùng đồng hồ để ghi khoảng thời gian đang đi.',
  activityCode: '17151', met: 2.3,
});

const templates = [
  { id: 'consistency-short', goal: 'CONSISTENCY', title: 'Toàn thân ngắn', minutes: 8,
    description: 'Một hiệp mỗi bài để bắt đầu thói quen tập đều.',
    steps: [walk(120, 'Đi bộ khởi động'), camera('squat', 5, 45), camera('push_up', 4, 30), walk(120, 'Đi bộ thả lỏng')] },
  { id: 'consistency-base', goal: 'CONSISTENCY', title: 'Toàn thân cơ bản', minutes: 14,
    description: 'Hai vòng squat và chống đẩy với thời gian nghỉ giữa các hiệp.',
    steps: [walk(180, 'Đi bộ khởi động'), camera('squat', 6, 60), camera('push_up', 4, 60),
      camera('squat', 6, 60), camera('push_up', 4, 45), walk(180, 'Đi bộ thả lỏng')] },
  { id: 'technique-short', goal: 'TECHNIQUE', title: 'Tập trung vào squat', minutes: 9,
    description: 'Lặp hai hiệp ngắn để chú ý biên độ và tư thế đứng cuối lần.',
    steps: [walk(120, 'Đi bộ khởi động'), camera('squat', 5, 60), camera('squat', 5, 40), walk(150, 'Đi bộ thả lỏng')] },
  { id: 'technique-base', goal: 'TECHNIQUE', title: 'Kỹ thuật squat và chống đẩy', minutes: 15,
    description: 'Hai hiệp mỗi bài để áp dụng góp ý ngay ở hiệp tiếp theo.',
    steps: [walk(180, 'Đi bộ khởi động'), camera('squat', 6, 75), camera('squat', 6, 75),
      camera('push_up', 5, 75), camera('push_up', 5, 45), walk(180, 'Đi bộ thả lỏng')] },
  { id: 'endurance-short', goal: 'ENDURANCE', title: 'Đi bộ và vận động ngắn', minutes: 10,
    description: 'Đi bộ nhẹ xen một hiệp squat.',
    steps: [walk(180, 'Đi bộ khởi động'), camera('squat', 6, 45), walk(300)] },
  { id: 'endurance-base', goal: 'ENDURANCE', title: 'Đi bộ kết hợp toàn thân', minutes: 18,
    description: 'Hai chặng đi bộ kết hợp squat và chống đẩy.',
    steps: [walk(240, 'Đi bộ khởi động'), camera('squat', 8, 45), walk(300), camera('push_up', 5, 45), walk(300, 'Đi bộ thả lỏng')] },
];

export const trainingLibrary = templates.map((template) => ({
  ...template, equipment: 'Không cần dụng cụ',
}));

export function chooseTrainingPlan(goal, availableMinutes, keepEasy = false) {
  const candidates = trainingLibrary.filter((template) => template.goal === goal.goal && template.minutes <= availableMinutes);
  const template = (keepEasy ? candidates[0] : candidates.at(-1)) ?? trainingLibrary.find((item) => item.goal === goal.goal);
  const steps = template.steps.map((step) => step.mode === 'CAMERA' && goal.level === 'RETURNING'
    ? { ...step, targetReps: step.targetReps + 2 } : { ...step });
  return { ...template, steps };
}
