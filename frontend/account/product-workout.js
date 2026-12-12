import React, { useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Button, Field, Notice } from './components';
import { Choices } from './profile-ui';
import { HealthConnectPanel } from './product-health-connect';
import { Card, DateBar, Heading, Metrics, ResourceState, Row, amount, monday, numberLabel, useAction, useResource } from './product-ui';
import { StravaPanel } from './product-strava';
import { executionPath, Feedback, WorkoutRun } from './workout-run';
import { styles as s } from './styles';
import { dateLabel, today } from './workspace-fields';

const planning = '/workout/planning';
const levels = { BEGINNER: 'Beginner', MEDIUM: 'Medium', ADVANCED: 'Advanced' };
const goals = { FAT_LOSS: 'Giảm mỡ', STRENGTH: 'Tăng sức mạnh', FLEXIBILITY: 'Dẻo dai' };
const days = { MON: 'T2', TUE: 'T3', WED: 'T4', THU: 'T5', FRI: 'T6', SAT: 'T7', SUN: 'CN' };
const lengths = { SHORT: 'Ngắn', FULL: 'Vừa', LONG: 'Dài' };
const defaults = { level: 'BEGINNER', goal: 'STRENGTH', length: 'FULL', weightKg: null,
  trainingDays: ['MON', 'WED', 'FRI'], reminderTime: null, healthAccepted: false };
const category = { WARMUP: 'Khởi động', MAIN: 'Bài chính', COOLDOWN: 'Giãn cơ' };
const runStatuses = { COMPLETED: 'Hoàn thành', PARTIAL: 'Một phần', CANCELLED: 'Đã hủy' };
const unit = (measurement) => measurement === 'SECONDS' ? 'giây' : 'lần';
const uri = encodeURIComponent;

