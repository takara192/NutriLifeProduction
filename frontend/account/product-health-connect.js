import React, { useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Button, Notice } from './components';
import { Card, ResourceState, Row, numberLabel, useAction, useResource } from './product-ui';
import { styles as s } from './styles';

const native = Platform.OS === 'android' ? requireOptionalNativeModule('WorkoutNative') : null;
const path = '/workout/health-connect';
const scopeKey = 'nutrimate.health.scope';
const keyOf = ({ origin, recordId }) => origin + ':' + recordId;
const permissionLabels = {
  UNAVAILABLE: 'Health Connect không khả dụng trên thiết bị.',
  PROVIDER_UPDATE_REQUIRED: 'Cần cài đặt hoặc cập nhật Health Connect.',
  REVOKED: 'Chưa cấp quyền đọc buổi tập.',
  GRANTED: 'Đã cấp quyền đọc buổi tập.',
};
const importLabels = {
  ELIGIBLE: 'Đã nhập', STALE: 'Cần kiểm tra nguồn', POSSIBLE_DUPLICATE: 'Nghi trùng', EXCLUDED: 'Đã loại khỏi báo cáo',
};

export function HealthConnectPanel({ request, back }) {
  const sources = useResource(request, path + '/sources');
  const [after, setAfter] = useState(null);
  const imports = useResource(request, path + '/imports' + (after ? '?after=' + encodeURIComponent(after) : ''));
  const [permission, setPermission] = useState(null);
  const [connection, setConnection] = useState(null);
  const [preview, setPreview] = useState(null);
  const [selected, setSelected] = useState([]);
  const [confirm, setConfirm] = useState(null);
  const action = useAction();
  const approved = new Set((sources.data?.data ?? []).filter((source) => source.storageAllowed && source.policyRef).map((source) => source.origin));
  const imported = imports.data?.data;

  async function reportPermission(requestOsPermission, updates = {}) {
    const who = await request('/auth/me');
    if (!who.id) throw new Error('Chưa xác định được tài khoản đã đăng nhập.');
    if (requestOsPermission) await native.requestHealthPermissions();
    const status = await native.healthStatus();
    setPermission(status);
    let scopeId = await AsyncStorage.getItem(scopeKey);
    if (!scopeId) {
      scopeId = Crypto.randomUUID();
      await AsyncStorage.setItem(scopeKey, scopeId);
    }
    const tokenKey = 'nutrimate.health.changes.' + who.id + '.' + scopeId;
    const { data } = await request(path + '/connection', { method: 'PUT', body: {
      scopeId, permissionStatus: status === 'PROVIDER_UPDATE_REQUIRED' ? 'UNAVAILABLE' : status, ...updates,
    } });
    const result = { ...data, scopeId, tokenKey, status };
    setConnection(result);
    if (status !== 'GRANTED') { setPreview(null); setSelected([]); }
    return result;
  }

  async function showPreview(more = false) {
    const current = await reportPermission(false);
    if (current.status !== 'GRANTED') return;
    if (current.accepting && !(await AsyncStorage.getItem(current.tokenKey))) {
      await AsyncStorage.setItem(current.tokenKey, await native.healthChangesToken());
    }
    const end = more ? preview.end : new Date().toISOString();
    const page = await native.healthPreview(end, more ? preview.next : null);
    setPreview({ ...page, end, records: more ? [...preview.records, ...page.records] : page.records });
    if (!more) setSelected([]);
  }

  async function upload() {
    const current = await reportPermission(false);
    if (current.status !== 'GRANTED' || !current.accepting) throw new Error('Cấp quyền đọc và bật nhận bản sao trước khi nhập.');
    const records = preview.records.filter((item) => selected.includes(keyOf(item)) && approved.has(item.origin));
    if (!records.length) return;
    for (let offset = 0; offset < records.length; offset += 200) {
      await request(path + '/imports', { method: 'POST', body: {
        scopeId: current.scopeId, sourceUseConfirmed: true, records: records.slice(offset, offset + 200),
      } });
    }
    setSelected([]);
    setConfirm(null);
    setAfter(null);
    await imports.reload();
  }

  async function processChanges() {
    const current = await reportPermission(false);
    if (current.status !== 'GRANTED' || !current.accepting) return;
    const known = new Set();
    let afterKey = null;
    do {
      const { data } = await request(path + '/imports?scopeId=' + encodeURIComponent(current.scopeId) + (afterKey ? '&after=' + encodeURIComponent(afterKey) : ''));
      data.items.forEach((item) => known.add(item.recordId));
      afterKey = data.nextCursor;
    } while (afterKey);
    async function write(updates, deleted) {
      for (let offset = 0; offset < Math.max(updates.length, deleted.length); offset += 200) {
        await request(path + '/sync', { method: 'POST', body: {
          scopeId: current.scopeId, updates: updates.slice(offset, offset + 200), deletedRecordIds: deleted.slice(offset, offset + 200),
        } });
      }
    }
    let token = await AsyncStorage.getItem(current.tokenKey);
    let page = token ? await native.healthChanges(token) : null;
    if (!page || page.expired) {
      if (known.size) await reportPermission(false, { unverified: true });
      token = await native.healthChangesToken();
      if (known.size) {
        const end = new Date().toISOString();
        let cursor = null;
        do {
          const result = await native.healthPreview(end, cursor);
          await write(result.records.filter((item) => known.has(item.recordId) && approved.has(item.origin)), []);
          cursor = result.next;
        } while (cursor);
      }
      await AsyncStorage.setItem(current.tokenKey, token);
    } else {
      while (true) {
        await write(page.updated.filter((item) => known.has(item.recordId) && approved.has(item.origin)),
          page.deleted.filter((id) => known.has(id)));
        await AsyncStorage.setItem(current.tokenKey, page.next);
        if (!page.more) break;
        page = await native.healthChanges(page.next);
        if (page.expired) throw new Error('Phiên đồng bộ nguồn đã hết hạn. Bấm kiểm tra thay đổi lần nữa.');
      }
    }
    await imports.reload();
  }

  async function change(item, decision) {
    const url = path + '/imports/' + encodeURIComponent(item.id);
    await request(url + (decision ? '/decision' : ''), { method: decision ? 'PUT' : 'DELETE',
      headers: { 'If-Match': '"' + item.revision + '"' }, ...(decision ? { body: { decision } } : {}) });
    setConfirm(null);
    await imports.reload();
  }

  return <Card title="Health Connect">
    <ResourceState resource={sources} />
    <Notice value={action.notice} />
    {native ? <>
      <Text style={s.muted}>{permissionLabels[permission] ?? 'Xem trước và chọn buổi tập từ kho Health Connect trên thiết bị.'}</Text>
      <View style={s.actions}>
        <Button disabled={action.busy} onPress={() => action.run(() => reportPermission(false))}>Kiểm tra quyền</Button>
        {permission === 'REVOKED' && <Button disabled={action.busy} onPress={() => action.run(() => reportPermission(true))}>Cấp quyền đọc buổi tập</Button>}
        {permission === 'PROVIDER_UPDATE_REQUIRED' && <Button kind="secondary" onPress={() => Linking.openURL('https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata')}>
          Mở Health Connect trên Google Play
        </Button>}
        {permission === 'GRANTED' && <>
          <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => showPreview())}>Xem trước buổi tập</Button>
          {connection?.accepting && <Button kind="secondary" disabled={action.busy || !sources.data} onPress={() => action.run(processChanges, 'Đã kiểm tra thay đổi từ nguồn.')}>
            Kiểm tra thay đổi
          </Button>}
          <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => reportPermission(false,
            connection?.accepting ? { stopReceiving: true } : { resumeReceiving: true }))}>
            {connection?.accepting ? 'Dừng nhận bản sao' : 'Bật nhận bản sao'}
          </Button>
        </>}
      </View>
      {preview?.records.map((item) => {
        const key = keyOf(item);
        const allowed = approved.has(item.origin) && connection?.accepting;
        const checked = selected.includes(key);
        return <Row key={key} title={(checked ? '✓ ' : '') + item.name} detail={item.origin + (allowed ? '' : ' · Chỉ xem trước')}
          onPress={allowed && !action.busy ? () => {
            setConfirm(null);
            setSelected((current) => checked ? current.filter((value) => value !== key) : [...current, key]);
          } : undefined} />;
      })}
      {preview?.next && <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => showPreview(true))}>Xem thêm</Button>}
      {!!selected.length && <Button disabled={action.busy} onPress={() => {
        if (confirm === 'upload') action.run(upload, 'Đã nhập buổi được chọn.');
        else setConfirm('upload');
      }}>{confirm === 'upload' ? 'Xác nhận gửi bản sao lên NutriMate' : 'Nhập ' + selected.length + ' buổi'}</Button>}
    </> : <Text style={s.muted}>Mở trên Android để quản lý quyền và chọn buổi từ nguồn.</Text>}
    <Text style={s.sectionTitle}>Bản sao đã nhập</Text>
    <ResourceState resource={imports} />
    {imported?.items?.filter((item) => importLabels[item.status]).map((item) => <View key={item.id} style={s.form}>
      <Row title={item.name} detail={numberLabel(item.recordedDurationSeconds / 60) + ' phút · ' + importLabels[item.status]}
        onPress={() => setConfirm(confirm === item.id ? null : item.id)} />
      {confirm === item.id && <View style={s.actions}>
        {['POSSIBLE_DUPLICATE', 'EXCLUDED'].includes(item.status) && <Button kind="secondary" disabled={action.busy}
          onPress={() => action.run(() => change(item, 'KEEP_SEPARATE'))}>Tính là buổi riêng</Button>}
        {item.status !== 'EXCLUDED' && <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => change(item, 'EXCLUDE'))}>Loại khỏi báo cáo</Button>}
        <Button kind="destructive" disabled={action.busy} onPress={() => action.run(() => change(item, null))}>Xóa bản sao</Button>
      </View>}
    </View>)}
    {imported?.nextCursor && <Button kind="secondary" onPress={() => setAfter(imported.nextCursor)}>Trang tiếp theo</Button>}
    {after && <Button kind="secondary" onPress={() => setAfter(null)}>Về trang đầu</Button>}
    <Button kind="secondary" disabled={action.busy} onPress={back}>Về Vận động</Button>
  </Card>;
}
