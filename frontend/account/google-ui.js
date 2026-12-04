import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import { authRequest, isWeb } from './api';
import { Notice } from './components';
import { styles as s } from './styles';

export function GoogleButton({ onPress, disabled, pending, link = false }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled: disabled || pending, busy: !!pending }}
    disabled={disabled || pending} onPress={onPress} style={({ pressed }) => ({
      backgroundColor: '#ffffff', borderWidth: 1, borderColor: '#747775', borderRadius: 4,
      paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', alignItems: 'center',
      opacity: disabled || pending || pressed ? 0.55 : 1, flexDirection: 'row', gap: 10,
    })}>
    {pending ? <ActivityIndicator color="#1f1f1f" /> : <Image source={require('./assets/google-g.png')}
      style={{ width: 18, height: 18 }} accessible={false} />}
    <Text style={{ color: '#1f1f1f', fontSize: 14, fontWeight: '500' }}>{link ? 'Liên kết tài khoản Google' : 'Tiếp tục với Google'}</Text>
  </Pressable>;
}

export function GoogleSecurity({ token, enabled, busy, onLink, onExpired }) {
  const [identity, setIdentity] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    authRequest('/google/status', { token }).then((data) => { if (active) setIdentity(data); })
      .catch((failure) => {
        if (!active) return;
        if (failure.status === 401) onExpired();
        else setError(failure.message);
      });
    return () => { active = false; };
  }, [token]);
  return <View style={s.device}>
    <Text style={s.sectionTitle}>Tài khoản Google</Text>
    <Notice value={error && { kind: 'error', text: error }} />
    {identity?.linked ? <Text style={s.muted}>Đã liên kết: {identity.email}</Text> : <>
      <Text style={s.muted}>{identity ? 'Chưa liên kết Google.' : 'Đang kiểm tra liên kết…'}</Text>
      {isWeb ? <GoogleButton link disabled={!enabled || !identity || !!busy} pending={busy === 'google'} onPress={onLink} /> :
        <Text style={s.muted}>Đăng nhập NutriMate trên web và mở Bảo mật để liên kết Google cùng email.</Text>}
    </>}
  </View>;
}
