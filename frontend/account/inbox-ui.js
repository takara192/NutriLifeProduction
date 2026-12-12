import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Loading, Notice } from './components';
import { reminderTypes } from './reminder-ui';
import { styles as s } from './styles';

const pageSize = 20;
const statuses = { all: 'Tất cả', unread: 'Chưa đọc', read: 'Đã đọc' };
const dateTime = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
});
const when = (value) => dateTime.format(new Date(value));
const titleOf = (item) => reminderTypes[item.reminder_type] ?? 'Lịch nhắc';

export function InboxPanel({ request, visible, refreshVersion, target, onTargetHandled, onRead, onOpenReminder }) {
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState('');
  const [listRetry, setListRetry] = useState(0);
  const [selection, setSelection] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailError, setDetailError] = useState('');
  const [detailRetry, setDetailRetry] = useState(0);

  useEffect(() => {
    if (target) setSelection({ id: target.id, target });
  }, [target]);

  useEffect(() => {
    if (!visible || selection) return undefined;
    let current = true;
    setLoading(true);
    setListError('');
    request(`/notifications?page=${page}&page_size=${pageSize}&status=${filter}`)
      .then((data) => {
        if (!current) return;
        const lastPage = Math.max(1, Math.ceil(data.total / pageSize));
        if (page > lastPage) setPage(lastPage);
        else setResult(data);
      })
      .catch((error) => { if (current && error.status !== 401) setListError(error.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [visible, selection, page, filter, refreshVersion, listRetry]);

  useEffect(() => {
    if (!visible || !selection) return undefined;
    let current = true;
    setDetail(null);
    setDetailError('');
    request(`/notifications/${encodeURIComponent(selection.id)}/read`, { method: 'PATCH' })
      .then((data) => {
        if (!current) return;
        setDetail(data);
        if (selection.target) onTargetHandled(selection.target);
        onRead();
      })
      .catch((error) => {
        if (!current || error.status === 401) return;
        if (selection.target && error.status === 404) onTargetHandled(selection.target);
        setDetailError(error.message);
      });
    return () => { current = false; };
  }, [visible, selection, detailRetry]);

  function changeFilter(status) {
    if (status === filter) return;
    setResult(null);
    setPage(1);
    setFilter(status);
  }

  function movePage(next) {
    setResult(null);
    setPage(next);
  }

  function closeDetail() {
    if (selection.target) onTargetHandled(selection.target);
    setSelection(null);
    setDetail(null);
    setDetailError('');
  }

  if (selection) {
    const selectedDetail = detail?.id === selection.id ? detail : null;
    return (
      <>
        <Text accessibilityRole="header" style={s.title}>Chi tiết thông báo</Text>
        {!selectedDetail && !detailError && <Loading label="Đang mở thông báo…" />}
        <Notice value={detailError && { kind: 'error', text: detailError }} />
        {selectedDetail && (
          <View style={s.device}>
            <Text style={s.sectionTitle}>{titleOf(selectedDetail)}</Text>
            <Text style={s.muted}>Lịch nhắc · {when(selectedDetail.scheduled_at)}</Text>
            {selectedDetail.sent_at && <Text style={s.muted}>Đã gửi · {when(selectedDetail.sent_at)}</Text>}
            <Text style={s.muted}>Đã đọc · {when(selectedDetail.read_at)}</Text>
          </View>
        )}
        <View style={s.actions}>
          {selectedDetail?.reminder_type && <Button onPress={() => {
            closeDetail();
            onOpenReminder(selectedDetail.reminder_type);
          }}>{selectedDetail.reminder_type === 'workout' ? 'Mở Vận động'
            : selectedDetail.reminder_type === 'meal_plan' ? 'Mở Thực đơn' : 'Mở Nhật ký ăn uống'}</Button>}
          <Button kind="secondary" onPress={closeDetail}>Về hộp thư</Button>
          {detailError && <Button kind="secondary" onPress={() => setDetailRetry((value) => value + 1)}>Thử lại</Button>}
        </View>
      </>
    );
  }

  const lastPage = Math.max(1, Math.ceil((result?.total ?? 0) / pageSize));
  return (
    <>
      <Text accessibilityRole="header" style={s.title}>Hộp thư thông báo</Text>
      <View style={s.actions}>
        {Object.entries(statuses).map(([status, label]) => (
          <Button key={status} kind={status === filter ? 'primary' : 'secondary'} onPress={() => changeFilter(status)}>
            {label}
          </Button>
        ))}
        <Button kind="secondary" onPress={() => setListRetry((value) => value + 1)}>Làm mới hộp thư</Button>
      </View>
      <Notice value={listError && { kind: 'error', text: listError }} />
      {loading && <Loading label="Đang tải thông báo…" />}
      {!loading && !listError && result?.items.length === 0 && (
        <Text style={s.muted}>{filter === 'unread' ? 'Bạn đã đọc hết thông báo.' : 'Không có thông báo.'}</Text>
      )}
      {result?.items.map((item) => (
        <View key={item.id} style={[s.device, !item.read_at && s.unreadItem]}>
          <View style={s.itemHeading}>
            <View style={s.deviceDetails}>
              <Text style={s.sectionTitle}>{titleOf(item)}</Text>
              <Text style={s.muted}>{when(item.scheduled_at)}</Text>
            </View>
            <Text style={s.badge}>{item.read_at ? 'Đã đọc' : 'Chưa đọc'}</Text>
          </View>
          <View style={s.alignEnd}>
            <Button kind="secondary" label={`Mở thông báo ${titleOf(item)} ${when(item.scheduled_at)}`}
              onPress={() => setSelection({ id: item.id })}>Mở thông báo</Button>
          </View>
        </View>
      ))}
      {lastPage > 1 && (
        <View style={s.actions}>
          <Button kind="secondary" disabled={loading || page <= 1} onPress={() => movePage(page - 1)}>Trang trước</Button>
          <Text style={s.muted}>Trang {page} / {lastPage}</Text>
          <Button kind="secondary" disabled={loading || page >= lastPage} onPress={() => movePage(page + 1)}>Trang sau</Button>
        </View>
      )}
    </>
  );
}
