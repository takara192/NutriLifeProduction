import React, { useId, useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';
import { color, styles as s } from './styles';

export function Button({ children, onPress, kind = 'primary', disabled = false, pending = false, label }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || pending, busy: pending }}
      disabled={disabled || pending} onPress={onPress}
      style={({ pressed }) => [
        s.button, s[kind], pressed && kind === 'primary' && s.primaryPressed,
        (disabled || pending || (pressed && kind !== 'primary')) && s.disabled,
      ]}>
      {pending && <ActivityIndicator color={kind === 'primary' ? color.surface : color.accentDark} />}
      <Text style={[s.buttonText, kind !== 'primary' && s[kind + 'Text']]}>{children}</Text>
    </Pressable>
  );
}

export function LinkButton({ children, onPress, disabled, style }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: Boolean(disabled) }}
      onPress={onPress} disabled={disabled} style={[s.link, style, disabled && s.disabled]}>
      <Text style={s.linkText}>{children}</Text>
    </Pressable>
  );
}

export function Field({ label, error, password = false, ...input }) {
  const [show, setShow] = useState(false);
  const [focused, setFocused] = useState(false);
  const labelId = useId();
  return (
    <View style={s.field}>
      <Text nativeID={labelId} style={s.fieldLabel}>{label}</Text>
      <View style={[s.inputFrame, focused && s.inputFocus, error && s.inputError]}>
        <TextInput accessibilityLabel={label} accessibilityLabelledBy={labelId} autoCorrect={false}
          placeholderTextColor={color.muted} secureTextEntry={password && !show}
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          style={[s.input, input.multiline && s.multiline]} {...input} />
        {password && (
          <LinkButton onPress={() => setShow(!show)} style={{ paddingHorizontal: 13 }}>
            {show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
          </LinkButton>
        )}
      </View>
      {error && <Text style={s.fieldError} accessibilityLiveRegion="polite">{error}</Text>}
    </View>
  );
}

export function Notice({ value }) {
  if (!value) return null;
  const error = value.kind === 'error';
  const success = value.kind === 'success';
  return (
    <View accessibilityRole={error ? 'alert' : undefined} accessibilityLiveRegion="polite"
      style={[s.notice, error && s.noticeError, success && s.noticeSuccess]}>
      <Text style={[s.noticeText, error && s.errorText, success && s.successText]}>{value.text}</Text>
    </View>
  );
}

export function Brand() {
  return (
    <View style={s.brand}>
      <View style={s.brandMark} accessible={false} aria-hidden={true}>
        <Text style={s.brandGlyph}>N</Text>
      </View>
      <Text style={s.brandText}>NutriMate</Text>
    </View>
  );
}

const dateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });

function formatTime(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? dateTime.format(time) : 'Chưa có dữ liệu';
}

export function DeviceCard({ item, confirming, busy, revoking, onAsk, onCancel, onRevoke }) {
  const phone = /android|iphone|ipad|mobile|điện thoại/i.test(item.device);
  return (
    <View style={s.device}>
      <View style={s.deviceRow}>
        <View style={s.deviceIcon} accessible={false} aria-hidden={true}>
          <View style={phone ? s.iconPhone : s.iconScreen} />
          {!phone && <View style={s.iconBase} />}
        </View>
        <View style={s.deviceDetails}>
          <View style={[s.inline, { justifyContent: 'flex-start' }]}>
            <Text style={s.deviceName}>{item.device || 'Thiết bị'}</Text>
            {item.current && <Text style={s.badge}>Phiên hiện tại</Text>}
          </View>
          <Text style={s.deviceTime}>Hoạt động gần nhất · {formatTime(item.last_seen)}</Text>
          <Text style={s.deviceTime}>Đăng nhập · {formatTime(item.created)}</Text>
        </View>
      </View>
      {confirming ? (
        <>
          <Text style={s.muted}>
            {item.current ? 'Bạn sẽ được đưa về màn hình đăng nhập.' : 'Thiết bị này sẽ cần đăng nhập lại.'}
          </Text>
          <View style={s.actions}>
            <Button kind="destructive" pending={revoking} disabled={busy} onPress={onRevoke}>Xác nhận thu hồi</Button>
            <Button kind="secondary" disabled={busy} onPress={onCancel}>Hủy</Button>
          </View>
        </>
      ) : (
        <View style={s.alignEnd}>
          <Button kind="secondary" label={`Thu hồi ${item.device}`} disabled={busy} onPress={onAsk}>Thu hồi</Button>
        </View>
      )}
    </View>
  );
}

export function Loading({ label }) {
  return (
    <View style={s.inline} accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <ActivityIndicator color={color.accent} />
      <Text style={s.muted}>{label}</Text>
    </View>
  );
}