function WorkoutSettings({ request, account, profile, onSaved, back }) {
  const [values, setValues] = useState(() => ({ ...defaults,
    ...Object.fromEntries(Object.keys(defaults).map((key) => [key, profile ? profile[key] : defaults[key]])),
  }));
  const [preview, setPreview] = useState(null);
  const [previewSequence, setPreviewSequence] = useState(null);
  const [edits, setEdits] = useState([]);
  const [key, setKey] = useState(Crypto.randomUUID);
  const [confirmed, setConfirmed] = useState(false);
  const action = useAction();
  function set(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
    setPreview(null);
    setEdits([]);
    setConfirmed(false);
  }
  function settings() {
    const weightKg = values.weightKg == null || values.weightKg === '' ? null : amount(values.weightKg);
    if (!values.healthAccepted || (weightKg != null && !(weightKg > 0 && weightKg <= 700))) throw new Error('Kiểm tra cân nặng và xác nhận lưu ý sức khỏe.');
    if (values.trainingDays.length < 2 || values.trainingDays.length > (values.level === 'BEGINNER' ? 4 : 5)) throw new Error('Chọn số ngày tập phù hợp với trình độ.');
    return { ...values, weightKg, reminderTime: values.reminderTime || null, sessionsPerWeek: values.trainingDays.length };
  }
  async function previewPlan(nextEdits = [], program) {
    const { data } = await request(planning + '/preview', { method: 'POST', body: { settings: settings(), edits: nextEdits, program } });
    setPreview(data);
    setEdits(nextEdits);
    setKey(Crypto.randomUUID());
  }
  const session = preview?.sessions?.find((item) => item.sequence === previewSequence);
  if (session) return <WorkoutPlanDetail request={request} entry={session} editable back={() => setPreviewSequence(null)}
    applyEdit={async (edit) => {
      await previewPlan([...edits, edit], preview.program);
      setPreviewSequence(null);
    }} />;
  return <Card title="Cài đặt tập luyện">
    <Choices label="Trình độ" choices={levels} selected={[values.level]} onChange={(value) => set('level', value)} />
    <Choices label="Mục tiêu" choices={goals} selected={[values.goal]} onChange={(value) => set('goal', value)} />
    <Choices label="Độ dài buổi" choices={lengths} selected={[values.length]} onChange={(value) => set('length', value)} />
    <Choices label="Ngày tập" choices={days} selected={values.trainingDays} multiple onChange={(value) => set('trainingDays',
      Object.keys(days).filter((day) => day === value ? !values.trainingDays.includes(day) : values.trainingDays.includes(day)))} />
    {account?.weightKg != null ? <Text style={s.muted}>Cân nặng từ hồ sơ · {numberLabel(account.weightKg)} kg</Text> :
      <Field label="Cân nặng (kg, tùy chọn)" value={String(values.weightKg ?? '')} onChangeText={(value) => set('weightKg', value)} keyboardType="decimal-pad" />}
    <Field label="Giờ nhắc (HH:mm, tùy chọn)" value={values.reminderTime ?? ''} onChangeText={(value) => set('reminderTime', value)} maxLength={5} />
    <Text style={s.muted}>Dừng lại nếu thấy đau. Trao đổi với bác sĩ nếu bạn có bệnh lý ảnh hưởng đến tập luyện.</Text>
    <Choices label="Lưu ý sức khỏe" choices={{ read: 'Tôi đã đọc lưu ý' }} multiple selected={values.healthAccepted ? ['read'] : []}
      onChange={() => set('healthAccepted', !values.healthAccepted)} />
    <Notice value={action.notice} />
    <View style={s.actions}>
      <Button disabled={action.busy} onPress={() => action.run(() => previewPlan())}>Xem đề xuất</Button>
      {profile?.version && <Button kind="secondary" disabled={action.busy} onPress={() => action.run(async () => {
        await request(planning + '/profile', { method: 'PUT', body: { settings: settings(), version: profile.version } });
        await onSaved();
      })}>Cập nhật cài đặt</Button>}
      <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
    </View>
    {preview && <>
      <Text style={s.sectionTitle}>Kế hoạch đề xuất</Text><Text style={s.muted}>{preview.explanation}</Text>
      {preview.sessions?.map((item) => <Row key={item.sequence} title={item.title} detail={'Buổi ' + item.sequence}
        onPress={action.busy ? undefined : () => setPreviewSequence(item.sequence)} />)}
      {preview.replacing && <Choices label="Kế hoạch hiện tại sẽ được thay thế" choices={{ confirm: 'Đồng ý thay kế hoạch' }} selected={confirmed ? ['confirm'] : []}
        multiple onChange={() => setConfirmed(!confirmed)} />}
      <Button disabled={action.busy || Boolean(preview.replacing && !confirmed)} onPress={() => action.run(async () => {
        await request(planning + '/plans', { method: 'POST', body: {
          settings: settings(), edits, program: preview.program, replacing: preview.replacing ?? null,
          profileVersion: preview.profileVersion ?? null, confirmReplace: Boolean(preview.replacing && confirmed), requestId: key,
        } });
        await onSaved();
      })}>Bắt đầu kế hoạch</Button>
    </>}
  </Card>;
}

