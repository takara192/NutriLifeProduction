import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { VideoView, useVideoPlayer } from 'expo-video';
import { isWeb, mediaUrl } from './api';
import { Button, Field, Loading, Notice } from './components';
import { Choices } from './profile-ui';
import { Card, Metrics, ResourceState, Row, amount, numberLabel, productStyles as p, useAction, useResource } from './product-ui';
import { styles as s } from './styles';
import { today } from './workspace-fields';
import { WorkoutCamera, cameraSupported } from './workout-camera';

export const executionPath = '/workout/execution';
const effortLabels = { EASY: 'Nhẹ', MEDIUM: 'Vừa sức', HARD: 'Khó' };
const painLabels = { WRIST: 'Cổ tay', SHOULDER: 'Vai', BACK: 'Lưng', KNEE: 'Gối', OTHER: 'Khác' };
const statuses = { COMPLETED: 'Hoàn thành', PARTIAL: 'Một phần', CANCELLED: 'Đã hủy', IN_PROGRESS: 'Đang tập' };
const deviceKey = 'nutrimate.workout.device';
let devicePromise;

function getDevice() {
  devicePromise ??= AsyncStorage.getItem(deviceKey).then(async (saved) => {
    if (saved) return saved;
    const id = Crypto.randomUUID();
    await AsyncStorage.setItem(deviceKey, id);
    return id;
  }).catch((error) => { devicePromise = null; throw error; });
  return devicePromise;
}

const remoteClip = /^\/workout-media\/([a-zA-Z0-9][a-zA-Z0-9._-]{0,120}\.mp4)$/;

function localClip(clip) {
  if (isWeb) return null;
  const name = remoteClip.exec(clip)?.[1];
  return name ? new File(Paths.cache, 'workout-media', name) : null;
}

async function downloadClips(packs) {
  const directory = new Directory(Paths.cache, 'workout-media');
  directory.create({ intermediates: true, idempotent: true });
  const clips = new Set(packs.flatMap((pack) => pack.snapshot.steps.flatMap((step) => (step.snapshot.media ?? []).map((item) => item.clip))).filter(Boolean));
  for (const clip of clips) {
    const file = localClip(clip);
    if (file && (!file.exists || !file.size)) {
      try {
        await File.downloadFileAsync(mediaUrl(clip), file, { idempotent: true });
      } catch (error) {
        if (file.exists) file.delete();
        throw error;
      }
    }
  }
}

async function readOfflineQueue(token, accountId) {
  const hash = (value) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, value);
  const legacy = 'nutrimate.workout.' + await hash(token);
  const key = accountId ? 'nutrimate.workout.user.' + await hash(mediaUrl('/') + accountId) : legacy;
  const [packs, session] = (await AsyncStorage.multiGet([key + '.packs', key + '.session'])).map(([, value]) => value);
  if (key === legacy) return { key, packs, session };
  const marker = key + '.migrated';
  if (await AsyncStorage.getItem(marker)) return { key, packs, session };
  const [oldPacks, oldSession] = (await AsyncStorage.multiGet([legacy + '.packs', legacy + '.session'])).map(([, value]) => value);
  const savedPacks = packs ?? oldPacks;
  const savedSession = session ?? oldSession;
  await AsyncStorage.multiSet([
    [key + '.packs', savedPacks ?? '[]'],
    [key + '.session', savedSession ?? 'null'],
    [marker, '1'],
  ]);
  return { key, packs: savedPacks, session: savedSession };
}

function Clip({ clip }) {
  const local = localClip(clip);
  const player = useVideoPlayer(local?.exists && local.size ? local.uri : mediaUrl(clip), (video) => {
    video.loop = true;
    video.muted = true;
  });
  return <VideoView style={p.image} player={player} contentFit="contain" surfaceType="textureView" />;
}

