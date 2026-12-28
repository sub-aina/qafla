import { router, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { errorText, getProfile, logOut, myEmail, saveProfile, unsyncedScans } from '../../api';
import { profileComplete, validateProfile, type Errors, type ProfileInput } from '../../server';
import { useQuery } from '../../useQuery';
import { Async, Button, Field, FormError, H2, P, Row, Screen } from '../../ui';

const BLANK: ProfileInput = { name: '', phone: '', city: '', emergencyName: '', emergencyPhone: '' };

export default function Profile() {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const q = useQuery(async () => ({ profile: await getProfile(), email: await myEmail() }), []);
  return (
    <Screen>
      <Async q={q}>{(d) => <Form initial={d.profile ?? BLANK} email={d.email} next={next} isNew={!profileComplete(d.profile ?? undefined)} />}</Async>
    </Screen>
  );
}

function Form({ initial, email, next, isNew }: { initial: ProfileInput; email: string; next?: string; isNew: boolean }) {
  const [p, setP] = useState(initial);
  const [errors, setErrors] = useState<Errors<keyof ProfileInput>>({});
  const [form, setForm] = useState<string>();
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const set = (k: keyof ProfileInput) => (v: string) => {
    setP((x) => ({ ...x, [k]: v }));
    setSaved(false);
  };
  const save = async () => {
    const e = validateProfile(p);
    setErrors(e);
    setForm(undefined);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      await saveProfile(p);
      setSaved(true);
      if (next) router.replace(next as Href);
    } catch (err) {
      setForm(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      {(isNew || next) && (
        <View style={{ marginBottom: 20 }}>
          <H2>Finish your profile to book</H2>
          <P muted>Organizers see these details only when you apply to their event.</P>
        </View>
      )}
      <FormError message={form} />
      <Field label="Full name" value={p.name} onChangeText={set('name')} error={errors.name} autoComplete="name" textContentType="name" />
      <Field label="Phone" value={p.phone} onChangeText={set('phone')} error={errors.phone} keyboardType="phone-pad" autoComplete="tel" inputMode="tel" />
      <Field label="City" value={p.city} onChangeText={set('city')} error={errors.city} autoComplete="postal-address-locality" />
      <H2>Emergency contact</H2>
      <View style={{ height: 12 }} />
      <Field label="Their name" value={p.emergencyName} onChangeText={set('emergencyName')} error={errors.emergencyName} />
      <Field label="Their phone" value={p.emergencyPhone} onChangeText={set('emergencyPhone')} error={errors.emergencyPhone} keyboardType="phone-pad" inputMode="tel" />
      <Button title={next ? 'Save and continue' : 'Save profile'} onPress={save} busy={busy} />
      {saved && !next && <View style={{ marginTop: 10 }}><P muted>Saved.</P></View>}

      <View style={{ marginTop: 40 }}>
        <P muted>Logged in as {email}</P>
        <LogOut />
      </View>
    </View>
  );
}

/** Logging out clears saved rosters and unsynced scans, so warn first if any scans have not reached the server. */
function LogOut() {
  const [pending, setPending] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const out = async (force: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      const n = force ? 0 : await unsyncedScans();
      if (n > 0) return setPending(n);
      await logOut();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ marginTop: 12 }}>
      <FormError message={error} />
      {pending > 0 ? (
        <View>
          <P>{pending} {pending === 1 ? 'scan has' : 'scans have'} not synced yet. Logging out deletes {pending === 1 ? 'it' : 'them'} from this phone. Open roll call with internet first to sync.</P>
          <Row style={{ marginTop: 12 }}>
            <Button kind="secondary" title="Stay" onPress={() => setPending(0)} style={{ flex: 1 }} />
            <Button title="Log out anyway" onPress={() => out(true)} busy={busy} style={{ flex: 1 }} />
          </Row>
        </View>
      ) : (
        <Button kind="secondary" title="Log out" onPress={() => out(false)} busy={busy} />
      )}
    </View>
  );
}
