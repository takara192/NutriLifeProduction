import React, { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Field, LinkButton, Loading, Notice } from './components';
import { Choices } from './profile-ui';
import { styles as s } from './styles';
import { dateLabel, today, validDate } from './workspace-fields';

const weekdays = { mon: 'Thứ 2', tue: 'Thứ 3', wed: 'Thứ 4', thu: 'Thứ 5', fri: 'Thứ 6', sat: 'Thứ 7', sun: 'Chủ nhật' };
const nutritionFields = { protein_g: 'Protein', carbs_g: 'Tinh bột', fat_g: 'Chất béo' };
const newGoal = () => ({ effective_date: today(), calories_target: '', protein_g: '', carbs_g: '', fat_g: '' });

export function GoalsPanel({ request, onFinish }) {
  const [prompt, setPrompt] = useState('');
  const [transcript, setTranscript] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [draft, setDraft] = useState(null);
  const [goal, setGoal] = useState(newGoal);
  const [history, setHistory] = useState(null);
  const [view, setView] = useState('compose');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState(null);
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState(null);
  const [interpreter, setInterpreter] = useState(null);
  const confirmation = useRef(null);
  const running = useRef(false);
  const replyPrefix = `\nCâu hỏi bổ sung: ${question}\nTrả lời: `;
  const answerLimit = Math.max(0, Math.min(1500, 4000 - [...transcript + replyPrefix].length));

  useEffect(() => {
    let active = true;
    request('/assistant/config').then((value) => { if (active) setInterpreter(value); }).catch(() => {});
    return () => { active = false; };
  }, []);

  async function run(action, work) {
    if (running.current) return;
    running.current = true;
    setBusy(action);
    setNotice(null);
    try {
      await work();
    } catch (error) {
      if (error.status !== 401) setNotice({ kind: 'error', text: error.message });
    } finally {
      running.current = false;
      setBusy('');
    }
  }

  function generate() {
    const text = question ? transcript + replyPrefix + answer.trim() : prompt.trim();
    if (!(question ? answer.trim() : text)) return;
    run('ai', async () => {
      const response = await request(draft?.id ? `/setup-drafts/${draft.id}` : '/setup-drafts', {
        method: draft?.id ? 'PATCH' : 'POST',
        body: draft?.id ? { revision: draft.revision, answer: answer.trim() } : { text }, timeout: 135000,
      });
      if (response.interpreter) setInterpreter(response.interpreter);
      setDraft({ id: response.id, revision: response.revision, ...response.schedule,
        sessions_per_week: String(response.schedule?.sessions_per_week ?? 3),
        free_days: response.schedule?.free_days ?? ['mon', 'wed', 'fri'],
        reminder_times: response.schedule?.reminder_times?.join(', ') ?? '' });
      if (response.ai_status === 'needs_clarification') {
        setTranscript(text);
        setQuestion(response.question);
        setAnswer('');
      } else if (response.ai_status === 'ok') {
        setTranscript(text);
        setQuestion('');
      } else {
        // status "manual": the AI timed out or failed, so open the manual form instead of leaving a dead end.
        setQuestion('');
        setNotice({ kind: 'info', text: 'Chưa phân tích được yêu cầu. Bạn có thể nhập mục tiêu và lịch thủ công bên dưới.' });
      }
      if (response.suggested_effective_date) setGoal((old) => ({ ...old, effective_date: response.suggested_effective_date }));
    });
  }

  function editPrompt() {
    setDraft(null);
    setQuestion('');
    setTranscript('');
    setAnswer('');
    setNotice(null);
    setErrors({});
    confirmation.current = null;
  }

  function save() {
    const date = goal.effective_date.trim();
    const calories = Number(goal.calories_target);
    const macros = Object.fromEntries(Object.keys(nutritionFields).map((key) => [
      key, goal[key].trim() ? Number(goal[key].replace(',', '.')) : null,
    ]));
    const nextErrors = {};
    if (!validDate(date) || date < '2000-01-01' || date > '2100-01-01') {
      nextErrors.effective_date = 'Nhập ngày hợp lệ theo dạng YYYY-MM-DD.';
    }
    if (!Number.isInteger(calories) || calories < 1 || calories > 20000) {
      nextErrors.calories_target = 'Nhập số nguyên từ 1 đến 20.000 kcal.';
    }
    for (const [key, value] of Object.entries(macros)) {
      if (value !== null && !(value >= 0 && value <= 100000)) nextErrors[key] = 'Nhập số gam từ 0 đến 100.000.';
    }
    let schedule;
    if (draft) {
      const count = Number(draft.sessions_per_week);
      const times = [...new Set(draft.reminder_times.split(/[,\n]/).map((item) => item.trim()).filter(Boolean))];
      if (!Number.isInteger(count) || count < 1 || count > 7) nextErrors.sessions_per_week = 'Nhập số buổi từ 1 đến 7.';
      if (times.length > 10 || times.some((clock) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(clock))) {
        nextErrors.reminder_times = 'Nhập tối đa 10 giờ theo dạng HH:MM, cách nhau bằng dấu phẩy.';
      }
      schedule = { sessions_per_week: count, free_days: draft.free_days, reminder_times: times };
      if (times.length && draft.free_days.length * times.length !== count) {
        nextErrors.sessions_per_week = 'Số ngày × số giờ nhắc phải khớp số buổi tập mỗi tuần.';
      }
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    run('save', async () => {
      const body = { effective_date: date, calories_target: calories, ...macros };
      const fingerprint = JSON.stringify({ goal: body, schedule });
      let prepared = confirmation.current;
      if (!prepared || prepared.fingerprint !== fingerprint) {
        let currentDraft = draft;
        if (!currentDraft.id) currentDraft = await request('/setup-drafts', { method: 'POST', body: { text: '' } });
        const edited = await request(`/setup-drafts/${currentDraft.id}`, {
          method: 'PATCH', body: { revision: currentDraft.revision, goal: body, schedule },
        });
        prepared = { id: edited.id, revision: edited.revision, fingerprint };
        confirmation.current = prepared;
        setDraft((old) => ({ ...old, id: edited.id, revision: edited.revision }));
      }
      const response = await request(`/setup-drafts/${prepared.id}/confirm`, {
        method: 'POST', body: { revision: prepared.revision },
      });
      confirmation.current = null;
      setDraft(null);
      setPending(null);
      setGoal(newGoal());
      setPrompt('');
      setTranscript('');
      setHistory((old) => {
        const saved = response.goal ?? response;
        return old && [saved, ...old.filter((item) => item.effective_date !== saved.effective_date)]
          .sort((a, b) => b.effective_date.localeCompare(a.effective_date));
      });
      if (onFinish) onFinish('Đã lưu hồ sơ và mục tiêu.');
      else setNotice({ kind: 'success', text: 'Đã lưu mục tiêu.' });
    });
  }

  function openHistory() {
    setView('history');
    run('history', async () => setHistory(await request('/goals/history')));
  }

  function resumePending() {
    run('pending', async () => setPending(await request('/setup-drafts')));
  }

  function resume(item) {
    const schedule = item.schedule ?? {};
    setDraft({ id: item.id, revision: item.revision, sessions_per_week: String(schedule.sessions_per_week ?? 3),
      free_days: schedule.free_days ?? ['mon', 'wed', 'fri'], reminder_times: schedule.reminder_times?.join(', ') ?? '' });
    setGoal(item.goal ? Object.fromEntries(Object.entries({ ...newGoal(), ...item.goal }).map(([key, value]) => [key, value == null ? '' : String(value)])) : newGoal());
    setTranscript(item.source_text);
    setQuestion(item.ai_status === 'needs_clarification' ? item.question : '');
    setAnswer('');
    setPending(null);
    setView('compose');
    confirmation.current = null;
  }

  function manual() {
    setQuestion('');
    setDraft({ id: null, sessions_per_week: '3', free_days: ['mon', 'wed', 'fri'], reminder_times: '' });
    setNotice(null);
  }

  function goalField(key) {
    return {
      value: goal[key], editable: !busy, error: errors[key],
      onChangeText: (value) => {
        setGoal((old) => ({ ...old, [key]: value }));
        setErrors((old) => ({ ...old, [key]: null }));
      },
    };
  }

  function editSchedule(key, value) {
    setDraft((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: null }));
  }

  const activeId = history?.find((item) => item.effective_date <= today())?.id;
  return (
    <>
      {onFinish && <Text style={s.stepText}>Bước 3 / 3</Text>}
      <Text accessibilityRole="header" style={s.title}>
        {view === 'history' ? 'Lịch sử mục tiêu' : draft ? (draft.id ? 'Xem trước bản nháp' : 'Nhập mục tiêu thủ công') : 'Thiết lập mục tiêu'}
      </Text>
      <Notice value={notice} />
      {interpreter && <View style={s.device}>
        <Text style={s.fieldLabel}>Bộ xử lý: {interpreter.name}</Text>
        <Text style={s.muted}>{interpreter.description}</Text>
      </View>}
      {view === 'history' ? (
        <>
          {busy === 'history' && <Loading label="Đang tải lịch sử…" />}
          {history?.length === 0 && <Text style={s.muted}>Bạn chưa lưu mục tiêu nào.</Text>}
          {history?.map((item) => (
            <View key={item.id} style={s.device}>
              <View style={s.actions}>
                <Text style={s.sectionTitle}>{dateLabel(item.effective_date)}</Text>
                {item.id === activeId && <Text style={s.badge}>Đang áp dụng</Text>}
                {item.effective_date > today() && <Text style={s.badge}>Sắp áp dụng</Text>}
              </View>
              <Text style={s.fieldLabel}>{item.calories_target} kcal/ngày</Text>
              <Text style={s.muted}>
                {Object.entries(nutritionFields).map(([key, label]) => `${label} ${item[key] == null ? '—' : `${item[key]} g`}`).join(' · ')}
              </Text>
            </View>
          ))}
          <View style={s.actions}>
            <Button kind="secondary" disabled={Boolean(busy)} onPress={() => { setView('compose'); setNotice(null); }}>Về mục tiêu</Button>
            <LinkButton disabled={Boolean(busy)} onPress={openHistory}>Làm mới lịch sử</LinkButton>
          </View>
        </>
      ) : draft && !question ? (
        <View style={s.form}>
          {draft && (
            <>
              <Text style={s.sectionTitle}>Lịch tập và nhắc nhở</Text>
              <Field label="Số buổi tập mỗi tuần" value={draft.sessions_per_week} keyboardType="number-pad"
                error={errors.sessions_per_week} editable={!busy}
                onChangeText={(value) => editSchedule('sessions_per_week', value)} />
              <Choices label="Ngày có thể tập" choices={weekdays} selected={draft.free_days} multiple
                disabled={Boolean(busy)} onChange={(day) => editSchedule('free_days', draft.free_days.includes(day)
                  ? draft.free_days.filter((item) => item !== day) : [...draft.free_days, day])} />
              <Field label="Giờ nhắc" value={draft.reminder_times} placeholder="07:30, 18:00" error={errors.reminder_times}
                editable={!busy} onChangeText={(value) => editSchedule('reminder_times', value)} />
              <Text style={s.muted}>Giờ Việt Nam (UTC+7). Lịch bắt đầu từ ngày hiệu lực. Để trống giờ nếu không muốn nhận nhắc tập.</Text>
              <View style={s.rule} />
            </>
          )}
          <Text style={s.sectionTitle}>Ngày áp dụng và dinh dưỡng</Text>
          <View style={s.formColumns}>
            <View style={s.formColumn}><Field label="Ngày hiệu lực" placeholder="YYYY-MM-DD" maxLength={10} {...goalField('effective_date')} /></View>
            <View style={s.formColumn}><Field label="Năng lượng (kcal/ngày)" keyboardType="number-pad" {...goalField('calories_target')} /></View>
          </View>
          <View style={s.formColumns}>
            {Object.entries(nutritionFields).map(([key, label]) => (
              <View key={key} style={s.formColumn}><Field label={`${label} (g)`} keyboardType="decimal-pad" {...goalField(key)} /></View>
            ))}
          </View>
          <Text style={s.muted}>Nếu đã có mục tiêu cùng ngày hiệu lực, lần lưu này sẽ cập nhật mục tiêu đó.</Text>
          <View style={s.actions}>
            <Button onPress={save} pending={busy === 'save'}>{busy === 'save' ? 'Đang lưu…' : 'Xác nhận và lưu'}</Button>
            <Button kind="secondary" disabled={Boolean(busy)} onPress={editPrompt}>Quay lại yêu cầu</Button>
          </View>
        </View>
      ) : (
        <View style={s.form}>
          {question ? (
            <>
              <Text style={s.sectionTitle}>Cần thêm thông tin</Text>
              <Text style={s.muted}>{question}</Text>
              <Field label="Câu trả lời" value={answer} onChangeText={setAnswer} maxLength={answerLimit}
                multiline editable={!busy && answerLimit > 0} />
              {answerLimit === 0 && <Text style={s.muted}>Yêu cầu đã đạt giới hạn. Hãy rút gọn yêu cầu rồi thử lại.</Text>}
            </>
          ) : (
            <Field label="Yêu cầu bằng tiếng Việt" value={prompt} onChangeText={setPrompt} maxLength={300} multiline
              editable={!busy} placeholder="Ví dụ: Tôi muốn tập 3 buổi mỗi tuần vào thứ 2, 4, 6 và được nhắc lúc 18:00." />
          )}
          {busy === 'ai' && <Loading label="Đang phân tích yêu cầu…" />}
          <View style={s.actions}>
            <Button onPress={generate} disabled={Boolean(busy) || !(question ? answer.trim() : prompt.trim())}>
              {question ? 'Gửi câu trả lời' : 'Tạo bản nháp'}
            </Button>
            <Button kind="secondary" disabled={Boolean(busy)} onPress={manual}>
              Nhập thủ công
            </Button>
            {question && <LinkButton disabled={Boolean(busy)} onPress={editPrompt}>Đổi yêu cầu</LinkButton>}
          </View>
        </View>
      )}
      {view !== 'history' && (
        <View style={s.actions}>
          {onFinish ? <LinkButton disabled={Boolean(busy)} onPress={() => onFinish()}>Hoàn tất và thiết lập mục tiêu sau</LinkButton> :
            <LinkButton disabled={Boolean(busy)} onPress={openHistory}>Xem lịch sử mục tiêu</LinkButton>}
        </View>
      )}
      <LinkButton disabled={Boolean(busy)} onPress={resumePending}>Mở bản nháp chưa hoàn tất</LinkButton>
      {pending && <View style={s.form}>
        {pending.length === 0 && <Text style={s.muted}>Không có bản nháp còn hạn.</Text>}
        {pending.map((item) => <View key={item.id} style={s.device}>
          <Text style={s.muted}>{item.source_text || 'Thiết lập thủ công'} · phiên bản {item.revision}</Text>
          <Button kind="secondary" onPress={() => resume(item)}>Tiếp tục bản nháp</Button>
        </View>)}
      </View>}
    </>
  );
}