function WorkoutCatalog({ request, mode, entry, back, accept, exerciseCategory }) {
  const catalog = useResource(request, '/workout/library/exercises');
  const [selected, setSelected] = useState(null);
  const [name, setName] = useState(entry?.name ?? '');
  const [items, setItems] = useState(entry?.items ?? []);
  const [date, setDate] = useState(entry?.dates?.[0] ?? '');
  const action = useAction();
  const exerciseList = catalog.data?.data ?? [];
  const planEdit = mode === 'addPlan' || mode === 'replacePlan';
  const group = mode === 'free' ? 'MAIN' : exerciseCategory;
  const include = group ? exerciseList.filter((item) => item.category === group) : exerciseList;
  const changeItem = (index, changes) => setItems((all) => all.map((item, i) => i === index ? { ...item, ...changes } : item));
  return <Card title={mode === 'library' ? 'Thư viện bài tập' : mode === 'set' ? 'Set tập'
    : planEdit ? 'Chọn bài cho kế hoạch' : 'Chọn bài tập tự do'}>
    <ResourceState resource={catalog} />
    {mode === 'set' && <>
      <Field label="Tên set" value={name} onChangeText={setName} maxLength={120} />
      <Field label="Ngày xếp set (YYYY-MM-DD, tùy chọn)" value={date} onChangeText={setDate} maxLength={10} />
    </>}
    {include.map((exercise) => <View key={exercise.code}>
      <Row title={exercise.name} detail={category[exercise.category]} onPress={() => setSelected(selected === exercise.code ? null : exercise.code)} />
      {selected === exercise.code && exercise.variants?.map((item) => <Row key={item.code} title={item.name}
        detail={mode === 'library' ? item.instructions : (item.measurement === 'SECONDS' ? 'Thời gian' : 'Số lần')}
        onPress={mode === 'library' ? undefined : () => {
          const selection = { exerciseCode: exercise.code, variantCode: item.code,
            sets: 1, target: item.measurement === 'SECONDS' ? 20 : 8, restSeconds: 20,
            snapshot: { category: exercise.category, exerciseName: exercise.name, name: item.name, measurement: item.measurement } };
          setItems((current) => planEdit ? [selection] : [...current, selection]);
          setSelected(null);
        }} />)}
    </View>)}
    {items.map((item, i) => <View key={item.exerciseCode + ':' + i} style={s.form}>
      <Text style={s.sectionTitle}>{item.snapshot?.exerciseName ?? item.exerciseCode} · {item.snapshot?.name ?? item.variantCode}</Text>
      {mode !== 'replacePlan' && <>
        <Field label="Hiệp" value={String(item.sets)} onChangeText={(sets) => changeItem(i, { sets })} keyboardType="number-pad" />
        <Field label={item.snapshot?.measurement === 'SECONDS' ? 'Giây' : 'Lần'} value={String(item.target)} onChangeText={(target) => changeItem(i, { target })} keyboardType="number-pad" />
        <Field label="Giây nghỉ" value={String(item.restSeconds)} onChangeText={(restSeconds) => changeItem(i, { restSeconds })} keyboardType="number-pad" />
      </>}
      <Button kind="secondary" onPress={() => setItems((current) => current.filter((_, index) => index !== i))}>Bỏ bài</Button>
    </View>)}
    {mode !== 'library' && <Button disabled={action.busy || !items.length} onPress={() => action.run(async () => {
      const order = Object.keys(category);
      const ordered = [...items].sort((a, b) => order.indexOf(a.snapshot?.category) - order.indexOf(b.snapshot?.category));
      const content = ordered.map(({ exerciseCode, variantCode, sets, target, restSeconds }) => ({
        exerciseCode, variantCode, sets: amount(sets), target: amount(target), restSeconds: amount(restSeconds),
      }));
      if ((!planEdit && !ordered.some((item) => item.snapshot?.category === 'MAIN'))
        || content.some(({ sets, target, restSeconds }) => ![sets, target, restSeconds].every(Number.isInteger))) {
        throw new Error('Chọn ít nhất một bài chính và nhập số hiệp, mục tiêu, thời gian nghỉ hợp lệ.');
      }
      if (planEdit) { await accept(content[0]); return; }
      if (mode === 'free') { accept({ kind: 'FREE', warmup: true, items: content }); return; }
      await request(planning + '/sets' + (entry?.id ? '/' + uri(entry.id) : ''), { method: entry?.id ? 'PUT' : 'POST', body: {
        name: name.trim(), dates: date.trim() ? [date.trim()] : [], items: content, ...(entry?.id ? { version: entry.version } : {}),
      } });
      await accept();
    })}>{mode === 'set' ? 'Lưu set' : planEdit ? 'Dùng bài này' : 'Chuẩn bị buổi tập'}</Button>}
    <Notice value={action.notice} />
    <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
  </Card>;
}

