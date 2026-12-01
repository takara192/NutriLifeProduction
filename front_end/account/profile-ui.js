import React, { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Button, Field, Notice } from './components';
import { styles as s } from './styles';
import { dateLabel, today, validDate } from './workspace-fields';

const activity = {
  sedentary: 'Ít vận động', light: 'Nhẹ', moderate: 'Vừa', high: 'Cao', very_high: 'Rất cao',
};

export function Choices({ label, choices, selected, onChange, multiple = false, disabled }) {
  return (
    <View style={s.field} accessibilityLabel={label}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={s.actions}>
        {Object.entries(choices).map(([value, title]) => {
          const checked = selected.includes(value);
          return (
            <Pressable key={value} accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked, disabled }} disabled={disabled} onPress={() => onChange(value)}
              style={[s.choice, checked && s.choiceSelected, disabled && s.disabled]}>
              <Text style={[s.choiceText, checked && s.choiceTextSelected]}>{title}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function formValues(profile) {
  return {
    name: profile.name ?? '', birth_date: profile.birth_date ?? '',
    height_cm: String(profile.height_cm ?? ''), weight_kg: String(profile.weight_kg ?? ''),
    activity_level: profile.activity_level ?? '',
    dietary_preferences: profile.dietary_preferences.join('\n'), allergies: profile.allergies.join('\n'),
  };
}

export function ProfileEditor({ profile, initialSetup, onSave, onCancel }) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState(() => formValues(profile));
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const basic = !initialSetup || step === 1;
  const food = !initialSetup || step === 2;

  function change(key, value) {
    setForm((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: null }));
  }

  function field(key) {
    return { value: form[key], onChangeText: (value) => change(key, value), error: errors[key], editable: !saving };
  }

  async function submit() {
    if (saving) return;
    const name = form.name.trim() || null;
    const birthDate = form.birth_date.trim() || null;
    const number = (key) => form[key].trim() ? Number(form[key].replace(',', '.')) : null;
    const height = number('height_cm');
    const weight = number('weight_kg');
    const entries = (key) => form[key].split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    const preferences = entries('dietary_preferences');
    const allergies = entries('allergies');
    const nextErrors = {};
    if (name === null && initialSetup) nextErrors.name = 'Nhập tên để tiếp tục.';
    if (birthDate && (!validDate(birthDate) || birthDate < '1900-01-01' || birthDate > today())) {
      nextErrors.birth_date = 'Nhập ngày sinh hợp lệ từ năm 1900 đến hôm nay (YYYY-MM-DD).';
    }
    if (height !== null && !(height > 0 && height <= 300)) nextErrors.height_cm = 'Nhập chiều cao từ trên 0 đến 300 cm.';
    if (weight !== null && !(weight > 0 && weight <= 700)) nextErrors.weight_kg = 'Nhập cân nặng từ trên 0 đến 700 kg.';
    if (preferences.length > 50 || preferences.some((item) => [...item].length > 100)) {
      nextErrors.dietary_preferences = 'Tối đa 50 mục, mỗi mục tối đa 100 ký tự.';
    }
    if (allergies.length > 50 || allergies.some((item) => [...item].length > 100)) {
      nextErrors.allergies = 'Tối đa 50 mục, mỗi mục tối đa 100 ký tự.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    if (initialSetup && step === 1) {
      setStep(2);
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await onSave({ name, birth_date: birthDate, height_cm: height, weight_kg: weight,
        activity_level: form.activity_level || null, dietary_preferences: preferences, allergies });
    } catch (failure) {
      if (failure.status !== 401) setError(failure.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {initialSetup && <Text style={s.stepText}>Bước {step} / 3</Text>}
      <Text accessibilityRole="header" style={s.title}>
        {initialSetup ? (basic ? 'Thông tin cơ bản' : 'Vận động và ăn uống') : 'Chỉnh sửa hồ sơ'}
      </Text>
      <Notice value={error && { kind: 'error', text: error }} />
      {basic && (
        <View style={s.form}>
          <Field label="Tên của bạn" {...field('name')} maxLength={100} autoComplete="name" />
          <Field label="Ngày sinh" {...field('birth_date')} placeholder="YYYY-MM-DD" maxLength={10} />
          <View style={s.formColumns}>
            <View style={s.formColumn}><Field label="Chiều cao (cm)" {...field('height_cm')} keyboardType="decimal-pad" /></View>
            <View style={s.formColumn}><Field label="Cân nặng (kg)" {...field('weight_kg')} keyboardType="decimal-pad" /></View>
          </View>
        </View>
      )}
      {food && (
        <View style={s.form}>
          <Choices label="Mức vận động" choices={{ '': 'Chưa chọn', ...activity }}
            selected={[form.activity_level]} onChange={(value) => change('activity_level', value)} disabled={saving} />
          <Field label="Sở thích ăn uống" {...field('dietary_preferences')} multiline placeholder="Mỗi sở thích một dòng" />
          <Field label="Dị ứng" {...field('allergies')} multiline placeholder="Mỗi dị ứng một dòng" />
        </View>
      )}
      <View style={s.actions}>
        <Button onPress={submit} pending={saving}>
          {saving ? 'Đang lưu…' : initialSetup && basic ? 'Tiếp tục' : 'Lưu hồ sơ'}
        </Button>
        {initialSetup ? (step > 1 && <Button kind="secondary" disabled={saving} onPress={() => setStep(1)}>Quay lại</Button>) :
          <Button kind="secondary" disabled={saving} onPress={onCancel}>Hủy</Button>}
      </View>
    </>
  );
}

export function ProfileSummary({ profile, onEdit, onGoals }) {
  const details = [
    ['Ngày sinh', profile.birth_date && dateLabel(profile.birth_date)],
    ['Chiều cao', profile.height_cm && `${profile.height_cm} cm`],
    ['Cân nặng', profile.weight_kg && `${profile.weight_kg} kg`],
    ['Mức vận động', activity[profile.activity_level]],
    ['Sở thích ăn uống', profile.dietary_preferences.join(', ')],
    ['Dị ứng', profile.allergies.join(', ')],
  ];
  return (
    <>
      <View style={s.heading}>
        <Text accessibilityRole="header" style={s.title}>Hồ sơ của tôi</Text>
        {profile.name && <Text style={s.sectionTitle}>{profile.name}</Text>}
      </View>
      <View style={s.detailGrid}>
        {details.map(([label, value]) => (
          <View key={label} style={s.detailCell}>
            <Text style={s.fieldLabel}>{label}</Text>
            <Text style={s.muted}>{value || 'Chưa cập nhật'}</Text>
          </View>
        ))}
      </View>
      <View style={s.actions}>
        <Button onPress={onEdit}>Chỉnh sửa hồ sơ</Button>
        <Button kind="secondary" onPress={onGoals}>Mục tiêu của tôi</Button>
      </View>
    </>
  );
}
