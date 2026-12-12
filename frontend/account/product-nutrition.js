import React, { useState } from 'react';
import { Image, Text, View } from 'react-native';
import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { isWeb } from './api';
import { Button, Field, Notice } from './components';
import { Choices } from './profile-ui';
import { Card, DateBar, Heading, Metrics, ResourceState, Row, Search, amount, meals, numberLabel, productStyles as p, useAction, useResource } from './product-ui';
import { styles as s } from './styles';
import { today } from './workspace-fields';

function foodOptions(items) {
  return (items ?? []).slice(0, 15);
}

function FoodSearch({ request, onSelect, recognition = false }) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const endpoint = recognition ? '/meal-analyses/draft-foods/search' : '/foods';
  const foods = useResource(request, query ? endpoint + '?q=' + encodeURIComponent(query) : null);
  return <>
    <Search label="Tên thực phẩm" value={query} onChange={(value) => { setQuery(value); setSelected(null); }} />
    <ResourceState resource={foods} />
    {foods.data && foodOptions(foods.data.data).map((food) => <Row key={food.id} title={food.name}
      detail={numberLabel(food.calories) + ' kcal/100 g'} onPress={() => recognition ? onSelect(food) : setSelected(food)} />)}
    {foods.data && !foods.data.data?.length && <Text style={s.muted}>Không tìm thấy thực phẩm.</Text>}
    {selected && <View style={s.form}>
      <Text style={s.sectionTitle}>{selected.name}</Text>
      <Metrics values={[
        ['kcal/100 g', numberLabel(selected.calories)], ['Đạm (g/100 g)', numberLabel(selected.protein)],
        ['Carb (g/100 g)', numberLabel(selected.carbs)], ['Béo (g/100 g)', numberLabel(selected.fat)],
      ]} />
      {[{ name: '100 g', grams: 100 }, ...(selected.servings ?? [])].map((serving, index) => <Row key={index}
        title={serving.name} detail={numberLabel(serving.grams) + ' g'} onPress={() => {
          onSelect(selected, serving.grams);
          setSelected(null);
        }} />)}
    </View>}
  </>;
}

function ChooseMeal({ value, onChange, disabled }) {
  return <Choices label="Loại bữa" choices={meals} selected={[value]} onChange={onChange} disabled={disabled} />;
}

function EditMeal({ request, day, entry, close, saved }) {
  const [name, setName] = useState(entry?.name ?? entry?.mealName ?? '');
  const [type, setType] = useState(() => Object.keys(meals).find((key) => meals[key] === entry?.mealType || key === entry?.mealType) ?? 'SNACK');
  const [items, setItems] = useState(() => (entry?.items ?? []).map((item) => ({ ...item, key: Crypto.randomUUID(), grams: String(item.grams) })));
  const [key] = useState(Crypto.randomUUID);
  const action = useAction();
  const update = (index, changes) => setItems((current) => current.map((item, i) => i === index ? { ...item, ...changes } : item));
  async function save() {
    if (!name.trim() || !items.length || !items.every((item) => amount(item.grams) > 0)) throw new Error('Nhập tên bữa và khối lượng cho mỗi món.');
    await request(entry ? '/diary/meals/' + encodeURIComponent(entry.id) : '/diary/meals', {
      method: entry ? 'PATCH' : 'POST',
      body: { mealName: name.trim(), mealType: meals[type], date: day, source: entry?.source ?? 'manual',
        idempotencyKey: key, items: items.map((item) => ({ itemId: item.id, foodId: item.foodId, grams: amount(item.grams) })),
        ...(entry ? { expectedVersion: entry.version } : {}) },
    });
    await saved();
  }
  return <Card title={entry ? 'Chỉnh bữa ăn' : 'Thêm bữa ăn'}>
    <Field label="Tên bữa" value={name} onChangeText={setName} maxLength={100} />
    <ChooseMeal value={type} onChange={setType} disabled={action.busy} />
    <FoodSearch request={request} onSelect={(food, grams) => {
      setItems((current) => [...current, { key: Crypto.randomUUID(), foodId: food.id, name: food.name, grams: String(grams) }]);
      if (!name) setName(food.name);
    }} />
    {items.map((item, index) => <View key={item.key} style={s.form}>
      <Field label={item.name + ' (g)'} value={item.grams} onChangeText={(grams) => update(index, { grams })} keyboardType="decimal-pad" />
      <Button kind="secondary" disabled={action.busy} onPress={() => setItems((current) => current.filter((_, i) => i !== index))}>Bỏ món</Button>
    </View>)}
    <Notice value={action.notice} />
    <View style={s.actions}>
      <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(save)}>Lưu bữa</Button>
      <Button kind="secondary" disabled={action.busy} onPress={close}>Quay lại</Button>
    </View>
  </Card>;
}

