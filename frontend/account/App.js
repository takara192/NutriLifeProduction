import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StatusBar,
  Text, View, useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiRequest, authRequest, isWeb, readSession, removeToken, saveSession } from './api';
import { Brand, Button, DeviceCard, Field, LinkButton, Loading, Notice } from './components';
import { notificationFromUrl, notificationId } from './notification-links';
import { googleError } from './google-links';
import { signInGoogle } from './google-login';
import { GoogleButton, GoogleSecurity } from './google-ui';
import { observePush } from './push';
import { styles as s } from './styles';
import Workspace from './Workspace';
import { HealthProfile } from './health-profile';
import { NutritionPanel } from './product-nutrition';
import { ProgressPanel, TodayPanel } from './product-overview';
import { PlanningPanel } from './product-planning';
import { parseStravaCallback } from './strava-links';
import { WorkoutPanel } from './product-workout';
import { productStyles as p } from './product-ui';

const tabs = {
  today: 'Hôm nay', nutrition: 'Dinh dưỡng', planning: 'Kế hoạch', workout: 'Vận động', progress: 'Tiến độ',
};

const emptyForm = { email: '', password: '', new_password: '', confirmation: '', token: '', challenge_id: '' };
const copy = {
  login: { title: 'Đăng nhập', action: 'Đăng nhập', loading: 'Đang đăng nhập…' },
  register: { title: 'Tạo tài khoản', action: 'Đăng ký', loading: 'Đang tạo tài khoản…' },
  verify: { title: 'Xác thực Gmail', description: 'Nhập mã 6 chữ số từ Gmail, có hiệu lực 10 phút.', action: 'Xác thực Gmail', loading: 'Đang xác thực…' },
  forgot: { title: 'Quên mật khẩu', description: 'Nhập email để nhận hướng dẫn đặt lại mật khẩu.', action: 'Gửi hướng dẫn', loading: 'Đang gửi yêu cầu…' },
  reset: { title: 'Đặt lại mật khẩu', description: 'Nhập mã từ email và chọn mật khẩu mới.', action: 'Lưu mật khẩu mới', loading: 'Đang lưu mật khẩu…' },
};

const expired = { kind: 'info', text: 'Phiên đã hết hạn hoặc bị thu hồi. Vui lòng đăng nhập lại.' };

function deviceName() {
  if (!isWeb) return Platform.OS === 'ios' ? 'iPhone / iPad' : 'Android';
  const agent = globalThis.navigator?.userAgent ?? '';
  const match = ['Edg', 'Firefox', 'Chrome', 'Safari'].find((name) => agent.includes(`${name}/`));
  return match ? `Web · ${match === 'Edg' ? 'Edge' : match}` : 'Trình duyệt Web';
}

function tokenFromLink(url) {
  try {
    if (!url) return '';
    const query = url.split('?')[1]?.split('#')[0] ?? '';
    const match = query.match(/(?:^|&)reset=([^&]+)/);
    const token = match ? decodeURIComponent(match[1]) : '';
    return token && /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : '';
  } catch {
    return '';
  }
}

function checkForm(screen, form) {
  const errors = {};
  if (screen !== 'reset' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) {
    errors.email = 'Nhập địa chỉ email hợp lệ.';
  }
  if (screen === 'login' && !form.password) errors.password = 'Nhập mật khẩu.';
  if (screen === 'register' && !form.email.trim().toLowerCase().endsWith('@gmail.com')) errors.email = 'Chỉ đăng ký bằng @gmail.com.';
  if (screen === 'verify' && !/^\d{6}$/.test(form.token.trim())) errors.token = 'Nhập mã xác thực gồm 6 chữ số.';
  if (screen === 'register' && form.password.length < 10) errors.password = 'Dùng ít nhất 10 ký tự.';
  if (screen === 'reset') {
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(form.token.trim())) errors.token = 'Nhập mã đặt lại từ email.';
    if (form.new_password.length < 10) errors.new_password = 'Dùng ít nhất 10 ký tự.';
    if (form.confirmation !== form.new_password) errors.confirmation = 'Hai mật khẩu phải giống nhau.';
  }
  return errors;
}

