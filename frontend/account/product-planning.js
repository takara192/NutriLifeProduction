import React, { useState } from 'react';
import { Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import { Button, Field, Notice } from './components';
import { Choices } from './profile-ui';
import { Card, DateBar, Heading, Metrics, ResourceState, Row, Search, addDays, amount, mealLabel, meals, monday, numberLabel, useAction, useResource } from './product-ui';
import { styles as s } from './styles';
import { dateLabel, today } from './workspace-fields';

const url = encodeURIComponent;
const status = { DRAFT: 'Bản nháp', ACTIVE: 'Đã công bố', ARCHIVED: 'Đã lưu trữ', PURCHASED: 'Đã mua', PENDING: 'Cần mua', NEEDS_REVIEW: 'Cần kiểm tra' };
const decimal = (value) => value.trim().replace(',', '.');
const dishInput = ({ date, mealType, recipeVersionId, portions }) => ({ date, mealType, recipeVersionId, portions });

function Shopping({ request, plan, back }) {
  const path = '/v1/weekly-plans/' + url(plan.id) + '/shopping-list';
  const list = useResource(request, path);
  const [selected, setSelected] = useState(null);
  const [quantity, setQuantity] = useState('');
  const action = useAction();
  async function change(item, values) {
    await request('/v1/shopping-items/' + url(item.id), { method: 'PATCH', body: { expectedListRevision: list.data.revision, ...values } });
    setSelected(null);
    await list.reload();
  }
  return <Card title="Danh sách mua sắm">
    <ResourceState resource={list} />
    <Notice value={action.notice} />
    <View style={s.actions}>
      <Button disabled={action.busy} onPress={() => action.run(async () => {
        await request(path + '/refresh', { method: 'POST', body: { expectedPlanRevision: plan.revision } });
        setSelected(null);
        await list.reload();
      })}>Làm mới từ thực đơn</Button>
      <Button kind="secondary" onPress={back}>Quay lại</Button>
    </View>
    {list.data?.state === 'STALE' && <Text style={s.muted}>Làm mới danh sách để cập nhật nguyên liệu từ thực đơn.</Text>}
    {list.data && !list.data.items?.length && <Text style={s.muted}>Chưa có nguyên liệu.</Text>}
    {list.data?.items?.map((item) => <View key={item.id} style={s.form}>
      <Row title={item.name} detail={numberLabel(item.overrideQty ?? item.computedQty) + ' ' + (item.unit ?? '') + ' · ' + (status[item.status] ?? item.status)}
        onPress={item.status === 'ARCHIVED' ? undefined : () => { setSelected(selected === item.id ? null : item.id); setQuantity(item.overrideQty ?? ''); }} />
      {selected === item.id && <>
        {item.previousComputedQty != null && <Text style={s.muted}>
          Từ {numberLabel(item.previousComputedQty)} đến {numberLabel(item.computedQty)} {item.unit} theo thực đơn
        </Text>}
        {item.contributions?.map((line) => <Row key={line.planItemId + ':' + line.ingredientId}
          title={line.recipeTitle} detail={numberLabel(line.quantity) + ' ' + line.unit} />)}
        <Field label="Lượng cần mua" value={String(quantity)} onChangeText={setQuantity} keyboardType="decimal-pad" />
        <View style={s.actions}>
          <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => change(item, {
            status: item.status === 'PURCHASED' ? 'PENDING' : 'PURCHASED',
          }))}>{item.status === 'PURCHASED' ? 'Đánh dấu chưa mua' : 'Đánh dấu đã mua'}</Button>
          <Button disabled={action.busy || (quantity.trim() && !Number.isFinite(amount(quantity)))} onPress={() => action.run(() => change(item, {
            overrideQty: decimal(quantity) || null,
          }))}>Lưu lượng mua</Button>
        </View>
      </>}
    </View>)}
  </Card>;
}