export function Feedback({ value, set, disabled }) {
  return <>
    <Choices label="Cảm nhận" choices={effortLabels} selected={[value.effort]} disabled={disabled}
      onChange={(effort) => set({ ...value, effort })} />
    <Choices label="Bạn có đau khi tập?" choices={{ yes: 'Có', no: 'Không' }} selected={[value.pain ? 'yes' : 'no']} disabled={disabled}
      onChange={(selected) => set({ ...value, pain: selected === 'yes', painArea: undefined })} />
    {value.pain && <Choices label="Vị trí đau" choices={painLabels} selected={[value.painArea]} disabled={disabled}
      onChange={(painArea) => set({ ...value, painArea })} />}
    <Field label="Ghi chú" value={value.note} onChangeText={(note) => set({ ...value, note })} multiline maxLength={1000} editable={!disabled} />
  </>;
}

function PendingSync({ offline, syncing, resume, sync }) {
  return <Card title={offline.run.snapshot.title}>
    <Text style={s.muted}>{offline.run.status === 'IN_PROGRESS' ? 'Buổi offline đang dở.' : 'Buổi offline đã lưu trên máy và đang chờ đồng bộ.'}</Text>
    {offline.run.status === 'IN_PROGRESS' ? <Button disabled={syncing} onPress={resume}>Tiếp tục buổi offline</Button>
      : <Button pending={syncing} disabled={syncing} onPress={sync}>Đồng bộ buổi đã lưu</Button>}
  </Card>;
}

