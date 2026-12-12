import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Field, Loading, Notice } from './components';
import { color, styles as s } from './styles';
import { dateLabel } from './workspace-fields';

export const meals = { BREAKFAST: 'Bữa sáng', LUNCH: 'Bữa trưa', DINNER: 'Bữa tối', SNACK: 'Bữa phụ' };
export const mealLabel = (value) => meals[value] ?? value;
const decimal = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });

export function numberLabel(value) {
  return value != null && Number.isFinite(Number(value)) ? decimal.format(Number(value)) : '—';
}

export function addDays(day, amount) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

export function monday(day) {
  return addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
}

export function amount(text) {
  return /^\d+(?:[.,]\d+)?$/.test(String(text).trim()) ? Number(String(text).replace(',', '.')) : NaN;
}

export function useResource(request, path) {
  const [state, setState] = useState({ path, data: null, loading: Boolean(path), error: null });
  const revision = useRef(0);
  const reload = useCallback(async () => {
    const current = ++revision.current;
    if (!path) return;
    setState((old) => ({ path, data: old.path === path ? old.data : null, loading: true, error: null }));
    try {
      const data = await request(path);
      if (current === revision.current) setState({ path, data, loading: false, error: null });
      return data;
    } catch (error) {
      if (current === revision.current) setState((old) => ({ ...old, loading: false, error }));
    }
  }, [path, request]);
  useEffect(() => {
    void reload();
    return () => { revision.current += 1; };
  }, [reload]);
  const visible = state.path === path ? state : { data: null, error: null, loading: Boolean(path) };
  return { ...visible, reload };
}

export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  async function run(action, success) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (success) setNotice({ text: success, kind: 'success' });
    } catch (error) {
      setNotice({ text: error.message || 'Chưa thể hoàn tất thao tác.', kind: 'error' });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { busy, notice, run, setNotice };
}

export function Card({ title, children, accent }) {
  return <View style={[s.card, p.card, accent && p.highlight]}>
    {title && <Text accessibilityRole="header" style={s.sectionTitle}>{title}</Text>}
    {children}
  </View>;
}

export function Heading({ title, subtitle }) {
  return <View style={s.heading}>
    <Text accessibilityRole="header" style={s.title}>{title}</Text>
    {subtitle && <Text style={s.muted}>{subtitle}</Text>}
  </View>;
}

export function ResourceState({ resource, ignoreStatus, label = 'Đang tải…' }) {
  if (resource.loading && !resource.data) return <Loading label={label} />;
  if (!resource.error || resource.error.status === ignoreStatus) return null;
  return <View style={s.form}>
    <Notice value={{ kind: 'error', text: resource.error.message }} />
    <Button kind="secondary" onPress={resource.reload}>Tải lại</Button>
  </View>;
}

export function DateBar({ day, onChange, weekly = false }) {
  const stride = weekly ? 7 : 1;
  return <View style={p.dateBar}>
    <Button kind="secondary" label={weekly ? 'Tuần trước' : 'Ngày trước'} onPress={() => onChange(addDays(day, -stride))}>‹</Button>
    <Text style={[s.fieldLabel, p.dateLabel]}>{weekly ? dateLabel(day) + ' – ' + dateLabel(addDays(day, 6)) : dateLabel(day)}</Text>
    <Button kind="secondary" label={weekly ? 'Tuần sau' : 'Ngày sau'} onPress={() => onChange(addDays(day, stride))}>›</Button>
  </View>;
}

export function Metrics({ values }) {
  return <View style={p.metrics}>
    {values.map(([label, value]) => <View key={label} style={p.metric}>
      <Text style={p.value}>{value}</Text><Text style={s.muted}>{label}</Text>
    </View>)}
  </View>;
}

export function Row({ title, detail, onPress }) {
  const content = <View style={p.row}>
    <View style={p.rowText}>
      <Text style={s.fieldLabel}>{title}</Text>
      {detail != null && <Text style={s.muted}>{detail}</Text>}
    </View>
    {onPress && <Text style={p.rowIcon} accessibilityElementsHidden>›</Text>}
  </View>;
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{content}</Pressable> : content;
}

export function Search({ label, value, onChange }) {
  const [input, setInput] = useState(value);
  return <View style={s.form}>
    <Field label={label} value={input} onChangeText={setInput} onSubmitEditing={() => onChange(input.trim())} returnKeyType="search" maxLength={100} />
    <Button kind="secondary" onPress={() => onChange(input.trim())}>Tìm</Button>
  </View>;
}

export const productStyles = StyleSheet.create({
  card: { gap: 12, padding: 16 },
  highlight: { backgroundColor: color.accentLight, borderColor: color.accentLight },
  dateBar: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateLabel: { flex: 1, textAlign: 'center' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metric: { flexGrow: 1, flexBasis: '45%', minWidth: 104, padding: 12, borderRadius: 14, backgroundColor: color.background },
  value: { color: color.text, fontSize: 21, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', paddingVertical: 10, borderTopWidth: 1, borderColor: color.line },
  rowText: { flex: 1, gap: 4 },
  rowIcon: { color: color.accent, fontSize: 24 },
  image: { width: '100%', aspectRatio: 1.65, borderRadius: 14 },
  tabBar: { backgroundColor: color.surface, borderTopWidth: 1, borderColor: color.line, flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 5, paddingTop: 5 },
  tab: { flex: 1, maxWidth: 132, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2, minHeight: 49, borderRadius: 12 },
  tabText: { color: color.muted, fontWeight: '600', textAlign: 'center', fontSize: 12 },
  tabSelected: { backgroundColor: color.accentLight },
  tabTextSelected: { color: color.accentDark, fontWeight: '800' },
});
const p = productStyles;
