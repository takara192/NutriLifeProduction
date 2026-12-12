import React, { useEffect, useRef, useState } from 'react';
import { AppState, Text, View } from 'react-native';
import { apiRequest, isWeb } from './api';
import { Button, Loading, Notice } from './components';
import { GoalsPanel } from './goals-ui';
import { InboxPanel } from './inbox-ui';
import { ProfileEditor, ProfileSummary } from './profile-ui';
import { RemindersPanel } from './reminder-ui';
import { styles as s } from './styles';

export default function Workspace({ token, onExpired, onSecurity, spacious, hidden,
  notificationTarget, onTargetHandled, notificationVersion, onOpenReminder }) {
  const [profile, setProfile] = useState(null);
  const [section, setSection] = useState('profile');
  const [wizard, setWizard] = useState(null);
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [unread, setUnread] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const mounted = useRef(false);

  async function request(path, options) {
    try {
      return await apiRequest(path, { ...options, token });
    } catch (error) {
      if (error.status === 401 && mounted.current) onExpired();
      throw error;
    }
  }

  async function loadProfile() {
    setLoadError('');
    try {
      const data = await request('/profile');
      setProfile(data);
      const hasDetails = Object.values(data).some((value) => Array.isArray(value) ? value.length > 0 : value !== null);
      if (!hasDetails) setWizard('profile');
    } catch (error) {
      if (error.status !== 401) setLoadError(error.message);
    }
  }

  useEffect(() => {
    mounted.current = true;
    loadProfile();
    return () => { mounted.current = false; };
  }, []);

  function refreshInbox() {
    setRefreshVersion((value) => value + 1);
  }

  useEffect(() => {
    if (notificationTarget) setSection('inbox');
  }, [notificationTarget]);

  useEffect(() => {
    const foreground = () => {
      const visible = isWeb ? document.visibilityState !== 'hidden' : AppState.currentState === 'active';
      if (visible) refreshInbox();
    };
    const timer = setInterval(foreground, 60000);
    const subscription = isWeb ? null : AppState.addEventListener('change', foreground);
    if (isWeb) document.addEventListener('visibilitychange', foreground);
    return () => {
      clearInterval(timer);
      subscription?.remove();
      if (isWeb) document.removeEventListener('visibilitychange', foreground);
    };
  }, []);

  useEffect(() => {
    let current = true;
    request('/notifications?page_size=1&status=unread')
      .then((data) => { if (current) setUnread(data.total); })
      .catch(() => {});
    return () => { current = false; };
  }, [refreshVersion, notificationVersion]);

  async function saveProfile(data) {
    const saved = await request('/profile', { method: 'PUT', body: data });
    setProfile(saved);
    if (wizard === 'profile') {
      setWizard('goals');
      setSection((previous) => previous === 'profile' ? 'goals' : previous);
    } else {
      setEditing(false);
      setNotice({ kind: 'success', text: 'Đã cập nhật hồ sơ.' });
    }
  }

  function finish(text = 'Đã lưu hồ sơ.') {
    setWizard(null);
    setSection('profile');
    setNotice({ kind: 'success', text });
  }

  function open(next) {
    setSection(next);
    setNotice(null);
    if (next === 'inbox') refreshInbox();
  }

  return (
    <View style={[s.workspace, hidden && s.hidden]}>
      <View style={s.actions} accessibilityLabel="Điều hướng tài khoản">
        {profile && (
          <>
            <Button kind={section === 'profile' ? 'primary' : 'secondary'} onPress={() => open('profile')}>Hồ sơ</Button>
            {wizard !== 'profile' && <Button kind={section === 'goals' ? 'primary' : 'secondary'} onPress={() => open('goals')}>Mục tiêu</Button>}
          </>
        )}
        <Button kind={section === 'reminders' ? 'primary' : 'secondary'} onPress={() => open('reminders')}>Lịch nhắc</Button>
        <View style={s.actions}>
          <Button kind={section === 'inbox' ? 'primary' : 'secondary'} onPress={() => open('inbox')}
            label={unread ? `Hộp thư, ${unread} thông báo chưa đọc` : 'Hộp thư'}>Hộp thư</Button>
          {unread > 0 && <Text style={s.inboxBadge} accessibilityLiveRegion="polite" aria-hidden>{unread > 99 ? '99+' : unread}</Text>}
        </View>
        <Button kind="secondary" onPress={onSecurity}>Bảo mật</Button>
      </View>
      <View style={[s.card, spacious && s.spacious, section !== 'profile' && s.hidden]}>
        <Notice value={notice} />
        {!profile && (loadError ? (
          <>
            <Notice value={{ kind: 'error', text: loadError }} />
            <Button kind="secondary" onPress={loadProfile}>Tải lại hồ sơ</Button>
          </>
        ) : <Loading label="Đang tải hồ sơ…" />)}
        {profile && (wizard === 'profile' || editing ? (
          <ProfileEditor profile={profile} initialSetup={wizard === 'profile'} onSave={saveProfile}
            onCancel={() => setEditing(false)} />
        ) : <ProfileSummary profile={profile} onEdit={() => { setEditing(true); setNotice(null); }} onGoals={() => open('goals')} />)}
      </View>
      {wizard !== 'profile' && (
        <View style={[s.card, spacious && s.spacious, section !== 'goals' && s.hidden]}>
          <GoalsPanel request={request} onFinish={wizard === 'goals' ? finish : undefined} />
        </View>
      )}
      <View style={[s.card, spacious && s.spacious, section !== 'reminders' && s.hidden]}>
        <RemindersPanel request={request} visible={!hidden && section === 'reminders'} />
      </View>
      <View style={[s.card, spacious && s.spacious, section !== 'inbox' && s.hidden]}>
        <InboxPanel request={request} visible={!hidden && section === 'inbox'}
          refreshVersion={refreshVersion + notificationVersion} target={notificationTarget}
          onTargetHandled={onTargetHandled} onRead={refreshInbox} onOpenReminder={onOpenReminder} />
      </View>
    </View>
  );
}
