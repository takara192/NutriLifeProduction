import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Field, Loading, Notice } from './components';
import { today, dateLabel, validDate } from './workspace-fields';
import { styles as s } from './styles';

const types = { workout: 'Tập luyện', meal_log: 'Ghi bữa', meal_plan: 'Lập thực đơn' };
const addDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

export function SchedulePanel({ request, visible, refreshVersion }) {
  const [start, setStart] = useState(today);
  const [items, setItems] = useState([]);
  const [exceptions, setExceptions] = useState([]);
  const [selection, setSelection] = useState(null);
  const [newDate, setNewDate] = useState(today);
  const [newTime, setNewTime] = useState('19:00');
  const [text, setText] = useState('');
  const [transcript, setTranscript] = useState('');
  const [question, setQuestion] = useState('');
  const [proposal, setProposal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!visible || !validDate(start)) return undefined;
    let current = true;
    setBusy(true);
    const query = `from=${start}&to=${addDays(start, 6)}`;
    Promise.all([request(`/reminders/occurrences?${query}`), request(`/reminders/exceptions?${query}`)])
      .then(([occurrences, changes]) => { if (current) { setItems(occurrences); setExceptions(changes); } })
      .catch((error) => { if (current && error.status !== 401) setNotice({ kind: 'error', text: error.message }); })
      .finally(() => { if (current) setBusy(false); });
    return () => { current = false; };
  }, [visible, start, revision, refreshVersion]);

  async function run(work) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try { await work(); }
    catch (error) { if (error.status !== 401) setNotice({ kind: 'error', text: error.message }); }
    finally { setBusy(false); }
  }

  function prepare(item, action) {
    if (action === 'move' && (!validDate(newDate) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(newTime))) {
      setNotice({ kind: 'error', text: 'Nhập ngày YYYY-MM-DD và giờ HH:MM hợp lệ.' });
      return;
    }
    setProposal({ ruleId: item.rule_id, action, occurrence_date: item.date, original_time: item.time,
      new_date: action === 'move' ? newDate : null, new_time: action === 'move' ? newTime : null });
  }

  function analyze() {
    if (!text.trim()) return;
    run(async () => {
      const combined = question ? `${transcript}\nTrả lời: ${text.trim()}` : text.trim();
      if (combined.length > 500) throw new Error('Yêu cầu quá dài. Hãy rút gọn rồi thử lại.');
      const result = await request('/reminders/exceptions/ai/draft', { method: 'POST', body: { text: combined }, timeout: 135000 });
      setTranscript(combined);
      if (result.status === 'ok') { setProposal(result.proposal); setQuestion(''); setText(''); }
      else if (result.status === 'needs_clarification') { setQuestion(result.question); setText(''); }
      else setNotice({ kind: 'info', text: 'Chưa phân tích được yêu cầu. Hãy chọn một lần nhắc bên dưới để đổi thủ công.' });
    });
  }

  function confirm() {
    run(async () => {
      const { ruleId, ...body } = proposal;
      await request(ruleId ? `/reminders/${ruleId}/exceptions` : '/reminders/exceptions', { method: 'POST', body });
      setProposal(null); setSelection(null); setRevision((v) => v + 1);
      setNotice({ kind: 'success', text: 'Đã lưu thay đổi cho lần nhắc đã chọn.' });
    });
  }

  return <View style={s.form}>
    <Text accessibilityRole="header" style={s.sectionTitle}>Lịch sắp tới và thay đổi một lần</Text>
    <Notice value={notice} />
    <Text style={s.muted}>Dùng bộ xử lý tiếng Việt đã cấu hình trên máy chủ. Luôn xem lại đề xuất trước khi xác nhận.</Text>
    <Field label={question || 'Yêu cầu đổi lịch bằng tiếng Việt'} value={text} onChangeText={setText} maxLength={500} multiline
      placeholder="Dời buổi thứ Năm tuần này sang thứ Sáu lúc 19:30" editable={!busy} />
    <View style={s.actions}>
      <Button disabled={busy || !text.trim()} onPress={analyze}>{question ? 'Gửi câu trả lời' : 'Xem đề xuất'}</Button>
      {question && <Button kind="secondary" disabled={busy} onPress={() => { setQuestion(''); setTranscript(''); setText(''); }}>Đổi yêu cầu</Button>}
    </View>
    {proposal && <View style={s.device}>
      <Text style={s.fieldLabel}>{proposal.action === 'skip' ? 'Bỏ lần nhắc' : 'Dời lần nhắc'} · {dateLabel(proposal.occurrence_date)} · {proposal.original_time || 'Tất cả giờ tập'}</Text>
      {proposal.action === 'move' && <Text style={s.muted}>Sang {dateLabel(proposal.new_date)} lúc {proposal.new_time}</Text>}
      <Text style={s.muted}>Các tuần khác giữ lịch lặp đã thiết lập.</Text>
      <View style={s.actions}>
        <Button pending={busy} onPress={confirm}>Xác nhận thay đổi</Button>
        <Button kind="secondary" disabled={busy} onPress={() => setProposal(null)}>Hủy đề xuất</Button>
      </View>
    </View>}
    <Field label="Xem 7 ngày từ (YYYY-MM-DD)" value={start} onChangeText={(v) => { setStart(v); setSelection(null); }} maxLength={10} />
    {!validDate(start) && <Text style={s.fieldError}>Ngày chưa hợp lệ.</Text>}
    {busy && <Loading label="Đang xử lý lịch…" />}
    {items.length === 0 && !busy && <Text style={s.muted}>Chưa có lần nhắc trong khoảng này.</Text>}
    {items.map((item, index) => <View key={`${item.rule_id}-${item.date}-${item.time}-${index}`} style={s.device}>
      <Text style={s.fieldLabel}>{types[item.kind] || 'Lịch nhắc'} · {dateLabel(item.date)} · {item.time}{item.source === 'moved' ? ' (đã dời)' : ''}</Text>
      {item.source !== 'moved' && <Button kind="secondary" disabled={busy} onPress={() => {
        setSelection(item); setNewDate(item.date); setNewTime(item.time); setProposal(null);
      }}>Đổi lần nhắc này</Button>}
    </View>)}
    {selection && <View style={s.device}>
      <Text style={s.fieldLabel}>Thay đổi {dateLabel(selection.date)} lúc {selection.time}</Text>
      <Field label="Ngày mới" value={newDate} onChangeText={setNewDate} placeholder="YYYY-MM-DD" maxLength={10} />
      <Field label="Giờ mới (UTC+7)" value={newTime} onChangeText={setNewTime} maxLength={5} />
      <View style={s.actions}>
        <Button disabled={busy} onPress={() => prepare(selection, 'move')}>Xem trước lịch dời</Button>
        <Button kind="secondary" disabled={busy} onPress={() => prepare(selection, 'skip')}>Bỏ lần nhắc</Button>
        <Button kind="secondary" disabled={busy} onPress={() => setSelection(null)}>Đóng</Button>
      </View>
    </View>}
    {exceptions.map((item) => <View key={item.id} style={s.device}>
      <Text style={s.muted}>{dateLabel(item.occurrence_date)} · {item.original_time || 'Cả ngày'} · {item.action === 'skip' ? 'Đã bỏ' : `Dời sang ${dateLabel(item.new_date)} ${item.new_time}`}</Text>
      <Button kind="secondary" disabled={busy} onPress={() => run(async () => {
        await request(`/reminders/exceptions/${item.id}`, { method: 'DELETE' });
        setRevision((v) => v + 1);
      })}>Khôi phục lịch gốc</Button>
    </View>)}
  </View>;
}