function ManualFood({ request, onSaved, close }) {
  const [fields, setFields] = useState({ name: '', calories: '', protein: '', carbs: '', fat: '' });
  const action = useAction();
  const labels = { name: 'Tên thực phẩm', calories: 'Kcal', protein: 'Đạm (g)', carbs: 'Carb (g)', fat: 'Chất béo (g)' };
  async function save() {
    const { name, ...other } = fields;
    const numbers = Object.fromEntries(Object.entries(other).map(([key, value]) => [key, amount(value)]));
    if (name.trim().length < 2 || Object.values(numbers).some((value) => !Number.isFinite(value))) throw new Error('Nhập tên và đủ số liệu dinh dưỡng.');
    const { data } = await request('/foods/manual', { method: 'POST', body: { name: name.trim(), ...numbers } });
    onSaved(data.name);
  }
  return <Card title="Thêm thực phẩm riêng">
    <Text style={s.muted}>Nhập giá trị dinh dưỡng cho 100 g.</Text>
    {Object.entries(labels).map(([key, label]) => <Field key={key} label={label} value={fields[key]}
      onChangeText={(value) => setFields((current) => ({ ...current, [key]: value }))} keyboardType={key === 'name' ? 'default' : 'decimal-pad'} />)}
    <Notice value={action.notice} />
    <View style={s.actions}>
      <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(save)}>Lưu thực phẩm</Button>
      <Button kind="secondary" disabled={action.busy} onPress={close}>Quay lại</Button>
    </View>
  </Card>;
}