function WorkoutJournal({ request, back }) {
  const list = useResource(request, executionPath + '/journal');
  const [entry, setEntry] = useState(null);
  const [editing, setEditing] = useState(false);
  const [feedback, setFeedback] = useState({ pain: false, note: '' });
  const [values, setValues] = useState({});
  const [deleting, setDeleting] = useState(false);
  const action = useAction();
  const items = list.data?.data;
  async function update(body) {
    await request(executionPath + '/' + uri(entry.id), { method: 'PATCH', body: { revision: entry.revision, ...body } });
    setEntry(null);
    setEditing(false);
    setDeleting(false);
    await list.reload();
  }
  return <Card title={entry?.snapshot.title ?? 'Nhật ký tập luyện'}>
    <ResourceState resource={list} />
    <Notice value={action.notice} />
    {entry ? <>
      <Text style={s.muted}>{dateLabel(entry.startedOn)} · {runStatuses[entry.status] ?? entry.status}</Text>
      <Metrics values={[['Phút hoạt động', numberLabel(entry.activeSeconds / 60)], ['Kcal ước tính', numberLabel(entry.state.kcalEstimate)]]} />
      {entry.state.results.map((result, index) => {
        const step = entry.snapshot.steps[index];
        const title = step.snapshot.exerciseName + ' · Hiệp ' + step.set;
        return <View key={index} style={s.form}>
          {editing && result.mode !== 'SKIPPED'
            ? <Field label={title + ' (' + unit(step.snapshot.measurement) + ')'} value={values[index] ?? String(result.value)}
              onChangeText={(value) => setValues((current) => ({ ...current, [index]: value }))} keyboardType="number-pad" editable={!action.busy} />
            : <Row title={title} detail={result.mode === 'SKIPPED' ? 'Bỏ hiệp' : result.value + ' ' + unit(step.snapshot.measurement)} />}
          {result.analysis && <Text style={s.muted}>Camera ghi nhận {result.analysis.count} · Đạt {result.analysis.qualified}</Text>}
        </View>;
      })}
      {editing ? <Feedback value={feedback} set={setFeedback} disabled={action.busy} />
        : Boolean(entry.state.feedback?.note) && <Text style={s.muted}>{entry.state.feedback.note}</Text>}
      <View style={s.actions}>
        {editing ? <Button disabled={action.busy} onPress={() => action.run(async () => {
          const changes = Object.entries(values).map(([index, value]) => ({ index: Number(index), value: amount(value) }));
          if (changes.some(({ value }) => !Number.isInteger(value) || value < 0 || value > 3600)) throw new Error('Nhập số xác nhận hợp lệ cho từng hiệp.');
          if (feedback.pain && !feedback.painArea) throw new Error('Chọn vị trí đau.');
          await update({ ...feedback, note: feedback.note.trim(), values: changes });
        })}>Lưu chỉnh sửa</Button>
          : <Button disabled={action.busy} onPress={() => setEditing(true)}>Sửa nhật ký</Button>}
        {entry.state.adjustment && !entry.state.adjustment.undone && <Button kind="secondary" disabled={action.busy}
          onPress={() => action.run(() => update({ undo: true }))}>Hoàn tác điều chỉnh</Button>}
        <Button kind={deleting ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
          if (deleting) action.run(() => update({ remove: true })); else setDeleting(true);
        }}>{deleting ? 'Xác nhận xóa buổi' : 'Xóa buổi'}</Button>
        <Button kind="secondary" disabled={action.busy} onPress={() => { setEditing(false); setDeleting(false); setEntry(null); }}>Về nhật ký</Button>
      </View>
    </> : <>
      {items?.length === 0 && <Text style={s.muted}>Chưa có buổi đã lưu.</Text>}
      {items?.map((item) => <Row key={item.id} title={item.snapshot.title} detail={dateLabel(item.startedOn) + ' · ' + (runStatuses[item.status] ?? item.status)}
        onPress={() => { setEntry(item); setValues({}); setFeedback({ pain: false, note: '', ...item.state.feedback }); }} />)}
      <Button kind="secondary" onPress={back}>Quay lại</Button>
    </>}
  </Card>;
}