function RecipeEditor({ request, recipe, finished, back }) {
  const version = recipe?.draft ?? recipe?.published;
  const [fields, setFields] = useState({
    title: version?.title ?? '', servings: version?.servings ?? '1', instructions: version?.instructions ?? '',
    mealTypes: version?.mealTypes ?? ['LUNCH', 'DINNER'],
  });
  const [ingredients, setIngredients] = useState(() => (version?.ingredients ?? []).map((item) => ({
    key: item.id, foodId: item.foodId, name: item.displayName ?? item.foodSnapshot?.foodName, amount: item.amount, unit: item.unit,
  })));
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState(null);
  const [requestId] = useState(Crypto.randomUUID);
  const action = useAction();
  const foods = useResource(request, query ? '/v1/recipe-foods?q=' + url(query) : null);
  const change = (key, value) => { setPreview(null); setFields((current) => ({ ...current, [key]: value })); };
  const changeIngredient = (key, changes) => {
    setPreview(null);
    setIngredients((current) => current.map((item) => item.key === key ? { ...item, ...changes } : item));
  };
  const payload = () => ({
    ...fields, title: fields.title.trim() || null, servings: decimal(String(fields.servings)) || null,
    instructions: fields.instructions.trim() || null,
    ingredients: ingredients.map((item) => ({ foodId: item.foodId, displayName: item.name || null, amount: decimal(String(item.amount)), unit: item.unit.trim() })),
  });
  async function save(state) {
    await request(recipe ? '/v1/recipes/' + url(recipe.id) : '/v1/recipes', { method: recipe ? 'PATCH' : 'POST', body: {
      ...payload(), state, ...(recipe ? { expectedRevision: recipe.revision } : { requestId }),
      ...(preview?.sourceToken ? { sourceToken: preview.sourceToken } : {}),
    } });
    await finished();
  }
  return <Card title={recipe ? 'Chỉnh công thức' : 'Tạo công thức'}>
    <Field label="Tên công thức" value={fields.title} maxLength={150} onChangeText={(value) => change('title', value)} />
    <Field label="Số phần" value={String(fields.servings)} keyboardType="decimal-pad" onChangeText={(value) => change('servings', value)} />
    <Field label="Cách làm" value={fields.instructions} multiline maxLength={4000} onChangeText={(value) => change('instructions', value)} />
    <Choices label="Loại bữa" choices={meals} selected={fields.mealTypes} multiple onChange={(value) => change('mealTypes',
      fields.mealTypes.includes(value) ? fields.mealTypes.filter((item) => item !== value) : [...fields.mealTypes, value])} />
    <Search label="Tìm nguyên liệu" value={query} onChange={setQuery} />
    <ResourceState resource={foods} />
    {foods.data?.items?.slice(0, 15).map((item) => <Row key={item.id} title={item.name}
      detail={(item.units ?? []).join(', ')} onPress={() => {
        setPreview(null);
        setIngredients((current) => [...current, { key: Crypto.randomUUID(), foodId: item.id, name: item.name, amount: '100',
          unit: item.baseUnit ?? item.units?.[0] ?? 'g', units: item.units }]);
        setQuery('');
      }} />)}
    {ingredients.map((item) => <View key={item.key} style={s.form}>
      <Text style={s.fieldLabel}>{item.name}</Text>
      <Field label="Lượng" value={String(item.amount)} keyboardType="decimal-pad" onChangeText={(value) => changeIngredient(item.key, { amount: value })} />
      {item.units?.length ? <Choices label="Đơn vị" choices={Object.fromEntries(item.units.map((label) => [label, label]))}
        selected={[item.unit]} onChange={(unit) => changeIngredient(item.key, { unit })} disabled={action.busy} />
        : <Field label="Đơn vị" value={item.unit} onChangeText={(value) => changeIngredient(item.key, { unit: value })} />}
      <Button kind="secondary" disabled={action.busy} onPress={() => {
        setPreview(null);
        setIngredients((current) => current.filter((value) => value.key !== item.key));
      }}>Bỏ nguyên liệu</Button>
    </View>)}
    {preview && <View style={s.form}>
      <Text style={s.sectionTitle}>Dinh dưỡng mỗi phần</Text>
      <Metrics values={[
        ['kcal', numberLabel(preview.perServing?.energyKcal)], ['Đạm (g)', numberLabel(preview.perServing?.proteinG)],
        ['Carb (g)', numberLabel(preview.perServing?.carbG)], ['Béo (g)', numberLabel(preview.perServing?.fatG)],
      ]} />
      {Boolean(preview.issues?.length) && <Text style={s.muted}>{preview.issues.map((issue) => issue.message).join(' ')}</Text>}
    </View>}
    <Notice value={action.notice} />
    <View style={s.actions}>
      <Button kind="secondary" disabled={action.busy} onPress={() => action.run(async () => setPreview(
        await request('/v1/recipe-previews', { method: 'POST', body: payload() }),
      ))}>Xem trước dinh dưỡng</Button>
      <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => save('DRAFT'))}>Lưu nháp</Button>
      <Button disabled={action.busy} onPress={() => action.run(() => save('ACTIVE'))}>Công bố</Button>
      <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
    </View>
  </Card>;
}

