import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { errorText, getEvent, saveEvent } from '../api';
import { CATEGORIES, parseEvent, type EventForm, type EventRow, type Errors } from '../server';
import { useQuery } from '../useQuery';
import { Async, Button, Chip, Field, FormError, Screen, styles as ui } from '../ui';

const pad = (n: number) => String(n).padStart(2, '0');
function toForm(e?: EventRow): EventForm {
  if (!e) return { title: '', category: '', description: '', date: '', time: '', place: '', fee: '', capacity: '', schedule: '', included: '' };
  const d = new Date(e.startsAt);
  return {
    title: e.title, category: e.category, description: e.description,
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
    place: e.place, fee: String(e.fee), capacity: String(e.capacity), schedule: e.schedule, included: e.included,
  };
}

export default function EditEvent() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const q = useQuery(async () => (id ? getEvent(id) : null), [id]);
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Edit event' : 'New event' }} />
      <Async q={q}>{(e) => <Form id={id} initial={toForm(e ?? undefined)} />}</Async>
    </>
  );
}

function Form({ id, initial }: { id?: string; initial: EventForm }) {
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Errors<keyof EventForm>>({});
  const [form, setForm] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = (k: keyof EventForm) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    const { value, errors: e } = parseEvent(f, Date.now());
    setErrors(e);
    setForm(Object.keys(e).length ? 'Fix the fields marked below.' : undefined);
    if (!value) return;
    setBusy(true);
    try {
      const saved = await saveEvent(value, id);
      if (id) router.back();
      else router.replace(`/board/${saved.id}`);
    } catch (err) {
      setForm(errorText(err));
      setBusy(false);
    }
  };

  return (
    <Screen footer={<Button title={id ? 'Save changes' : 'Create event'} onPress={save} busy={busy} />}>
      <FormError message={form} />
      <Field label="Title" value={f.title} onChangeText={set('title')} error={errors.title} placeholder="e.g. Night Sky Camp" />
      <View style={ui.field}>
        <Text style={ui.label}>Category</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          {CATEGORIES.map((c) => <Chip key={c} label={c[0].toUpperCase() + c.slice(1)} selected={f.category === c} onPress={() => set('category')(c)} />)}
        </View>
        {errors.category && <Text style={ui.error}>{errors.category}</Text>}
      </View>
      <Field label="Description" value={f.description} onChangeText={set('description')} error={errors.description} multiline />
      <Field label="Date" value={f.date} onChangeText={set('date')} error={errors.date} hint="Like 2027-01-16" placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
      <Field label="Start time" value={f.time} onChangeText={set('time')} error={errors.time} hint="24-hour, like 16:00" placeholder="HH:MM" keyboardType="numbers-and-punctuation" />
      <Field label="Place" value={f.place} onChangeText={set('place')} error={errors.place} placeholder="e.g. Khanpur Lake" />
      <Field label="Fee in rupees" value={f.fee} onChangeText={set('fee')} error={errors.fee} hint="0 if free" keyboardType="number-pad" inputMode="numeric" />
      <Field label="Seats" value={f.capacity} onChangeText={set('capacity')} error={errors.capacity} keyboardType="number-pad" inputMode="numeric" />
      <Field label="Schedule" value={f.schedule} onChangeText={set('schedule')} hint="One line per item. Optional." multiline />
      <Field label="What’s included" value={f.included} onChangeText={set('included')} hint="One line per item. Optional." multiline />
    </Screen>
  );
}