function WorkoutProgress({ request, startRun, back }) {
  const [period, setPeriod] = useState('WEEK');
  const [date, setDate] = useState(today);
  const report = useResource(request, executionPath + '/progress?period=' + period + '&date=' + date);
  const data = report.data?.data;
  return <Card title="Thống kê tập luyện">
    <Choices label="Kỳ xem" choices={{ WEEK: 'Tuần', MONTH: 'Tháng', YEAR: 'Năm' }} selected={[period]} onChange={setPeriod} />
    <DateBar day={date} onChange={setDate} />
    <ResourceState resource={report} />
    {data && <>
      <Text style={s.muted}>{dateLabel(data.first)} – {dateLabel(data.last)}</Text>
      <Metrics values={[['Buổi tập', numberLabel(data.count)], ['Hoàn thành', numberLabel(data.complete)],
        ['Phút hoạt động', numberLabel(data.activeSeconds / 60)], ['Kcal ước tính', numberLabel(data.kcalEstimate)]]} />
      <Text style={s.muted}>Tuần này · {data.week.days}{data.week.target ? '/' + data.week.target : ''} ngày tập · Chuỗi {data.week.streak} tuần</Text>
      {data.plan && <Text style={s.muted}>Kế hoạch · {Math.min(data.plan.nextSequence - 1, data.plan.total)}/{data.plan.total} buổi</Text>}
      {data.chart?.filter(([, count]) => count > 0).map(([day, count]) => <Row key={day} title={day} detail={count + ' buổi'} />)}
      {data.exercises?.map((row) => <View key={row.key} style={s.form}>
        <Row title={row.name + ' · ' + row.variant} detail={'Tổng ' + row.confirmed + ' ' + unit(row.unit) + ' · Hiệp tốt nhất ' + row.best} />
        {row.quality?.map((point) => <Text key={point.week + point.version} style={s.muted}>
          {dateLabel(point.week)} · {point.qualified}/{point.observed} {unit(row.unit)} đạt
        </Text>)}
      </View>)}
      {data.tests?.map((test) => <View key={test.id} style={s.form}>
        <Row title={test.title} detail={dateLabel(test.date)} />
        {test.items.map((item) => <Text key={item.key} style={s.muted}>
          {item.name} · {item.measured == null ? 'Chưa đo AI' : item.measured + '/' + item.target + ' ' + unit(item.unit)}
          {item.previousMeasured != null ? ' · Lần trước ' + item.previousMeasured : ''}
        </Text>)}
      </View>)}
      {data.suggestion?.nextLevel && <Text style={s.sectionTitle}>Đề xuất mốc tập · {levels[data.suggestion.nextLevel]}</Text>}
      {data.suggestion?.canRetake && <Button onPress={() => startRun({ kind: 'TEST_RETAKE', planId: data.suggestion.planId, id: data.suggestion.sessionId })}>Làm lại bài kiểm tra</Button>}
    </>}
    <Button kind="secondary" onPress={back}>Quay lại</Button>
  </Card>;
}

