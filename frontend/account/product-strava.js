import React, { useEffect, useState } from 'react';
import { AppState, Linking, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { isWeb } from './api';
import { Button, Notice } from './components';
import { Card, ResourceState, Row, numberLabel, useAction, useResource } from './product-ui';
import { parseStravaCallback, stravaCallback } from './strava-links';
import { styles as s } from './styles';

const path = '/workout/strava';
const states = {
  pending: 'Đang chờ đồng bộ', queued: 'Đang chờ đồng bộ', syncing: 'Đang đồng bộ',
  failed: 'Đồng bộ gặp lỗi', error: 'Đồng bộ gặp lỗi', reconnect: 'Cần liên kết lại',
  ready: 'Đã đồng bộ', complete: 'Đã đồng bộ', synced: 'Đã đồng bộ',
};

function time(value) {
  const date = new Date(value ?? NaN);
  return Number.isNaN(+date) ? null : date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
}

export function StravaPanel({ request, callbackStatus, onCallbackHandled }) {
  const connection = useResource(request, path + '/status');
  const status = connection.data;
  const activity = useResource(request, status?.connected ? path + '/activities' : null);
  const [confirm, setConfirm] = useState(false);
  const action = useAction();
  const { reload: reloadConnection } = connection;
  const { reload: reloadActivities } = activity;
  const syncStatus = String(status?.sync_status).toLowerCase();

  useEffect(() => {
    if (!callbackStatus) return;
    onCallbackHandled?.();
    reloadConnection();
    if (callbackStatus === 'error') action.setNotice({ kind: 'error', text: 'Chưa liên kết được Strava. Vui lòng thử lại.' });
  }, [callbackStatus, onCallbackHandled, reloadConnection]);

  useEffect(() => {
    if (!status?.connected || syncStatus === 'reconnect') return;
    let active = true;
    let checking = false;
    const pending = ['pending', 'queued', 'syncing'].includes(syncStatus);
    const timer = setInterval(async () => {
      if (checking || (isWeb ? document.hidden : AppState.currentState !== 'active')) return;
      checking = true;
      try {
        const next = await reloadConnection();
        if (active && next?.connected && !['pending', 'queued'].includes(next.sync_status)) await reloadActivities();
      } finally { checking = false; }
    }, pending ? 6000 : 30000);
    return () => { active = false; clearInterval(timer); };
  }, [status?.connected, syncStatus, reloadConnection, reloadActivities]);

  async function connect() {
    const { authorization_url: authorization } = await request(path + '/connect', { method: 'POST', body: { client: isWeb ? 'web' : 'native' } });
    if (!/^https:\/\/(?:www\.)?strava\.com\//i.test(authorization ?? '')) throw new Error('URL liên kết Strava không hợp lệ.');
    if (isWeb) {
      await Linking.openURL(authorization);
      return;
    }
    const result = await WebBrowser.openAuthSessionAsync(authorization, stravaCallback);
    if (result.type === 'success' && parseStravaCallback(result.url) !== 'connected') throw new Error('Chưa liên kết được Strava. Vui lòng thử lại.');
    await reloadConnection();
  }

  async function disconnect() {
    await request(path + '/connection', { method: 'DELETE' });
    setConfirm(false);
    await reloadConnection();
  }

  return <Card title="Strava">
    <ResourceState resource={connection} />
    <Notice value={action.notice} />
    {status && <>
      <Text style={s.muted}>{status.connected ? 'Đã liên kết tài khoản Strava.' : status.available ? 'Liên kết để tự động đồng bộ hoạt động tập luyện.' : 'Máy chủ chưa bật kết nối Strava.'}</Text>
      {status.connected ? <>
        <Text style={s.muted}>{states[syncStatus] ?? 'Trạng thái đồng bộ chưa xác định'}{time(status.last_synced_at) ? ' · ' + time(status.last_synced_at) : ''}</Text>
        <View style={s.actions}>
          {syncStatus === 'reconnect' && status.available && <Button disabled={action.busy}
            onPress={() => action.run(connect)}>Liên kết lại</Button>}
          <Button kind="secondary" disabled={action.busy} onPress={() => action.run(async () => {
            await reloadConnection();
            await reloadActivities();
          })}>Cập nhật hiển thị</Button>
          <Button kind={confirm ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
            if (confirm) action.run(disconnect, 'Đã ngắt liên kết Strava.');
            else setConfirm(true);
          }}>{confirm ? 'Xác nhận ngắt liên kết' : 'Ngắt liên kết'}</Button>
          {confirm && <Button kind="secondary" disabled={action.busy} onPress={() => setConfirm(false)}>Hủy</Button>}
        </View>
        <ResourceState resource={activity} />
        {activity.data?.items?.length === 0 && <Text style={s.muted}>Chưa có hoạt động Strava gần đây.</Text>}
        {activity.data?.items?.map((item) => <Row key={item.id} title={item.name ?? item.sport_type}
          detail={[item.sport_type, time(item.started_at),
            item.moving_seconds == null ? null : numberLabel(item.moving_seconds / 60) + ' phút',
            item.distance_m == null ? null : numberLabel(item.distance_m / 1000) + ' km',
            item.estimated_kcal == null ? 'Chưa đủ dữ liệu ước tính kcal' : numberLabel(item.estimated_kcal) + ' kcal ước tính'].filter(Boolean).join(' · ')} />)}
      </> : status.available && <Button disabled={action.busy} pending={action.busy} onPress={() => action.run(connect)}>Liên kết Strava</Button>}
    </>}
  </Card>;
}