function RecognizeMeal({ request, day, close, saved }) {
  const [description, setDescription] = useState('');
  const [image, setImage] = useState(null);
  const [draft, setDraft] = useState(null);
  const [items, setItems] = useState([]);
  const [selecting, setSelecting] = useState(null);
  const [type, setType] = useState('LUNCH');
  const action = useAction();
  const setResult = (result) => {
    setDraft(result);
    setItems(result.items.map((item) => ({ ...item, grams: String(item.grams) })));
  };
  const change = (id, changes) => setItems((current) => current.map((item) => item.id === id ? { ...item, ...changes } : item));

  async function pick(camera) {
    if (camera) {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) throw new Error('Cấp quyền camera để chụp ảnh món ăn.');
    }
    const options = { mediaTypes: ['images'], quality: 0.75, exif: false };
    const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled) return;
    const item = result.assets[0];
    const mime = item.mimeType || item.file?.type || 'image/jpeg';
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new Error('Chọn ảnh JPG, PNG hoặc WebP.');
    if ((item.fileSize ?? item.file?.size ?? 0) > 8 * 1024 * 1024) throw new Error('Ảnh tối đa 8 MB.');
    setImage({ ...item, mime });
    setDraft(null);
    setItems([]);
  }

  async function analyze() {
    const form = new FormData();
    if (image) {
      const extension = image.mime.split('/')[1];
      const name = 'meal.' + extension;
      if (isWeb) {
        if (!image.file) throw new Error('Vui lòng chọn lại ảnh.');
        form.append('image', image.file, name);
      } else {
        form.append('image', { uri: image.uri, type: image.mime, name });
      }
    }
    form.append('description', description.trim());
    const { data } = await request('/meal-analyses', { method: 'POST', body: form, timeout: 120000 });
    setResult(data.draft);
  }

  async function approve() {
    if (!items.length || items.some((item) => !item.foodId || !(amount(item.grams) > 0))) {
      throw new Error('Đối chiếu món và nhập khối lượng trước khi duyệt.');
    }
    const path = '/meal-analyses/drafts/' + encodeURIComponent(draft.id);
    let confirmed = draft;
    if (draft.status !== 'confirmed') {
      await request(path, { method: 'PATCH', body: {
        items: items.map(({ id, name, grams, foodId }) => ({ id, name, grams: amount(grams), foodId })),
      } });
      try {
        ({ data: confirmed } = await request(path + '/confirm', { method: 'POST' }));
      } catch (error) {
        const { data } = await request('/meal-analyses/' + encodeURIComponent(draft.analysisId));
        if (data.draft?.status !== 'confirmed') throw error;
        confirmed = data.draft;
      }
      setResult(confirmed);
    }
    await request('/diary/meals', { method: 'POST', body: {
      mealName: confirmed.mealName, mealType: meals[type], date: day, source: 'ai', idempotencyKey: confirmed.id,
      items: confirmed.items.map(({ foodId, grams }) => ({ foodId, grams })),
    } });
    await saved();
  }

  return <Card title="Nhận diện món ăn bằng Gemini">
    {!draft && <>
      <View style={s.actions}>
        {!isWeb && <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => pick(true))}>Chụp ảnh</Button>}
        <Button kind="secondary" disabled={action.busy} onPress={() => action.run(() => pick(false))}>Chọn ảnh</Button>
      </View>
      {image && <Image accessibilityLabel="Ảnh món ăn đã chọn" source={{ uri: image.uri }} style={p.image} resizeMode="cover" />}
      <Field label="Mô tả món ăn" value={description} onChangeText={setDescription} multiline maxLength={500} editable={!action.busy} />
      <Button pending={action.busy} disabled={action.busy || (!image && !description.trim())} onPress={() => action.run(analyze)}>Phân tích</Button>
    </>}
    {draft && <>
      <Text style={s.fieldLabel}>{draft.mealName}</Text>
      <Text style={s.muted}>{draft.note || 'Kiểm tra thực phẩm và khẩu phần ước tính trước khi ghi nhật ký.'}</Text>
      <ChooseMeal value={type} onChange={setType} disabled={action.busy || draft.status === 'confirmed'} />
      {items.map((item) => <View key={item.id} style={s.form}>
        <Field label={item.name + ' (g)'} value={item.grams} onChangeText={(grams) => change(item.id, { grams })}
          keyboardType="decimal-pad" editable={!action.busy && draft.status !== 'confirmed'} />
        <Text style={s.muted}>{item.food?.name ?? 'Cần đối chiếu với danh mục'}</Text>
        {item.nutrition && <Text style={s.muted}>{numberLabel(item.nutrition.calories)} kcal · {numberLabel(item.nutrition.protein)} g đạm · {numberLabel(item.nutrition.carbs)} g carb · {numberLabel(item.nutrition.fat)} g béo</Text>}
        {draft.status !== 'confirmed' && <Button kind="secondary" disabled={action.busy}
          onPress={() => setSelecting(selecting === item.id ? null : item.id)}>{selecting === item.id ? 'Ẩn tìm kiếm' : 'Đối chiếu thực phẩm'}</Button>}
        {selecting === item.id && <FoodSearch request={request} recognition onSelect={(food) => {
          change(item.id, { foodId: food.id, food, nutrition: null });
          setSelecting(null);
        }} />}
      </View>)}
      <Button pending={action.busy} disabled={action.busy} onPress={() => action.run(approve)}>Duyệt và ghi nhật ký</Button>
    </>}
    <Notice value={action.notice} />
    <Button kind="secondary" disabled={action.busy} onPress={close}>Quay lại</Button>
  </Card>;
}