export function WorkoutRun({ request, source, token, accountId, back }) {
  const active = useResource(request, executionPath);
  const action = useAction();
  const [device, setDevice] = useState(null);
  const [localKey, setLocalKey] = useState(null);
  const [prepared, setPrepared] = useState([]);
  const [offline, setOffline] = useState(null);
  const [run, setRun] = useState(null);
  const [feedback, setFeedback] = useState({ pain: false, note: '' });
  const [selectedMode, setSelectedMode] = useState(cameraSupported ? 'AI' : 'NORMAL');
  const [stage, setStage] = useState('ready');
  const [timer, setTimer] = useState(null);
  const [remaining, setRemaining] = useState(0);
  const [review, setReview] = useState(null);
  const [value, setValue] = useState('');
  const [lastNormal, setLastNormal] = useState(null);
  const [ending, setEnding] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cameraNotice, setCameraNotice] = useState(null);
  const clock = useRef({ seconds: 0, since: null });
  const pending = useRef(null);
  const start = useRef(null);
  const syncingOffline = useRef(false);
  const step = run?.snapshot.steps[run.state.cursor];
  const canControl = Boolean(run && run.device === device);
  const done = run && run.status !== 'IN_PROGRESS';
  const outOfDay = run && run.startedOn !== today();
  const isOffline = Boolean(run?.preparationId);

  useEffect(() => {
    let current = true;
    async function setup() {
      try {
        const id = await getDevice();
        if (!current) return;
        setDevice(id);
        if (!token || isWeb) return;
        const { key, packs, session } = await readOfflineQueue(token, accountId);
        if (!current) return;
        setLocalKey(key);
        setPrepared(JSON.parse(packs ?? '[]').filter((item) => item.expiresAt > Date.now()));
        setOffline(JSON.parse(session ?? 'null'));
      } catch {
        if (current) action.setNotice({ kind: 'error', text: 'Chưa đọc được dữ liệu tập luyện cục bộ.' });
      }
    }
    void setup();
    return () => { current = false; };
  }, [token, accountId]);

  function timeSpent() {
    const value = clock.current;
    return value.seconds + (value.since === null ? 0 : (performance.now() - value.since) / 1000);
  }

  function stopClock() {
    clock.current = { seconds: timeSpent(), since: null };
  }

  function loadRun(value) {
    setRun(value);
    clock.current = { seconds: value.activeSeconds, since: null };
    setReview(null);
    setLastNormal(null);
    setTimer(null);
    setStage('ready');
    setFeedback(value.state.feedback ?? { pain: false, note: '' });
    setEnding(!value.snapshot.steps[value.state.cursor]);
    setCancelling(false);
  }

  async function startOnline(choice) {
    if (active.data?.data) { loadRun(active.data.data); return; }
    const signature = JSON.stringify(choice);
    if (start.current?.signature !== signature) start.current = { signature, id: Crypto.randomUUID() };
    const { data } = await request(executionPath, { method: 'POST', body: { id: start.current.id, device, source: choice } });
    start.current = null;
    loadRun(data);
  }

  async function saveOffline(value) {
    await AsyncStorage.setItem(localKey + '.session', JSON.stringify(value));
    setOffline(value);
  }

  async function startOffline(pack) {
    if (offline || active.data?.data || pack.expiresAt <= Date.now()) throw new Error('Gói offline đã hết hạn hoặc đang có buổi tập dở.');
    const value = { id: Crypto.randomUUID(), preparationId: pack.id, source: pack.source, snapshot: pack.snapshot,
      status: 'IN_PROGRESS', startedOn: today(), startedMs: Date.now(), device, epoch: 1, revision: 1, activeSeconds: 0,
      state: { cursor: 0, results: [], paused: false, feedback: null } };
    await saveOffline({ run: value, commands: [] });
    loadRun(value);
  }

  async function syncOffline() {
    if (!offline || offline.run.status === 'IN_PROGRESS' || syncingOffline.current) return;
    syncingOffline.current = true;
    try {
      const value = offline.run;
      const { data } = await request(executionPath + '/offline/sync', { method: 'POST', body: {
        runId: value.id, preparationId: value.preparationId, device: value.device, startedMs: value.startedMs, commands: offline.commands,
      } });
      const remainingPacks = prepared.filter((item) => item.id !== value.preparationId);
      await AsyncStorage.multiSet([[localKey + '.packs', JSON.stringify(remainingPacks)], [localKey + '.session', 'null']]);
      setOffline(null);
      setPrepared(remainingPacks);
      loadRun(data);
      await active.reload();
    } finally {
      syncingOffline.current = false;
    }
  }

  useEffect(() => {
    if (!localKey || !offline || offline.run.status === 'IN_PROGRESS') return;
    let closed = false;
    let timer;
    const sync = () => {
      clearTimeout(timer);
      if (AppState.currentState === 'background' || AppState.currentState === 'inactive') return;
      void action.run(async () => {
        try {
          await syncOffline();
        } catch (error) {
          if (!closed && error.status === 0) timer = setTimeout(sync, 30000);
          throw error;
        }
      }, 'Đã đồng bộ buổi tập.');
    };
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });
    timer = setTimeout(sync, 0);
    return () => { closed = true; clearTimeout(timer); subscription.remove(); };
  }, [localKey, offline]);

  async function command(name, details = {}) {
    const signature = JSON.stringify([run.id, run.revision, name, details]);
    if (pending.current?.signature !== signature) pending.current = { signature, body: {
      commandId: Crypto.randomUUID(), action: name, device, revision: run.revision, epoch: run.epoch,
      cursor: run.state.cursor, activeSeconds: Math.floor(timeSpent()), ...details,
    } };
    const body = pending.current.body;
    let next;
    if (isOffline) {
      if (outOfDay && !['FINISH', 'CANCEL'].includes(name)) throw new Error('Buổi đã qua ngày. Lưu phần đã tập hoặc hủy.');
      if (name === 'TAKE_OVER') throw new Error('Buổi offline thuộc thiết bị hiện tại.');
      const state = { ...run.state, results: [...run.state.results] };
      if (name === 'SET' || name === 'SKIP') {
        state.cursor += 1;
        state.results.push(name === 'SKIP' ? { mode: 'SKIPPED' } : { ...details.result, mode: details.result.analysis ? 'AI' : 'NORMAL' });
      }
      if (name === 'CONFIRM_LAST') state.results[state.cursor - 1] = { ...state.results[state.cursor - 1], value: details.value };
      if (name === 'PAUSE' || name === 'RESUME') state.paused = name === 'PAUSE';
      if (name === 'FINISH') state.feedback = details.feedback;
      next = { ...run, state, activeSeconds: body.activeSeconds, revision: run.revision + 1,
        status: name === 'FINISH' ? 'PENDING_SYNC' : name === 'CANCEL' ? 'CANCEL_PENDING_SYNC' : run.status };
      await saveOffline({ run: next, commands: [...offline.commands, { ...body, recordedMs: Date.now() }] });
    } else {
      try {
        ({ data: next } = await request(executionPath + '/' + encodeURIComponent(run.id) + '/commands', { method: 'POST', body }));
      } catch (error) {
        if (error.status === 409) {
          const latest = await request(executionPath + '/' + encodeURIComponent(run.id));
          loadRun(latest.data);
        }
        throw error;
      }
    }
    pending.current = null;
    setRun(next);
    return next;
  }

  async function checkpoint(result) {
    const next = await command(result ? 'SET' : 'SKIP', result ? { result } : {});
    setReview(null);
    setCameraNotice(null);
    setLastNormal(result && !result.analysis ? result.value : null);
    if (result && !result.analysis) setValue(String(result.value));
    if (!next.snapshot.steps[next.state.cursor]) {
      stopClock();
      setEnding(true);
      setStage('ready');
      return;
    }
    const rest = step?.rest ?? 0;
    setStage(rest > 0 ? 'rest' : 'ready');
    if (rest > 0) setTimer({ end: performance.now() + rest * 1000, stage: 'rest' });
  }

  function begin(mode = selectedMode) {
    action.run(async () => {
      if (run.state.paused) await command('RESUME');
      setLastNormal(null);
      if (mode === 'AI' && step.ai && cameraSupported) {
        clock.current.since ??= performance.now();
        setStage('camera');
        return;
      }
      const seconds = step.snapshot.measurement === 'SECONDS' ? step.target : step.target * (step.snapshot.tempoSeconds ?? 3);
      setStage('prepare');
      setRemaining(3);
      setTimer({ end: performance.now() + 3000, stage: 'prepare', seconds: Math.floor(seconds) });
    });
  }

  useEffect(() => {
    if (!timer) return;
    const tick = () => {
      const left = Math.max(0, Math.ceil((timer.end - performance.now()) / 1000));
      setRemaining(left);
      if (left) return;
      if (timer.stage === 'prepare') {
        clock.current.since ??= performance.now();
        setStage('countdown');
        setRemaining(timer.seconds);
        setTimer({ ...timer, end: performance.now() + timer.seconds * 1000, stage: 'countdown' });
        return;
      }
      setTimer(null);
      if (timer.stage === 'rest') { setStage('ready'); return; }
      const draft = { seconds: timer.seconds, value: step.target };
      setReview(draft);
      setValue(String(draft.value));
      setStage('review');
      action.run(() => checkpoint(draft));
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [timer, step]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') return;
      stopClock();
      setTimer(null);
      setReview(null);
      setStage('ready');
    });
    return () => subscription.remove();
  }, []);

  async function pause() {
    stopClock();
    setTimer(null);
    setReview(null);
    setStage('ready');
    await command('PAUSE');
  }

  async function finish() {
    if (run.source === 'PLAN' && !feedback.effort) throw new Error('Chọn cảm nhận của bạn trước khi lưu buổi.');
    if (feedback.pain && !feedback.painArea) throw new Error('Chọn vị trí đau.');
    stopClock();
    await command('FINISH', { feedback: { ...feedback, note: feedback.note.trim() } });
    setTimer(null);
    if (!isOffline) await active.reload();
  }

  if (!device) return <Card title="Buổi tập"><Notice value={action.notice} /><Loading label="Đang chuẩn bị thiết bị…" /></Card>;
  if (done) return <Card title={run.snapshot.title}>
    <Text style={s.muted}>{statuses[run.status] ?? 'Đã lưu offline, chờ đồng bộ'}</Text>
    <Metrics values={[['Phút hoạt động', numberLabel(run.activeSeconds / 60)], ['Kcal ước tính', numberLabel(run.state.kcalEstimate)]]} />
    <Notice value={action.notice} />
    {isOffline && <Button disabled={action.busy} onPress={() => action.run(syncOffline, 'Đã đồng bộ buổi tập.')}>Đồng bộ buổi tập</Button>}
    <Button kind="secondary" onPress={back}>Về Vận động</Button>
  </Card>;
  if (!run) return <Card title="Chuẩn bị buổi tập">
    <ResourceState resource={active} />
    <Notice value={action.notice} />
    {offline && <PendingSync offline={offline} syncing={action.busy}
      resume={() => loadRun(offline.run)} sync={() => action.run(syncOffline, 'Đã đồng bộ buổi tập.')} />}
    {!offline && active.data?.data && <Button onPress={() => loadRun(active.data.data)}>Tiếp tục buổi đang dở</Button>}
    {!offline && !active.data?.data && source && <Button disabled={action.busy} pending={action.busy}
      onPress={() => action.run(() => startOnline(source))}>Mở buổi tập</Button>}
    {localKey && !offline && !active.data?.data && <>
      <Button kind="secondary" disabled={action.busy} onPress={() => action.run(async () => {
        const { data } = await request(executionPath + '/offline/preparations', { method: 'POST', body: { device } });
        await downloadClips(data);
        await AsyncStorage.setItem(localKey + '.packs', JSON.stringify(data));
        setPrepared(data);
      }, 'Đã lưu gói tập trên thiết bị.')}>Chuẩn bị buổi để tập offline</Button>
      {prepared.filter((item) => item.expiresAt > Date.now()).map((item) => <Row key={item.id} title={item.snapshot.title}
        detail="Tập offline" onPress={() => action.run(() => startOffline(item))} />)}
    </>}
    <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
  </Card>;
  return <Card title={run.snapshot.title}>
    <Text style={s.muted}>Hiệp {Math.min(run.state.cursor + 1, run.snapshot.steps.length)}/{run.snapshot.steps.length}{isOffline ? ' · Offline' : ''}</Text>
    <Notice value={action.notice ?? cameraNotice} />
    {!canControl ? <>
      <Text style={s.muted}>Buổi đang được điều khiển trên thiết bị khác.</Text>
      <Button disabled={action.busy} onPress={() => action.run(async () => loadRun(await command('TAKE_OVER')))}>Chuyển điều khiển về máy này</Button>
    </> : ending || outOfDay ? <>
      {lastNormal != null && !outOfDay && <View style={s.form}>
        <Field label="Số xác nhận hiệp vừa tập" value={value} onChangeText={setValue} keyboardType="number-pad" />
        <Button kind="secondary" disabled={action.busy || !/^\d+$/.test(value) || Number(value) > lastNormal}
          onPress={() => action.run(async () => {
            await command('CONFIRM_LAST', { value: Number(value) });
          }, 'Đã cập nhật số xác nhận.')}>Chỉnh kết quả hiệp cuối</Button>
      </View>}
      <Feedback value={feedback} set={setFeedback} disabled={action.busy} />
      <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(finish)}>Lưu buổi tập</Button>
    </> : step && <>
      <Text style={s.sectionTitle}>{step.snapshot.exerciseName} · {step.snapshot.name}</Text>
      <Text style={s.muted}>{step.target} {step.snapshot.measurement === 'SECONDS' ? 'giây' : 'lần'}
        {step.side === 'LEFT' ? ' · Bên trái' : step.side === 'RIGHT' ? ' · Bên phải' : ''}</Text>
      {stage !== 'camera' && step.snapshot.media?.[0]?.clip && <Clip key={step.snapshot.media[0].clip} clip={step.snapshot.media[0].clip} />}
      {stage === 'ready' && <>
        <Text style={s.muted}>{step.snapshot.instructions}</Text>
        {step.ai && cameraSupported && <Choices label="Chế độ tập" choices={{ AI: 'AI thông minh', NORMAL: 'Thông thường' }}
          selected={[selectedMode]} onChange={setSelectedMode} disabled={action.busy} />}
        <Button disabled={action.busy} onPress={() => begin()}>Bắt đầu hiệp</Button>
      </>}
      {stage === 'prepare' && <Text accessibilityLiveRegion="polite" style={s.title}>Chuẩn bị · {remaining}</Text>}
      {stage === 'countdown' && <Text accessibilityLiveRegion="polite" style={s.title}>{remaining} giây</Text>}
      {stage === 'rest' && <><Text style={s.title}>Nghỉ · {remaining} giây</Text>
        <View style={s.actions}>
          <Button kind="secondary" onPress={() => setTimer((current) => current?.stage === 'rest'
            ? { ...current, end: current.end + 60000 } : current)}>Nghỉ thêm 60 giây</Button>
          <Button kind="secondary" onPress={() => { setTimer(null); setStage('ready'); }}>Tiếp tục</Button>
        </View>
      </>}
      {lastNormal != null && (stage === 'rest' || stage === 'ready') && <>
        <Field label="Số xác nhận hiệp vừa tập" value={value} onChangeText={setValue} keyboardType="number-pad" />
        <Button kind="secondary" disabled={action.busy || !/^\d+$/.test(value) || Number(value) > lastNormal}
          onPress={() => action.run(async () => {
            await command('CONFIRM_LAST', { value: Number(value) });
          }, 'Đã cập nhật số xác nhận.')}>Chỉnh kết quả hiệp trước</Button>
      </>}
      {stage === 'camera' && <WorkoutCamera key={run.state.cursor} step={step} onResult={(result) => {
        setReview(result); setValue(String(result.value)); setStage('review');
      }} onFallback={(message) => {
        if (message) setCameraNotice({ kind: 'info', text: message });
        begin('NORMAL');
      }} />}
      {stage === 'review' && review && <>
        {review.analysis && <Text style={s.muted}>Camera ghi nhận {review.analysis.count} · Đạt {review.analysis.qualified} · Cần chỉnh {review.analysis.adjust}</Text>}
        <Field label="Kết quả xác nhận" value={value} onChangeText={setValue} keyboardType="number-pad" editable={!action.busy} />
        <Button disabled={action.busy || !/^\d+$/.test(value) || (!review.analysis && Number(value) > review.value)}
          onPress={() => action.run(() => checkpoint({ ...review, value: Number(value) }))}>Lưu kết quả hiệp</Button>
      </>}
      <View style={s.actions}>
        {!run.state.paused && <Button kind="secondary" disabled={action.busy} onPress={() => action.run(pause)}>Tạm dừng</Button>}
        {!run.state.paused && <Button kind="secondary" disabled={action.busy} onPress={() => {
          setTimer(null); setStage('ready'); action.run(() => checkpoint());
        }}>Bỏ hiệp</Button>}
        <Button kind="secondary" disabled={action.busy} onPress={() => {
          stopClock(); setTimer(null); setStage('ready'); setEnding(true);
        }}>Kết thúc buổi</Button>
      </View>
    </>}
    <View style={s.actions}>
      {canControl && <Button kind={cancelling ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
        if (!cancelling) { setCancelling(true); return; }
        action.run(async () => {
          stopClock();
          setTimer(null);
          await command('CANCEL');
          if (!isOffline) await active.reload();
        });
      }}>{cancelling ? 'Xác nhận hủy buổi' : 'Hủy buổi'}</Button>}
      <Button kind="secondary" disabled={action.busy} onPress={back}>Về Vận động</Button>
    </View>
  </Card>;
}
