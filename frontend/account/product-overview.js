import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { Button } from './components';
import { Card, DateBar, Heading, Metrics, ResourceState, Row, addDays, mealLabel, monday, numberLabel, useResource } from './product-ui';
import { dateLabel, today } from './workspace-fields';
import { styles as s } from './styles';

export function TodayPanel({ request, open, date = today() }) {
  const diary = useResource(request, '/diary?date=' + date);
  const goal = useResource(request, '/goals/active?date=' + date);
  const plan = useResource(request, '/v1/weekly-plans?week=' + monday(date));
  const workout = useResource(request, '/workout/execution/today');
  const summary = diary.data?.data?.summary;
  const workoutData = workout.data?.data;
  const planItems = plan.data?.items?.filter((item) => item.date === date) ?? [];
  return <>
    <Heading title="Hôm nay" subtitle={dateLabel(date)} />
    <Card accent title="Nhật ký ngày">
      <Metrics values={[
        ['Năng lượng (kcal)', numberLabel(summary?.calories)], ['Nước (ml)', numberLabel(summary?.waterMl)],
        ['Đạm (g)', numberLabel(summary?.protein)], ['Carb (g)', numberLabel(summary?.carbs)],
        ['Chất béo (g)', numberLabel(summary?.fat)], ['Ngày tập tuần này', numberLabel(workoutData?.week?.days)],
      ]} />
      {goal.data && <Text style={s.muted}>Mục tiêu {numberLabel(goal.data.calories_target)} kcal/ngày</Text>}
      <ResourceState resource={diary} />
      <ResourceState resource={goal} ignoreStatus={404} />
      <Button onPress={() => open('nutrition')}>Mở nhật ký ăn uống</Button>
    </Card>
    <Card title="Thực đơn hôm nay">
      <ResourceState resource={plan} ignoreStatus={404} />
      {planItems.map((item) => <Row key={item.id} title={item.title} detail={mealLabel(item.mealType) + (item.logged ? ' · Đã ghi' : '')} />)}
      {plan.data && !planItems.length && <Text style={s.muted}>Chưa lên thực đơn cho hôm nay.</Text>}
      <Button kind="secondary" onPress={() => open('planning')}>Xem thực đơn tuần</Button>
    </Card>
    <Card title="Buổi tập hôm nay">
      <ResourceState resource={workout} />
      {workoutData && <Text style={s.muted}>{workoutData.today?.title ?? 'Chưa có buổi được lên lịch.'}</Text>}
      <Button kind="secondary" onPress={() => open('workout')}>Mở Vận động</Button>
    </Card>
  </>;
}

function NutritionDay({ request, date, item }) {
  const diary = useResource(request, '/diary?date=' + date);
  const logged = diary.data?.data?.summary?.calories;
  return <>
    <Row title={dateLabel(date)} detail={numberLabel(logged) + ' kcal đã ghi · ' +
      numberLabel(item?.planned?.energyKcal) + ' kcal dự kiến · ' + numberLabel(item?.targetKcal) + ' kcal mục tiêu'} />
    <ResourceState resource={diary} />
  </>;
}

export function ProgressPanel({ request }) {
  const [week, setWeek] = useState(() => monday(today()));
  const report = useResource(request, '/workout/reports/workouts/weekly?weekStart=' + week);
  const plan = useResource(request, '/v1/weekly-plans?week=' + week);
  const summary = report.data?.data;
  return <>
    <Heading title="Tiến độ" />
    <DateBar day={week} onChange={setWeek} weekly />
    <Card title="Vận động trong tuần">
      <ResourceState resource={report} />
      {summary && <Metrics values={[
        ['Buổi tập', numberLabel(summary.workoutCount)],
        ['Phút tập nội bộ', numberLabel(summary.recordedDurationSeconds == null ? null : summary.recordedDurationSeconds / 60)],
        ['Ngày có bản ghi', numberLabel(summary.recordedDayCount)],
      ]} />}
    </Card>
    <Card title="Năng lượng trong tuần">
      <ResourceState resource={plan} ignoreStatus={404} />
      <View style={s.form}>{Array.from({ length: 7 }, (_, index) => {
        const date = addDays(week, index);
        return <NutritionDay key={date} request={request} date={date} item={plan.data?.days?.find((entry) => entry.date === date)} />;
      })}</View>
    </Card>
  </>;
}