function Water({ request, day, entries, refresh }) {
  const [value, setValue] = useState('');
  const [deleting, setDeleting] = useState(null);
  const action = useAction();
  return <Card title="Nhật ký nước">
    <Field label="Lượng nước (ml)" value={value} onChangeText={setValue} keyboardType="number-pad" />
    <Button pending={action.busy && !deleting} disabled={action.busy || !/^\d+$/.test(value.trim()) || Number(value) <= 0}
      onPress={() => action.run(async () => {
        await request('/diary/water-entries', { method: 'POST', body: { date: day, amountMl: Number(value) } });
        setValue('');
        await refresh();
      }, 'Đã ghi nước uống.')}>Ghi nước</Button>
    {entries.map((item) => <View key={item.id}>
      <Row title={numberLabel(item.amountMl) + ' ml'} onPress={() => setDeleting(item.id === deleting ? null : item.id)} />
      {deleting === item.id && <Button kind="destructive" disabled={action.busy} onPress={() => action.run(async () => {
        await request('/diary/water-entries/' + encodeURIComponent(item.id), { method: 'DELETE' });
        setDeleting(null);
        await refresh();
      })}>Xóa lần ghi nước</Button>}
    </View>)}
    <Notice value={action.notice} />
  </Card>;
}

export function NutritionPanel({ request, initialDay }) {
  const [day, setDay] = useState(initialDay ?? today);
  const [view, setView] = useState('diary');
  const [entry, setEntry] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [notice, setNotice] = useState(null);
  const diary = useResource(request, '/diary?date=' + day);
  const action = useAction();
  const data = diary.data?.data;
  const summary = data?.summary;
  const close = () => { setView('diary'); setEntry(null); };
  async function saved() {
    await diary.reload();
    close();
    setNotice({ kind: 'success', text: 'Đã lưu bữa ăn.' });
  }
  if (view === 'edit') return <EditMeal request={request} day={day} entry={entry} saved={saved} close={close} />;
  if (view === 'ai') return <RecognizeMeal request={request} day={day} saved={saved} close={close} />;
  if (view === 'manualFood') return <ManualFood request={request} close={close} onSaved={(name) => {
    close();
    setNotice({ kind: 'success', text: 'Đã thêm ' + name + ' vào danh mục cá nhân.' });
  }} />;
  return <>
    <Heading title="Dinh dưỡng" />
    <DateBar day={day} onChange={(next) => { setDay(next); setNotice(null); setDeleting(null); }} />
    <Notice value={notice ?? action.notice} />
    <Card title="Bữa ăn trong ngày" accent>
      <Metrics values={[
        ['Năng lượng (kcal)', numberLabel(summary?.calories)], ['Đạm (g)', numberLabel(summary?.protein)],
        ['Carb (g)', numberLabel(summary?.carbs)], ['Chất béo (g)', numberLabel(summary?.fat)],
      ]} />
      <View style={s.actions}>
        <Button onPress={() => setView('edit')}>Thêm bữa</Button>
        <Button kind="secondary" onPress={() => setView('ai')}>Nhận diện ảnh</Button>
        <Button kind="secondary" onPress={() => setView('manualFood')}>Thêm thực phẩm</Button>
      </View>
      <ResourceState resource={diary} />
      {data && !data.meals?.length && <Text style={s.muted}>Chưa có bữa ăn nào.</Text>}
      {data?.meals?.map((item) => <View key={item.id} style={s.form}>
        <Row title={item.name ?? item.mealName} detail={item.mealType + ' · ' + numberLabel(item.totals?.calories) + ' kcal'}
          onPress={() => setDeleting(deleting === item.id ? null : item.id)} />
        {deleting === item.id && <View style={s.actions}>
          <Button kind="secondary" onPress={() => { setEntry(item); setView('edit'); }}>Chỉnh bữa</Button>
          <Button kind="destructive" disabled={action.busy} onPress={() => action.run(async () => {
            await request('/diary/meals/' + encodeURIComponent(item.id), { method: 'DELETE' });
            setDeleting(null);
            setNotice(null);
            await diary.reload();
          })}>Xóa bữa</Button>
        </View>}
      </View>)}
    </Card>
    <Water key={day} request={request} day={day} entries={data?.waterEntries ?? []} refresh={diary.reload} />
  </>;
}