function Recipes({ request, back }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [id, setId] = useState(null);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const list = useResource(request, '/v1/recipes?q=' + url(query) + '&page=' + page);
  const detail = useResource(request, id && '/v1/recipes/' + url(id));
  const action = useAction();
  const recipe = detail.data;
  const version = recipe?.draft ?? recipe?.published;
  function finished() {
    setEditing(false);
    setArchiving(false);
    setId(null);
    return list.reload();
  }
  if (editing) return <RecipeEditor request={request} recipe={recipe} finished={finished} back={() => setEditing(false)} />;
  if (id) return <Card title={version?.title ?? 'Chi tiết công thức'}>
    <ResourceState resource={detail} />
    <Notice value={action.notice} />
    {version && <>
      <Text style={s.muted}>{numberLabel(version.servings)} phần · {status[recipe.state]}</Text>
      {version.ingredients?.map((item) => <Row key={item.id} title={item.displayName ?? item.foodSnapshot?.foodName}
        detail={numberLabel(item.amount) + ' ' + item.unit} />)}
      {version.instructions && <Text style={s.muted}>{version.instructions}</Text>}
      {recipe.canEdit && recipe.state !== 'ARCHIVED' && <View style={s.actions}>
        <Button onPress={() => setEditing(true)}>Chỉnh công thức</Button>
        <Button kind={archiving ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
          if (!archiving) { setArchiving(true); return; }
          action.run(async () => {
            await request('/v1/recipes/' + url(id), { method: 'PATCH', body: { state: 'ARCHIVED', expectedRevision: recipe.revision } });
            await finished();
          });
        }}>{archiving ? 'Xác nhận lưu trữ' : 'Lưu trữ'}</Button>
      </View>}
    </>}
    <Button kind="secondary" onPress={() => { setId(null); setArchiving(false); }}>Về danh sách</Button>
  </Card>;
  return <Card title="Công thức">
    <Search label="Tên công thức" value={query} onChange={(value) => { setQuery(value); setPage(1); }} />
    <View style={s.actions}><Button onPress={() => setEditing(true)}>Tạo công thức</Button><Button kind="secondary" onPress={back}>Quay lại</Button></View>
    <ResourceState resource={list} />
    {list.data?.items?.map((item) => <Row key={item.id} title={item.title ?? 'Công thức chưa có tên'} detail={status[item.state]} onPress={() => setId(item.id)} />)}
    {list.data && !list.data.items?.length && <Text style={s.muted}>Không tìm thấy công thức.</Text>}
    <View style={s.actions}>
      {page > 1 && <Button kind="secondary" onPress={() => setPage(page - 1)}>Trang trước</Button>}
      {(list.data?.items?.length ?? 0) >= 12 && <Button kind="secondary" onPress={() => setPage(page + 1)}>Trang sau</Button>}
    </View>
  </Card>;
}

