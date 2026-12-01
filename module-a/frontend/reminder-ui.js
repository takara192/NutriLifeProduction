import React, { useEffect, useRef, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { isWeb } from './api';
import { Button, Field, Loading, Notice } from './components';
import { Choices } from './profile-ui';
import { getDevicePushToken } from './push';
import { color, styles as s } from './styles';
import { SchedulePanel } from './schedule-ui';

export const reminderTypes = { meal_log: 'Ghi bữa', workout: 'Tập luyện', meal_plan: 'Lập thực đơn' };
const weekdays = { MON: 'Thứ 2', TUE: 'Thứ 3', WED: 'Thứ 4', THU: 'Thứ 5', FRI: 'Thứ 6', SAT: 'Thứ 7', SUN: 'Chủ nhật' };
const cronDays = ['SUN', ...Object.keys(weekdays)];
const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (value) => String(value).padStart(2, '0');

function readWeekly(pattern) {
  const [minute, hour, monthDay, month, days, ...extra] = pattern.toUpperCase().trim().split(/\s+/);
  if (extra.length || monthDay !== '*' || month !== '*' || !/^\d{1,2}$/.test(minute) || !/^\d{1,2}$/.test(hour)) return null;
  const time = `${pad(Number(hour))}:${pad(Number(minute))}`;
  if (!clockPattern.test(time) || !days) return null;
  const selectedDays = days === '*' ? [] : days.split(',').map((part) => /^[0-7]$/.test(part) ? cronDays[Number(part)] : part);
  if (selectedDays.some((day) => !cronDays.includes(day))) return null;
  return { time, days: [...new Set(selectedDays)] };
}

function weeklyCron(time, days) {
  const [hour, minute] = time.split(':').map(Number);
  return `${minute} ${hour} * * ${days.length ? Object.keys(weekdays).filter((day) => days.includes(day)).join(',') : '*'}`;
}

function describeSchedule(pattern) {
  const weekly = readWeekly(pattern);
  if (!weekly) return `Cron: ${pattern}`;
  const days = weekly.days.length ? Object.keys(weekdays).filter((day) => weekly.days.includes(day)).map((day) => weekdays[day]) : ['Mỗi ngày'];
  return `${weekly.time} · ${days.join(', ')}`;
}

function rulePayload(rule, changes = {}) {
  return { type: rule.type, cron_pattern: rule.cron_pattern, is_active: rule.is_active,
    device_tokens: rule.device_tokens, active_from: rule.active_from, active_until: rule.active_until, ...changes };
}

function ActiveSwitch({ active, onChange, disabled, label = 'Bật lịch nhắc' }) {
  return (
    <View style={s.switchRow}>
      <Text style={s.fieldLabel}>{active ? 'Đang bật' : 'Đang tắt'}</Text>
      <Switch accessibilityLabel={label} accessibilityRole="switch" accessibilityState={{ checked: active, disabled }}
        value={active} onValueChange={onChange} disabled={disabled}
        trackColor={{ false: color.line, true: color.accent }} />
    </View>
  );
}

function DevicePush({ request, visible }) {
  const [enabled, setEnabled] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!visible || saving) return undefined;
    let current = true;
    request('/auth/push-device')
      .then((device) => { if (current) setEnabled(device.enabled); })
      .catch((failure) => { if (current && failure.status !== 401) setError(failure.message); });
    return () => { current = false; };
  }, [visible, retry, saving]);

  async function change(value) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      if (value) {
        const token = await getDevicePushToken();
        await request('/auth/push-device', { method: 'PUT', body: { token } });
      } else {
        await request('/auth/push-device', { method: 'DELETE' });
      }
      setEnabled(value);
    } catch (failure) {
      if (failure.status !== 401) setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={s.device}>
      <Text style={s.sectionTitle}>Nhận push trên thiết bị này</Text>
      <Text style={s.muted}>Nhận các lịch nhắc đang bật trong phiên đăng nhập này.</Text>
      {enabled !== null ? (
        <ActiveSwitch active={enabled} onChange={change} disabled={saving}
          label="Nhận push trên thiết bị này" />
      ) : !error && <Loading label="Đang kiểm tra đăng ký push…" />}
      {saving && <Text style={s.muted} accessibilityLiveRegion="polite">Đang cập nhật đăng ký push…</Text>}
      <Notice value={error && { kind: 'error', text: error }} />
      {enabled === null && error && <Button kind="secondary" onPress={() => {
        setError('');
        setRetry((value) => value + 1);
      }}>Thử lại</Button>}
    </View>
  );
}