function WorkoutPlanDetail({ request, entry, plan, editable, back, saved, applyEdit }) {
  const [format, setFormat] = useState('full');
  const [chosen, setChosen] = useState(null);
  const [fields, setFields] = useState(null);
  const [scope, setScope] = useState('ONE');
  const [confirm, setConfirm] = useState(null);
  const [pick, setPick] = useState(null);
  const [newItemKey, setNewItemKey] = useState(null);
  const action = useAction();
  async function save(edit) {
    if (applyEdit) { await applyEdit(edit); return; }
    await request(planning + '/plans/' + uri(plan.id), { method: 'PATCH', body: { version: plan.version, edits: [edit] } });
    await saved();
  }
  function select(item) {
    setChosen(item);
    setFields({ sets: String(item.sets), target: String(item.target), restSeconds: String(item.restSeconds) });
    setConfirm(null);
  }
  if (pick) return <WorkoutCatalog request={request} mode={pick === 'add' ? 'addPlan' : 'replacePlan'}
    exerciseCategory={pick === 'replace' ? chosen.snapshot.category : undefined}
    back={() => setPick(null)} accept={async (item) => {
      const base = { type: pick, sequence: entry.sequence, format, itemKey: pick === 'add' ? newItemKey : chosen.itemKey };
      await save(pick === 'add' ? { ...base, ...item } : {
        ...base, scope, exerciseCode: item.exerciseCode, variantCode: item.variantCode,
      });
    }} />;
  return <Card title={entry.title}>
    <Text style={s.muted}>Buổi {entry.sequence} · Tuần {entry.week}</Text>
    {!!entry.short?.length && <Choices label="Bản buổi tập" choices={{ full: 'Đầy đủ', short: 'Ngắn' }} selected={[format]}
      onChange={(value) => { setFormat(value); setChosen(null); setConfirm(null); }} />}
    {(entry[format] ?? []).map((item) => <Row key={item.itemKey} title={item.snapshot.exerciseName + ' · ' + item.snapshot.name}
      detail={item.sets + ' hiệp × ' + item.target + (item.snapshot.measurement === 'SECONDS' ? ' giây' : ' lần') + ' · nghỉ ' + item.restSeconds + ' giây'}
      onPress={editable ? () => select(item) : undefined} />)}
    {editable && chosen && <>
      <Choices label="Phạm vi" choices={{ ONE: 'Buổi này', REMAINING: 'Các buổi còn lại' }} selected={[scope]} onChange={setScope} />
      {Object.entries({ sets: 'Hiệp', target: 'Mục tiêu mỗi hiệp', restSeconds: 'Nghỉ (giây)' }).map(([key, label]) =>
        <Field key={key} label={label} value={fields[key]} onChangeText={(value) => setFields((current) => ({ ...current, [key]: value }))} keyboardType="number-pad" />)}
      <View style={s.actions}>
        <Button disabled={action.busy} onPress={() => action.run(async () => {
          const values = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, amount(value)]));
          if (!Object.values(values).every(Number.isInteger)) throw new Error('Kiểm tra số hiệp, mục tiêu và thời gian nghỉ.');
          await save({ type: 'values', itemKey: chosen.itemKey, sequence: entry.sequence, format, scope, ...values });
        })}>Lưu thay đổi</Button>
        <Button kind="secondary" disabled={action.busy} onPress={() => setPick('replace')}>Thay bài</Button>
        <Button kind={confirm === 'remove' ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
          if (confirm !== 'remove') { setConfirm('remove'); return; }
          action.run(() => save({ type: 'remove', itemKey: chosen.itemKey, sequence: entry.sequence, format, scope }));
        }}>{confirm === 'remove' ? 'Xác nhận bỏ bài' : 'Bỏ bài'}</Button>
      </View>
    </>}
    {editable && <Button kind="secondary" disabled={action.busy} onPress={() => {
      setNewItemKey(Crypto.randomUUID());
      setPick('add');
    }}>Thêm bài</Button>}
    {editable && <Button kind="secondary" disabled={action.busy} onPress={() => {
      if (confirm !== 'restore') { setConfirm('restore'); return; }
      action.run(() => save({ type: 'restore', sequence: entry.sequence }));
    }}>{confirm === 'restore' ? 'Xác nhận khôi phục' : 'Khôi phục buổi gốc'}</Button>}
    <Notice value={action.notice} />
    <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
  </Card>;
}

function WorkoutHistory({ request, history, back }) {
  const [id, setId] = useState(null);
  const [entry, setEntry] = useState(null);
  const details = useResource(request, id ? planning + '/plans/' + uri(id) : null);
  const result = details.data?.data;
  if (entry) return <WorkoutPlanDetail request={request} entry={entry} plan={result.plan} back={() => setEntry(null)} />;
  return <Card title="Lịch sử kế hoạch tập">
    <ResourceState resource={details} />
    {id ? <>
      {result?.sessions.map((session) => <Row key={session.id} title={session.title}
        detail={'Buổi ' + session.sequence} onPress={() => setEntry(session)} />)}
      <Button kind="secondary" onPress={() => setId(null)}>Về lịch sử</Button>
    </> : <>
      {history.length === 0 && <Text style={s.muted}>Chưa có kế hoạch đã lưu.</Text>}
      {history.map((plan) => <Row key={plan.id} title={goals[plan.goal] + ' · ' + (levels[plan.level] ?? plan.level)}
        detail={plan.startedOn} onPress={() => setId(plan.id)} />)}
      <Button kind="secondary" onPress={back}>Quay lại</Button>
    </>}
  </Card>;
}

