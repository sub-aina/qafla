import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { applyTo, errorText, getEvent, getProfile, getSession, myBookingFor } from '../../api';
import { isActive } from '../../booking';
import { LABEL } from '../../LivePass';
import { profileComplete, type PublicEvent } from '../../server';
import { color, font } from '../../theme';
import { useQuery } from '../../useQuery';
import { Async, Button, FormError, H1, P, SampleTag, Screen, fee, seatsOf, when } from '../../ui';

export default function EventDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(async () => {
    const [event, booking, profile, me] = await Promise.all([getEvent(id), myBookingFor(id), getProfile(), getSession()]);
    return { event, booking, ready: profileComplete(profile ?? undefined), mine: event.organizerId === me };
  }, [id]);

  return (
    <Async q={q}>
      {(d) => (
        <Screen footer={<MainButton {...d} />}>
          <Stack.Screen options={{ title: d.event.title }} />
          <Details e={d.event} />
        </Screen>
      )}
    </Async>
  );
}

function Details({ e }: { e: PublicEvent }) {
  const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <View>
      <View style={styles.top}>
        <Text style={styles.category}>{e.category}</Text>
        {e.isDemo && <SampleTag />}
      </View>
      <H1>{e.title}</H1>
      <View style={styles.facts}>
        <Fact label="When" value={when(e.startsAt)} />
        <Fact label="Where" value={e.place} />
        <Fact label="Fee" value={fee(e.fee)} />
        <Fact label="Seats" value={seatsOf(e)} />
        <Fact label="Organizer" value={e.organizerName} />
      </View>
      <P>{e.description}</P>
      {lines(e.schedule).length > 0 && (
        <Section title="Schedule">
          {lines(e.schedule).map((l, i) => <P key={i}>{l}</P>)}
        </Section>
      )}
      {lines(e.included).length > 0 && (
        <Section title="What’s included">
          {lines(e.included).map((l, i) => <P key={i}>• {l}</P>)}
        </Section>
      )}
    </View>
  );
}

function MainButton({ event, booking, ready, mine }: { event: PublicEvent; booking: Awaited<ReturnType<typeof myBookingFor>>; ready: boolean; mine: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [now] = useState(Date.now);
  const started = event.startsAt <= now;

  if (mine) return <Button title="Open member board" onPress={() => router.push(`/board/${event.id}`)} />;
  if (booking && isActive(booking.stage))
    return <Button title={`View your pass · ${LABEL[booking.stage]}`} onPress={() => router.push(`/booking/${booking.id}`)} />;

  const ended = booking ? <P muted>Your last booking was {booking.stage}.</P> : null;
  if (started) return <View>{ended}<Button title="This event has started" disabled onPress={() => {}} /></View>;
  if (event.seatsLeft === 0) return <View>{ended}<Button title="Full" disabled onPress={() => {}} /></View>;
  if (!ready) return <Button title="Finish your profile to apply" onPress={() => router.push(`/profile?next=/event/${event.id}`)} />;

  const apply = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const b = await applyTo(event.id);
      router.push(`/booking/${b.id}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View>
      <FormError message={error} />
      {ended}
      <Button title={`Apply · ${fee(event.fee)} after approval`} onPress={apply} busy={busy} />
    </View>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.fact}>
    <Text style={styles.factLabel}>{label}</Text>
    <Text style={styles.factValue}>{value}</Text>
  </View>
);
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <View style={styles.section}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    {children}
  </View>
);

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  category: { fontFamily: font.medium, fontSize: 13, color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  facts: { marginTop: 16, marginBottom: 20, borderTopWidth: 1, borderColor: color.line },
  fact: { flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line, gap: 12 },
  factLabel: { fontFamily: font.body, fontSize: 15, color: color.muted, width: 88 },
  factValue: { fontFamily: font.medium, fontSize: 15, color: color.ink, flex: 1 },
  section: { marginTop: 24 },
  sectionTitle: { fontFamily: font.medium, fontSize: 17, color: color.ink, marginBottom: 6 },
});