function ReminderEditor({ item, saving, onSave, onCancel }) {
  const weekly = item && readWeekly(item.cron_pattern);
  const [type, setType] = useState(item?.type ?? 'meal_log');
  const [days, setDays] = useState(weekly?.days ?? []);
  const [time, setTime] = useState(weekly?.time ?? '18:00');
  const [advanced, setAdvanced] = useState(Boolean(item && !weekly));
  const [active, setActive] = useState(item?.is_active ?? true);
  const [error, setError] = useState('');

  function submit() {
    if (!advanced && !clockPattern.test(time.trim())) {
      setError('Nhập giờ theo định dạng 24 giờ HH:MM, ví dụ 07:30.');
      return;
    }
    setError('');
    onSave({ type, cron_pattern: advanced ? item.cron_pattern : weeklyCron(time.trim(), days),
      is_active: active, device_tokens: item?.device_tokens ?? [],
      active_from: item?.active_from ?? null, active_until: item?.active_until ?? null });
  }

  return (
    <View style={s.device}>
      <Text accessibilityRole="header" style={s.sectionTitle}>{item ? 'Chỉnh sửa lịch nhắc' : 'Tạo lịch nhắc'}</Text>
      <Choices label="Loại nhắc" choices={reminderTypes} selected={[type]} disabled={saving} onChange={setType} />
      {advanced ? (
        <>
          <Text style={s.muted}>Cron hiện tại: {item.cron_pattern}</Text>
          <Button kind="secondary" disabled={saving} onPress={() => setAdvanced(false)}>Đổi sang lịch theo ngày và giờ</Button>
        </>
      ) : (
        <>
          <Choices label="Ngày nhắc trong tuần" choices={weekdays} selected={days} multiple disabled={saving}
            onChange={(day) => setDays((old) => old.includes(day) ? old.filter((value) => value !== day) : [...old, day])} />
          <Text style={s.muted}>{days.length ? 'Chỉ nhắc vào các ngày đã chọn.' : 'Nhắc mỗi ngày khi chưa chọn ngày.'}</Text>
          <Field label="Giờ nhắc" value={time} maxLength={5} editable={!saving} placeholder="HH:MM"
            error={error} onChangeText={(value) => { setTime(value); setError(''); }} />
          <Text style={s.muted}>Giờ Việt Nam (UTC+7)</Text>
        </>
      )}
      <ActiveSwitch active={active} onChange={setActive} disabled={saving} />
      <View style={s.actions}>
        <Button pending={saving} onPress={submit}>{saving ? 'Đang lưu…' : 'Lưu lịch nhắc'}</Button>
        <Button kind="secondary" disabled={saving} onPress={onCancel}>Hủy</Button>
      </View>
    </View>
  );
}

export function RemindersPanel({ request, visible }) {
  const [items, setItems] = useState(null);
  const [editor, setEditor] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notice, setNotice] = useState(null);
  const running = useRef(false);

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
      setBusy(null);
    }
  }

  function load() {
    run('load', async () => setItems(await request('/reminders')));
  }

  useEffect(() => {
    if (visible) load();
  }, [visible]);

  function save(values, item) {
    return request(item ? `/reminders/${encodeURIComponent(item.id)}` : '/reminders', {
      method: item ? 'PUT' : 'POST', body: values,
    });
  }

  function updateItem(saved) {
    setItems((old) => [...(old ?? []).filter((rule) => rule.id !== saved.id), saved]
      .sort((a, b) => a.type.localeCompare(b.type) || a.id.localeCompare(b.id)));
  }

  function saveEditor(values) {
    run('save', async () => {
      updateItem(await save(values, editor.item));
      setEditor(null);
      setNotice({ kind: 'success', text: 'Đã lưu lịch nhắc.' });
    });
  }

  function toggle(item, active) {
    run(item.id, async () => updateItem(await save(rulePayload(item, { is_active: active }), item)));
  }

  function remove(id) {
    run(id, async () => {
      await request(`/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setItems((old) => old.filter((rule) => rule.id !== id));
      setDeleteId(null);
      setNotice({ kind: 'success', text: 'Đã xóa lịch nhắc.' });
    });
  }

  return (
    <>
      <Text accessibilityRole="header" style={s.title}>Lịch nhắc</Text>
      <Notice value={notice} />
      {!isWeb && <DevicePush request={request} visible={visible} />}
      {!editor && (
        <View style={s.actions}>
          <Button disabled={Boolean(busy)} onPress={() => setEditor({ item: null })}>Thêm lịch nhắc</Button>
          <Button kind="secondary" pending={busy === 'load'} disabled={Boolean(busy)} onPress={load}>Làm mới lịch nhắc</Button>
        </View>
      )}
      {editor && <ReminderEditor key={editor.item?.id ?? 'new'} item={editor.item} saving={busy === 'save'}
        onSave={saveEditor} onCancel={() => setEditor(null)} />}
      {busy === 'load' && items === null && <Loading label="Đang tải lịch nhắc…" />}
      {items?.length === 0 && !editor && <Text style={s.muted}>Bạn chưa có lịch nhắc.</Text>}
      {items?.map((item) => (
        <View style={s.device} key={item.id}>
          <View style={s.itemHeading}>
            <View style={s.deviceDetails}>
              <Text style={s.sectionTitle}>{reminderTypes[item.type] ?? item.type}</Text>
              <Text style={s.muted}>{describeSchedule(item.cron_pattern)}</Text>
              {item.active_from && <Text style={s.muted}>Từ {item.active_from}{item.active_until ? ` đến trước ${item.active_until}` : ''}</Text>}
            </View>
            <ActiveSwitch active={item.is_active} disabled={Boolean(busy) || Boolean(editor) || deleteId === item.id}
              label={`Bật lịch nhắc ${reminderTypes[item.type] ?? item.type} ${describeSchedule(item.cron_pattern)}`}
              onChange={(active) => toggle(item, active)} />
          </View>
          {deleteId === item.id ? (
            <>
              <Text style={s.muted}>Bạn muốn xóa lịch nhắc này?</Text>
              <View style={s.actions}>
                <Button kind="destructive" pending={busy === item.id} onPress={() => remove(item.id)}>Xác nhận xóa</Button>
                <Button kind="secondary" disabled={Boolean(busy)} onPress={() => setDeleteId(null)}>Hủy xóa</Button>
              </View>
            </>
          ) : (
            !editor && <View style={s.actions}>
              <Button kind="secondary" disabled={Boolean(busy)} onPress={() => { setDeleteId(null); setEditor({ item }); }}>Sửa lịch</Button>
              <Button kind="secondary" disabled={Boolean(busy)} onPress={() => setDeleteId(item.id)}>Xóa lịch</Button>
            </View>
          )}
        </View>
      ))}
      <View style={s.rule} />
      <SchedulePanel request={request} visible={visible} refreshVersion={items} />
    </>
  );
}