export function WorkoutPanel({ request, token, accountId, stravaStatus, onStravaHandled }) {
  const [week, setWeek] = useState(() => monday(today()));
  const [mode, setMode] = useState('home');
  const [source, setSource] = useState(null);
  const [entry, setEntry] = useState(null);
  const [deleteSet, setDeleteSet] = useState(null);
  const overview = useResource(request, planning + '?week=' + week);
  const action = useAction();
  const data = overview.data?.data;
  const plan = data?.plan;
  const next = data?.today?.next;
  const view = stravaStatus ? 'strava' : mode;
  const back = () => { setMode('home'); setEntry(null); };
  async function saved() {
    await overview.reload();
    back();
  }
  function startRun(input) { setSource(input); setMode('run'); }
  if (view === 'run') return <WorkoutRun request={request} source={source} token={token} accountId={accountId} back={saved} />;
  if (view === 'settings') return <WorkoutSettings request={request} account={data?.account} profile={data?.profile} onSaved={saved} back={back} />;
  if (['library', 'set', 'free'].includes(view)) return <WorkoutCatalog key={view} request={request} mode={view} entry={entry}
    back={back} accept={view === 'free' ? startRun : saved} />;
  if (view === 'journal') return <WorkoutJournal request={request} back={back} />;
  if (view === 'progress') return <WorkoutProgress request={request} startRun={startRun} back={back} />;
  if (view === 'editPlan') return <WorkoutPlanDetail request={request} plan={plan} entry={entry}
    editable={plan?.status === 'ACTIVE' && entry.status === 'PENDING'} back={back} saved={saved} />;
  if (view === 'history') return <WorkoutHistory request={request} history={data?.history ?? []} back={back} />;
  if (view === 'healthConnect') return <HealthConnectPanel request={request} back={back} />;
  if (view === 'strava') return <>
    <StravaPanel request={request} callbackStatus={stravaStatus} onCallbackHandled={() => { setMode('strava'); onStravaHandled(); }} />
    <Button kind="secondary" onPress={back}>Về Vận động</Button>
  </>;
  return <>
    <Heading title="Vận động" />
    <Card title="Lịch tập" accent>
      <DateBar day={week} onChange={setWeek} weekly />
      <ResourceState resource={overview} />
      {data && <Text style={s.muted}>{next?.title ?? 'Chưa có buổi tập tiếp theo.'}</Text>}
      <View style={s.actions}>
        {next && plan && <Button onPress={() => startRun({ kind: 'PLAN', planId: plan.id, id: next.id })}>Mở buổi theo lịch</Button>}
        <Button kind="secondary" onPress={() => startRun(null)}>Buổi đang dở và offline</Button>
        <Button kind="secondary" onPress={() => setMode('free')}>Tập tự do</Button>
        <Button kind="secondary" onPress={() => setMode('settings')}>Cài kế hoạch</Button>
        <Button kind="secondary" onPress={() => setMode('history')}>Lịch sử kế hoạch</Button>
      </View>
      {data?.days?.filter((day) => day.planned).map((day) => <Row key={day.date} title={day.planned.title}
        detail={dateLabel(day.date) + ' · Buổi ' + day.planned.sequence} onPress={() => { setEntry(day.planned); setMode('editPlan'); }} />)}
    </Card>
    <Card title="Buổi tập và nguồn dữ liệu">
      <View style={s.actions}>
        <Button kind="secondary" onPress={() => setMode('journal')}>Nhật ký</Button>
        <Button kind="secondary" onPress={() => setMode('progress')}>Thống kê</Button>
        <Button kind="secondary" onPress={() => setMode('library')}>Thư viện bài tập</Button>
        <Button kind="secondary" onPress={() => setMode('strava')}>Strava</Button>
        <Button kind="secondary" onPress={() => setMode('healthConnect')}>Health Connect</Button>
      </View>
    </Card>
    <Card title="Set tự tạo">
      <Notice value={action.notice} />
      <Button kind="secondary" onPress={() => setMode('set')}>Tạo set</Button>
      {data?.sets?.map((item) => <View key={item.id} style={s.form}>
        <Row title={item.name} detail={item.items?.length + ' bài'} onPress={() => startRun({ kind: 'CUSTOM_SET', id: item.id })} />
        <View style={s.actions}>
          <Button kind="secondary" onPress={() => { setEntry(item); setMode('set'); }}>Chỉnh set</Button>
          <Button kind={deleteSet === item.id ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
            if (deleteSet !== item.id) { setDeleteSet(item.id); return; }
            action.run(async () => {
              await request(planning + '/sets/' + uri(item.id) + '?version=' + item.version, { method: 'DELETE' });
              setDeleteSet(null);
              await overview.reload();
            });
          }}>{deleteSet === item.id ? 'Xác nhận xóa set' : 'Xóa set'}</Button>
        </View>
      </View>)}
    </Card>
  </>;
}