export default function App() {
  const { width } = useWindowDimensions();
  const [screen, setScreen] = useState('starting');
  const [tab, setTab] = useState('today');
  const [diaryDay, setDiaryDay] = useState(null);
  const [stravaStatus, setStravaStatus] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [fields, setFields] = useState({});
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');
  const [devices, setDevices] = useState(null);
  const [confirmId, setConfirmId] = useState(null);
  const [notificationTarget, setNotificationTarget] = useState(null);
  const [notificationVersion, setNotificationVersion] = useState(0);
  const [googleConfig, setGoogleConfig] = useState(null);
  const token = useRef(null);
  const accountId = useRef(null);
  const running = useRef(false);
  const checking = useRef(false);
  const revision = useRef(0);
  const pendingReset = useRef('');

  function show(next, values = {}, message = null) {
    revision.current += 1;
    setScreen(next);
    setForm({ ...emptyForm, ...values });
    setFields({});
    setNotice(message);
    setConfirmId(null);
  }

  function openReset(resetToken) {
    if (running.current) {
      pendingReset.current = resetToken;
      return;
    }
    show('reset', { token: resetToken });
  }

  function openNotification(id) {
    setNotificationTarget({ id });
    setTab('account');
    setScreen((previous) => previous === 'security' ? 'workspace' : previous);
  }

  async function forgetSession(message) {
    token.current = null;
    accountId.current = null;
    setDevices(null);
    setTab('today');
    setDiaryDay(null);
    setStravaStatus(null);
    show('login', {}, message);
    await removeToken().catch(() => {});
  }

  const productRequest = useCallback(async (path, options) => {
    const currentToken = token.current;
    try {
      return await apiRequest(path, { ...options, token: currentToken });
    } catch (error) {
      if (error.status === 401 && token.current === currentToken) await forgetSession(expired);
      throw error;
    }
  }, []);

  function handleStrava(url) {
    const result = parseStravaCallback(url);
    if (!result) return;
    setStravaStatus(result);
    setTab('workout');
    setScreen((previous) => previous === 'security' ? 'workspace' : previous);
  }

  function showError(error) {
    setFields(Object.fromEntries((error.fields ?? []).map((item) => [item.field, 'Kiểm tra lại giá trị này.'])));
    setNotice({ kind: 'error', text: error.status === undefined ? 'Không thể hoàn tất thao tác. Vui lòng thử lại.' : error.message });
  }

  async function run(action, task, { protectedRequest = false, onError } = {}) {
    if (running.current) return;
    running.current = true;
    revision.current += 1;
    setBusy(action);
    setNotice(null);
    try {
      await task();
    } catch (error) {
      if (protectedRequest && error.status === 401) await forgetSession(expired);
      else if (onError) onError(error);
      else showError(error);
    } finally {
      running.current = false;
      setBusy('');
      if (pendingReset.current) {
        const resetToken = pendingReset.current;
        pendingReset.current = '';
        openReset(resetToken);
      }
    }
  }

  function bootstrap() {
    return run('boot', async () => {
      setScreen('starting');
      const stored = await readSession();
      token.current = stored.token ?? null;
      accountId.current = stored.accountId ?? null;
      if (!isWeb && !token.current) {
        show('login');
        return;
      }
      try {
        setDevices(await authRequest('/sessions', { token: token.current }));
        if (!isWeb && !accountId.current) {
          const user = await authRequest('/me', { token: token.current });
          accountId.current = user.id;
          await saveSession(token.current, user.id).catch(() => {});
        }
        show('workspace');
      } catch (error) {
        if (error.status === 0 && !isWeb && token.current) {
          show('workspace', {}, { kind: 'info', text: 'Đang ngoại tuyến. Bạn có thể mở buổi đã chuẩn bị trong Vận động.' });
          return;
        }
        if (error.status !== 401) throw error;
        await forgetSession(token.current ? expired : null);
      }
    }, { onError: (error) => { setScreen('startupError'); showError(error); } });
  }

  useEffect(() => {
    let active = true;
    authRequest('/google/config').then((config) => { if (active) setGoogleConfig(config); }).catch(() => {});
    if (isWeb) document.documentElement.lang = 'vi';
    const initial = isWeb ? Promise.resolve(window.location.href) : Linking.getInitialURL();
    initial.catch(() => null).then((url) => {
      if (!active) return;
      handleStrava(url);
      let id = notificationFromUrl(url);
      if (isWeb && !id) {
        try { id = notificationId(sessionStorage.getItem('nutrimate.pending_notification')); } catch {}
      }
      if (id) openNotification(id);
      if (isWeb && url) {
        const parsed = new URL(url);
        const error = parsed.searchParams.get('google_error');
        const success = parsed.searchParams.get('google');
        const linking = parsed.searchParams.get('google_intent') === 'link';
        if (error || success) {
          parsed.searchParams.delete('google_error'); parsed.searchParams.delete('google');
          parsed.searchParams.delete('google_intent');
          window.history.replaceState(window.history.state, '', parsed.pathname + parsed.search + parsed.hash);
          if (error) {
            const message = { kind: 'error', text: googleError(error) };
            if (linking) bootstrap().then(() => setNotice(message));
            else show('login', {}, message);
            return;
          }
        }
      }
      const resetToken = tokenFromLink(url);
      if (!resetToken) {
        bootstrap();
        return;
      }
      if (isWeb) {
        const clean = new URL(url);
        clean.searchParams.delete('reset');
        window.history.replaceState(window.history.state, '', clean.pathname + clean.search + clean.hash);
      }
      openReset(resetToken);
    });
    const handleLink = (url) => {
      handleStrava(url);
      const resetToken = tokenFromLink(url);
      if (resetToken) {
        openReset(resetToken);
        return;
      }
      const id = notificationFromUrl(url);
      if (id) openNotification(id);
    };
    const onPopState = () => handleLink(window.location.href);
    if (isWeb) window.addEventListener('popstate', onPopState);
    const subscription = isWeb ? null : Linking.addEventListener('url', ({ url }) => handleLink(url));
    const stopPush = observePush(openNotification, () => setNotificationVersion((value) => value + 1));
    return () => {
      active = false;
      subscription?.remove();
      if (isWeb) window.removeEventListener('popstate', onPopState);
      stopPush();
    };
  }, []);

  function refresh() {
    return run('refresh', async () => {
      setDevices(await authRequest('/sessions', { token: token.current }));
    }, { protectedRequest: true });
  }

  useEffect(() => {
    if (screen !== 'security' && screen !== 'workspace') return undefined;
    let active = true;
    const check = async () => {
      const foreground = isWeb ? document.visibilityState !== 'hidden' : AppState.currentState === 'active';
      if (!foreground || checking.current || running.current) return;
      checking.current = true;
      const startedAt = revision.current;
      try {
        const sessions = await authRequest('/sessions', { token: token.current });
        if (active && revision.current === startedAt) setDevices(sessions);
      } catch (error) {
        if (error.status === 401 && active && revision.current === startedAt) {
          await forgetSession(expired);
        }
      } finally {
        checking.current = false;
      }
    };
    const timer = setInterval(check, 60000);
    const subscription = isWeb ? null : AppState.addEventListener('change', check);
    if (isWeb) document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      clearInterval(timer);
      subscription?.remove();
      if (isWeb) document.removeEventListener('visibilitychange', check);
    };
  }, [screen]);

  function setField(name, value) {
    setForm((previous) => ({ ...previous, [name]: value }));
    setFields((previous) => ({ ...previous, [name]: undefined }));
  }

  async function acceptLogin(result) {
    if (!isWeb) {
      token.current = result.token;
      accountId.current = result.id;
      try { await saveSession(result.token, result.id); }
      catch { setNotice({ kind: 'info', text: 'Không thể lưu phiên trên thiết bị. Phiên sẽ dùng được cho đến khi đóng ứng dụng.' }); }
    }
    setDevices(null); setForm(emptyForm);
    try { setDevices(await authRequest('/sessions', { token: token.current })); }
    catch (error) {
      if (error.status === 401) { await forgetSession(expired); return; }
      setScreen('workspace'); throw error;
    }
    setScreen('workspace');
  }

  function googleLogin(link = false) {
    run('google', async () => {
      if (isWeb && notificationTarget?.id) {
        try { sessionStorage.setItem('nutrimate.pending_notification', notificationTarget.id); } catch {}
      }
      const result = await signInGoogle({ device: deviceName(), link });
      if (result?.redirected) return;
      if (!result) { setNotice({ kind: 'info', text: 'Bạn đã hủy đăng nhập Google.' }); return; }
      await acceptLogin(result);
    });
  }

  function submit() {
    if (running.current) return;
    const errors = checkForm(screen, form);
    setFields(errors);
    if (Object.keys(errors).length) {
      setNotice(null);
      return;
    }
    const email = form.email.trim();
    const credentials = { email, password: form.password, client: isWeb ? 'web' : 'mobile', device: deviceName() };

    run('submit', async () => {
      if (screen === 'register') {
        const result = await authRequest('/register', { method: 'POST', body: credentials });
        show('verify', { email, challenge_id: result.challenge_id }, { kind: 'success', text: result.message });
      } else if (screen === 'verify') {
        await authRequest('/email/verify', { method: 'POST', body: { email, challenge_id: form.challenge_id, code: form.token.trim() } });
        show('login', { email }, { kind: 'success', text: 'Gmail đã xác thực. Bạn có thể đăng nhập.' });
      } else if (screen === 'login') {
        const result = await authRequest('/login', { method: 'POST', body: credentials });
        await acceptLogin(result);
      } else if (screen === 'forgot') {
        const result = await authRequest('/password/reset/request', { method: 'POST', body: { email } });
        show('forgot', { email }, { kind: 'success', text: result.message });
      } else {
        await authRequest('/password/reset/confirm', {
          method: 'POST', body: { token: form.token.trim(), new_password: form.new_password },
        });
        await forgetSession({ kind: 'success', text: 'Đã đặt lại mật khẩu. Đăng nhập bằng mật khẩu mới.' });
      }
    });
  }

  function changePassword() {
    const errors = {};
    if (!form.password) errors.password = 'Nhập mật khẩu hiện tại.';
    if (form.new_password.length < 10) errors.new_password = 'Dùng ít nhất 10 ký tự.';
    if (form.new_password === form.password) errors.new_password = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
    if (form.confirmation !== form.new_password) errors.confirmation = 'Hai mật khẩu phải giống nhau.';
    setFields(errors);
    if (Object.keys(errors).length) return;
    run('changePassword', async () => {
      await authRequest('/password/change', { method: 'POST', token: token.current,
        body: { current_password: form.password, new_password: form.new_password } });
      setForm(emptyForm);
      setNotice({ kind: 'success', text: 'Đã đổi mật khẩu và thu hồi các phiên khác.' });
      setDevices(await authRequest('/sessions', { token: token.current }));
    }, { protectedRequest: true });
  }

  function revoke(item) {
    run(item.id, async () => {
      await authRequest(`/sessions/${encodeURIComponent(item.id)}`, { method: 'DELETE', token: token.current });
      if (item.current) {
        await forgetSession({ kind: 'success', text: 'Đã thu hồi phiên hiện tại.' });
        return;
      }
      setDevices((items) => items.filter((device) => device.id !== item.id));
      setConfirmId(null);
      setNotice({ kind: 'success', text: 'Đã thu hồi phiên trên thiết bị.' });
    }, { protectedRequest: true });
  }

  function logout() {
    run('logout', async () => {
      try {
        await authRequest('/logout', { method: 'POST', token: token.current });
      } catch (error) {
        if (error.status !== 401) throw error;
      }
      setNotificationTarget(null);
      if (isWeb) { try { sessionStorage.removeItem('nutrimate.pending_notification'); } catch {} }
      await forgetSession({ kind: 'success', text: 'Đã đăng xuất.' });
    });
  }

  const security = screen === 'security';
  const workspace = screen === 'workspace';
  const signedIn = security || workspace;
  const content = copy[screen];
  const heading = security ? 'Bảo mật tài khoản' : (content?.title ?? 'NutriMate');
  const description = security ? 'Xem các thiết bị đang đăng nhập và thu hồi phiên khi cần.' : content?.description;
  const input = (name) => ({ value: form[name], error: fields[name], onChangeText: (value) => setField(name, value), editable: !busy });
  const newPassword = screen !== 'login';
  function openDiary(day) {
    setDiaryDay(day);
    setTab('nutrition');
  }

  return (
    <SafeAreaView style={s.app}>
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView style={s.app} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={[s.scroll, !signedIn && s.centered]} keyboardShouldPersistTaps="handled">
          <View style={[s.shell, signedIn && s.wide]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <Brand />
              {signedIn && <View style={s.actions}>
                {!security && <Button kind="secondary" onPress={() => setTab('account')}>Tài khoản</Button>}
                <Button kind="secondary" onPress={logout} pending={busy === 'logout'} disabled={!!busy}>
                  {busy === 'logout' ? 'Đang đăng xuất…' : 'Đăng xuất'}
                </Button>
              </View>}
            </View>
            {signedIn && tab === 'account' && <Workspace token={token.current} hidden={security} spacious={width >= 550}
              notificationTarget={notificationTarget} notificationVersion={notificationVersion}
              onOpenReminder={(kind) => {
                if (kind === 'meal_log') openDiary(null);
                else setTab(kind === 'workout' ? 'workout' : 'planning');
              }}
              onTargetHandled={(target) => {
                setNotificationTarget((current) => current === target ? null : current);
                if (isWeb) { try { sessionStorage.removeItem('nutrimate.pending_notification'); } catch {} }
              }}
              onExpired={() => forgetSession(expired)} onSecurity={() => show('security')} />}
            {workspace && tab === 'account' && <HealthProfile request={productRequest} />}
            {workspace && tab === 'today' && <TodayPanel request={productRequest} open={setTab} />}
            {workspace && tab === 'nutrition' && <NutritionPanel key={diaryDay ?? 'today'} request={productRequest} initialDay={diaryDay} />}
            {workspace && tab === 'planning' && <PlanningPanel request={productRequest} openDiary={openDiary} />}
            {workspace && tab === 'workout' && <WorkoutPanel request={productRequest} token={token.current}
              accountId={accountId.current} stravaStatus={stravaStatus}
              onStravaHandled={() => setStravaStatus(null)} />}
            {workspace && tab === 'progress' && <ProgressPanel request={productRequest} />}
            {workspace && <Notice value={notice} />}
            {!workspace && <View style={[s.card, width >= 550 && s.spacious]}>
              {screen === 'starting' ? <Loading label="Đang kiểm tra phiên…" /> : (
                <>
                  <View style={s.heading}>
                    <Text accessibilityRole="header" style={s.title}>{heading}</Text>
                    {description && <Text style={s.muted}>{description}</Text>}
                  </View>
                  <Notice value={notice} />
                  {screen === 'startupError' && <Button onPress={bootstrap}>Thử lại</Button>}
                  {security && (
                    <>
                      <GoogleSecurity token={token.current} enabled={googleConfig?.enabled} busy={busy}
                        onLink={() => googleLogin(true)} onExpired={() => forgetSession(expired)} />
                      <View style={s.actions}>
                        <Button kind="secondary" disabled={Boolean(busy)} onPress={() => show('workspace')}>
                          Hồ sơ và mục tiêu
                        </Button>
                        <Button kind="secondary" onPress={() => refresh()} pending={busy === 'refresh'} disabled={Boolean(busy) && busy !== 'refresh'}>
                          {busy === 'refresh' ? 'Đang tải…' : 'Làm mới danh sách'}
                        </Button>
                      </View>
                      {devices === null && busy && <Loading label="Đang tải thiết bị…" />}
                      {devices?.length === 0 && <Text style={s.muted}>Chưa có phiên đang hoạt động.</Text>}
                      <View style={s.deviceList}>
                        {devices?.map((item) => (
                          <DeviceCard key={item.id} item={item} confirming={confirmId === item.id}
                            busy={Boolean(busy)} revoking={busy === item.id}
                            onAsk={() => setConfirmId(item.id)} onCancel={() => setConfirmId(null)}
                            onRevoke={() => revoke(item)} />
                        ))}
                      </View>
                      <View style={s.form}>
                        <Text style={s.sectionTitle}>Đổi mật khẩu</Text>
                        <Field label="Mật khẩu hiện tại" {...input('password')} password maxLength={128} autoComplete="current-password" />
                        <Field label="Mật khẩu mới" {...input('new_password')} password maxLength={128} autoComplete="new-password" />
                        <Field label="Nhập lại mật khẩu mới" {...input('confirmation')} password maxLength={128} />
                        <Button pending={busy === 'changePassword'} disabled={Boolean(busy)} onPress={changePassword}>Đổi mật khẩu</Button>
                      </View>
                    </>
                  )}
                  {content && (
                    <>
                      {(screen === 'login' || screen === 'register') && <View style={s.form}>
                        <GoogleButton onPress={() => googleLogin()} disabled={!googleConfig?.enabled || !!busy}
                          pending={busy === 'google'} />
                        {googleConfig && !googleConfig.enabled && <Text style={s.muted}>Đăng nhập Google chưa khả dụng.</Text>}
                        <View style={s.rule} />
                      </View>}
                      <View style={s.form}>
                        {screen !== 'reset' && (
                          <Field label="Email" {...input('email')} placeholder="ten@gmail.com" editable={screen !== 'verify'}
                            autoCapitalize="none" autoComplete="email" keyboardType="email-address" maxLength={254}
                            returnKeyType={screen === 'forgot' ? 'go' : 'next'}
                            onSubmitEditing={screen === 'forgot' ? submit : undefined} />
                        )}
                        {screen === 'verify' && <Field label="Mã xác thực Gmail" {...input('token')} keyboardType="number-pad" autoComplete="one-time-code" maxLength={6} onSubmitEditing={submit} />}
                        {screen === 'reset' && (
                          <Field label="Mã đặt lại" {...input('token')} autoCapitalize="none" autoComplete="off" maxLength={128} />
                        )}
                        {screen !== 'forgot' && screen !== 'verify' && (
                          <Field key={screen} label={screen === 'reset' ? 'Mật khẩu mới' : 'Mật khẩu'}
                            {...input(screen === 'reset' ? 'new_password' : 'password')} password maxLength={128}
                            autoComplete={newPassword ? 'new-password' : 'current-password'}
                            autoCapitalize="none" returnKeyType={screen === 'reset' ? 'next' : 'go'}
                            onSubmitEditing={screen === 'reset' ? undefined : submit}
                            placeholder={newPassword ? 'Ít nhất 10 ký tự' : 'Nhập mật khẩu'} />
                        )}
                        {screen === 'reset' && (
                          <Field label="Nhập lại mật khẩu mới" {...input('confirmation')} password maxLength={128}
                            autoComplete="new-password" autoCapitalize="none" returnKeyType="go" onSubmitEditing={submit} />
                        )}
                        {screen === 'register' && <Text style={s.muted}>Chỉ nhận Gmail (@gmail.com), phải nhập mã trước khi đăng nhập.</Text>}
                        {screen === 'verify' && <LinkButton disabled={Boolean(busy)} onPress={() => run('resend', async () => {
                          const result = await authRequest('/email/resend', { method: 'POST', body: { email: form.email.trim(), challenge_id: form.challenge_id } });
                          if (result.challenge_id) setForm((current) => ({ ...current, challenge_id: result.challenge_id, token: '' }));
                          setNotice({ kind: 'info', text: result.message });
                        })}>Gửi lại mã (chờ ít nhất 60 giây)</LinkButton>}
                        {screen === 'login' && <LinkButton disabled={Boolean(busy)} onPress={() => run('verify-request', async () => { const result = await authRequest('/email/request', { method: 'POST', body: { email: form.email.trim(), password: form.password } }); show('verify', { email: form.email.trim(), challenge_id: result.challenge_id }, { kind: 'info', text: result.message }); })}>Nhận mã xác thực Gmail</LinkButton>}
                        {screen === 'login' && (
                          <LinkButton style={s.alignEnd} disabled={Boolean(busy)}
                            onPress={() => show('forgot', { email: form.email })}>Quên mật khẩu?</LinkButton>
                        )}
                        <Button pending={busy === 'submit'} onPress={submit}>
                          {busy === 'submit' ? content.loading : content.action}
                        </Button>
                      </View>
                      <View style={s.rule} />
                      <View style={s.inline}>
                        {screen === 'login' ? (
                          <>
                            <Text style={s.muted}>Chưa có tài khoản?</Text>
                            <LinkButton disabled={Boolean(busy)}
                              onPress={() => show('register', { email: form.email })}>Đăng ký</LinkButton>
                          </>
                        ) : (
                          <LinkButton disabled={Boolean(busy)}
                            onPress={() => show('login', { email: form.email })}>Về đăng nhập</LinkButton>
                        )}
                        {screen === 'forgot' && (
                          <LinkButton disabled={Boolean(busy)} onPress={() => show('reset')}>Tôi có mã đặt lại</LinkButton>
                        )}
                      </View>
                    </>
                  )}
                </>
              )}
            </View>}
          </View>
        </ScrollView>
        {workspace && <View accessibilityLabel="Điều hướng NutriMate" style={p.tabBar}>
          {Object.entries(tabs).map(([key, label]) => <Pressable key={key} accessibilityRole="tab"
            accessibilityState={{ selected: tab === key }} style={[p.tab, tab === key && p.tabSelected]}
            onPress={() => { if (key === 'nutrition') setDiaryDay(null); setTab(key); }}>
            <Text style={[p.tabText, tab === key && p.tabTextSelected]}>{label}</Text>
          </Pressable>)}
        </View>}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
