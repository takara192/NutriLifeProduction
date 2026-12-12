import React, { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Button, Field, Notice } from './components';
import { Card, ResourceState, useAction, useResource } from './product-ui';
import { styles as s } from './styles';

const split = (value) => [...new Set(value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))];

export function HealthProfile({ request }) {
  const profile = useResource(request, '/profile');
  const [conditions, setConditions] = useState('');
  const [tags, setTags] = useState('');
  const action = useAction();
  useEffect(() => {
    if (!profile.data) return;
    setConditions((profile.data.health_conditions ?? []).join('\n'));
    setTags((profile.data.health_avoid_tags ?? []).join('\n'));
  }, [profile.data]);
  return <Card title="Hồ sơ sức khỏe">
    <Text style={s.muted}>Thực đơn gợi ý dựa trên tình trạng và thành phần bạn cần tránh. Mỗi dòng nhập một mục.</Text>
    <ResourceState resource={profile} />
    {profile.data && <>
      <Field label="Tình trạng sức khỏe" value={conditions} onChangeText={setConditions} multiline editable={!action.busy} />
      <Field label="Thành phần cần tránh" value={tags} onChangeText={setTags} multiline editable={!action.busy} />
      <Notice value={action.notice} />
      <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(async () => {
        await request('/profile/health', { method: 'PUT', body: { health_conditions: split(conditions), health_avoid_tags: split(tags) } });
        await profile.reload();
      }, 'Đã lưu hồ sơ sức khỏe.')}>Lưu hồ sơ</Button>
    </>}
  </Card>;
}