function PickRecipe({ request, week, plan, item, back, saved }) {
  const [date, setDate] = useState(item?.date ?? week);
  const [type, setType] = useState(item?.mealType ?? 'LUNCH');
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState(null);
  const [suggestions, setSuggestions] = useState(null);
  const [portions, setPortions] = useState('1');
  const [key, setKey] = useState(Crypto.randomUUID);
  const options = useResource(request, '/v1/weekly-plan-recipes?date=' + date + '&mealType=' + type + '&q=' + url(query));
  const action = useAction();
  function select(option, sourceToken) {
    setChoice({ ...option, sourceToken });
    setPortions(String(option.portions ?? '1'));
    setKey(Crypto.randomUUID());
  }
  function resetChoice() {
    setChoice(null);
    setSuggestions(null);
  }
  return <Card title={item ? 'Đổi món · ' + item.title : 'Thêm món vào thực đơn'}>
    {!item && <><Choices label="Ngày" choices={Object.fromEntries(Array.from({ length: 7 }, (_, index) => {
      const day = addDays(week, index);
      return [day, dateLabel(day)];
    }))} selected={[date]} onChange={(value) => { setDate(value); resetChoice(); }} disabled={action.busy} />
    <Choices label="Bữa" choices={meals} selected={[type]} onChange={(value) => { setType(value); resetChoice(); }} disabled={action.busy} /></>}
    {plan && <Button kind="secondary" pending={action.busy} disabled={action.busy} onPress={() => action.run(async () => {
      const slot = item ? { planItemId: item.id } : { date, mealType: type };
      setSuggestions(await request('/v1/weekly-plans/' + url(plan.id) + '/suggestions', {
        method: 'POST', body: { ...slot, expectedPlanRevision: plan.revision }, timeout: 180000,
      }));
    })}>Gợi ý cho bữa này</Button>}
    {suggestions && <>
      {!suggestions.candidates?.length && <Text style={s.muted}>Chưa có gợi ý phù hợp cho bữa này.</Text>}
      {suggestions.candidates?.map((dish) => <Row key={dish.recipeVersionId + ':' + dish.portions} title={dish.title}
        detail={numberLabel(dish.portions) + ' phần · ' + numberLabel(dish.nutrients.energyKcal) + ' kcal'}
        onPress={action.busy ? undefined : () => select(dish, suggestions.sourceToken)} />)}
    </>}
    <Search label="Tìm công thức đã công bố" value={query} onChange={setQuery} />
    <ResourceState resource={options} />
    {options.data?.items?.map((item) => <Row key={item.recipeVersionId} title={item.title}
      onPress={action.busy ? undefined : () => select(item)} />)}
    {choice && <>
      <Field label={'Số phần · ' + choice.title} value={portions} onChangeText={(value) => {
        setPortions(value);
        setKey(Crypto.randomUUID());
      }} keyboardType="decimal-pad" editable={!action.busy} />
      <Button disabled={action.busy || !(amount(portions) > 0)} onPress={() => action.run(async () => {
        const serving = { recipeVersionId: choice.recipeVersionId, portions: decimal(portions) };
        const dish = { date, mealType: type, ...serving };
        const sourceToken = Number(portions.replace(',', '.')) === Number(choice.portions) ? choice.sourceToken : undefined;
        if (item) {
          await request('/v1/plan-items/' + url(item.id), {
            method: 'PATCH', body: { ...serving, expectedPlanRevision: plan.revision, sourceToken },
          });
        } else {
          await request(plan ? '/v1/weekly-plans/' + url(plan.id) + '/items' : '/v1/weekly-plans', { method: 'POST', body: plan
            ? { ...dish, expectedPlanRevision: plan.revision, requestId: key, sourceToken }
            : { weekStart: week, items: [dish], requestId: key } });
        }
        await saved();
      })}>{item ? 'Lưu món thay thế' : 'Thêm món'}</Button>
    </>}
    <Notice value={action.notice} />
    <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
  </Card>;
}

function PlanItem({ request, plan, item, back, saved, openDiary, replace }) {
  const [portions, setPortions] = useState(String(item.portions));
  const [draft, setDraft] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [key] = useState(Crypto.randomUUID);
  const action = useAction();
  const path = '/v1/plan-items/' + url(item.id);
  return <Card title={item.title}>
    <Text style={s.muted}>{dateLabel(item.date)} · {mealLabel(item.mealType)}</Text>
    {draft && <Text style={s.muted}>Bản nháp nhật ký · {draft.title}</Text>}
    <Field label="Số phần" value={portions} onChangeText={setPortions} keyboardType="decimal-pad" editable={!action.busy && !item.logged} />
    <Notice value={action.notice} />
    <View style={s.actions}>
      {!item.logged && !draft && <>
        <Button disabled={action.busy} onPress={() => action.run(async () => {
          const { draftId } = await request(path + '/meal-draft', {
            method: 'POST', body: { expectedPlanRevision: plan.revision, requestId: key },
          });
          setDraft(await request('/v1/nutrition-plan-drafts/' + url(draftId)));
        })}>Chuẩn bị ghi bữa</Button>
        <Button kind="secondary" disabled={action.busy} onPress={replace}>Đổi món hoặc xem gợi ý</Button>
        <Button kind="secondary" disabled={action.busy || !(amount(portions) > 0)} onPress={() => action.run(async () => {
          await request(path, { method: 'PATCH', body: { expectedPlanRevision: plan.revision, recipeVersionId: item.recipeVersionId, portions: decimal(portions) } });
          await saved();
        })}>Lưu khẩu phần</Button>
        <Button kind={deleting ? 'destructive' : 'secondary'} disabled={action.busy} onPress={() => {
          if (!deleting) { setDeleting(true); return; }
          action.run(async () => {
            await request(path + '?expectedPlanRevision=' + plan.revision, { method: 'DELETE' });
            await saved();
          });
        }}>{deleting ? 'Xác nhận bỏ món' : 'Bỏ món'}</Button>
      </>}
      {draft && !draft.confirmed && <Button disabled={action.busy || !(amount(portions) > 0)} onPress={() => action.run(async () => {
        await request('/v1/nutrition-plan-drafts/' + url(draft.id) + '/confirm', { method: 'POST', body: { portions: decimal(portions) } });
        openDiary(item.date);
      })}>Xác nhận ghi bữa</Button>}
      {(item.logged || draft?.confirmed) && <Button onPress={() => openDiary(item.date)}>Xem bữa đã ghi</Button>}
      <Button kind="secondary" disabled={action.busy} onPress={back}>Quay lại</Button>
    </View>
  </Card>;
}

export function PlanningPanel({ request, openDiary }) {
  const [week, setWeek] = useState(() => monday(today()));
  const [view, setView] = useState('plan');
  const [item, setItem] = useState(null);
  const [preview, setPreview] = useState(null);
  const [key, setKey] = useState(Crypto.randomUUID);
  const planData = useResource(request, '/v1/weekly-plans?week=' + week);
  const plan = planData.data?.plan;
  const action = useAction();
  const back = () => setView('plan');
  async function saved() {
    await planData.reload();
    setPreview(null);
    back();
  }
  if (view === 'shopping') return <Shopping request={request} plan={plan} back={back} />;
  if (view === 'recipes') return <Recipes request={request} back={back} />;
  if (view === 'add') return <PickRecipe request={request} plan={plan} week={week} back={back} saved={saved} />;
  if (view === 'replace') return <PickRecipe request={request} plan={plan} week={week} item={item}
    back={() => setView('item')} saved={saved} />;
  if (view === 'item') return <PlanItem key={item.id} request={request} plan={plan} item={item} back={back}
    saved={saved} openDiary={openDiary} replace={() => setView('replace')} />;
  return <>
    <Heading title="Kế hoạch" />
    <DateBar day={week} onChange={(next) => { setWeek(next); setPreview(null); action.setNotice(null); }} weekly />
    <Card title="Thực đơn tuần" accent>
      <ResourceState resource={planData} ignoreStatus={404} />
      <Notice value={action.notice} />
      {!plan && !planData.loading && <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(async () => {
        setPreview(await request('/v1/weekly-plan-previews', { method: 'POST', body: { weekStart: week }, timeout: 180000 }));
        setKey(Crypto.randomUUID());
      })}>Gợi ý thực đơn tuần</Button>}
      <View style={s.actions}>
        <Button kind="secondary" disabled={planData.loading} onPress={() => setView('add')}>Chọn món</Button>
        <Button kind="secondary" onPress={() => setView('recipes')}>Công thức</Button>
        {plan && <Button kind="secondary" onPress={() => setView('shopping')}>Mua sắm</Button>}
      </View>
      {preview && <View style={s.form}>
        <Text style={s.sectionTitle}>Xem trước gợi ý</Text>
        {preview.ai?.status === 'UNAVAILABLE' && <Text style={s.muted}>Gemini đang không khả dụng. Các món hiển thị được chọn theo quy tắc.</Text>}
        {!preview.items?.length && <Text style={s.muted}>Chưa có món phù hợp với ràng buộc hiện tại.</Text>}
        {preview.items?.map((dish, index) => <Row key={dish.date + ':' + dish.mealType + ':' + index}
          title={dish.title ?? 'Món gợi ý'} detail={dateLabel(dish.date) + ' · ' + mealLabel(dish.mealType) + ' · ' + numberLabel(dish.portions) + ' phần' +
            (dish.reason ? '\n' + dish.reason : '')} />)}
        {!!preview.items?.length && <Button disabled={action.busy} onPress={() => action.run(async () => {
          await request('/v1/weekly-plans', { method: 'POST', body: { weekStart: week, items: preview.items.map(dishInput), sourceToken: preview.sourceToken, requestId: key } });
          await saved();
        })}>Lưu thực đơn gợi ý</Button>}
      </View>}
    </Card>
    {planData.data?.days?.map((day) => {
      const entries = planData.data.items.filter((entry) => entry.date === day.date);
      return <Card key={day.date} title={dateLabel(day.date)}>
        <Text style={s.muted}>Dự kiến {numberLabel(day.planned?.energyKcal)} kcal · Đã ghi {numberLabel(day.actualKcal)} kcal</Text>
        {entries.map((entry) => <Row key={entry.id} title={entry.title}
          detail={mealLabel(entry.mealType) + ' · ' + numberLabel(entry.portions) + ' phần' + (entry.logged ? ' · Đã ghi' : '')}
          onPress={() => { setItem(entry); setView('item'); }} />)}
      </Card>;
    })}
  </>;
}
