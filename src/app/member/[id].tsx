import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { act, errorText, eventBookings, getEvent, setCaptain } from '../../api';
import { STAGES, type Action } from '../../booking';
import { LABEL } from '../../LivePass';
import { color, font } from '../../theme';
import { useDemoAdvance } from '../../useDemoAdvance';
import { useQuery } from '../../useQuery';
import { Async, Button, Empty, FormError, H1, H2, P, Row, Screen, clock, fee } from '../../ui';

export default function MemberDetails() {
  const { id, event: eventId } = useLocalSearchParams<{ id: string; event: string }>();
  const q = useQuery(async () => ({ event: await getEvent(eventId), m: (await eventBookings(eventId)).find((x) => x.booking.id === id) }), [id, eventId]);
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [confirmDecline, setConfirmDecline] = useState(false);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(undefined);
    try {
      await fn();
      setConfirmDecline(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };
  const doAct = (action: Action) => run(action, () => act(id, action));

  return (
    <Async q={q}>
      {({ event, m }) =>
        !m ? (
          <Empty title="Member not found" action={<Button title="Back to members" onPress={() => router.back()} />} />
        ) : (
          <Screen>
            <Stack.Screen options={{ title: m.profile.name }} />
            <Text style={styles.stage}>{LABEL[m.booking.stage]}{m.isCaptain ? ' · Captain' : ''}</Text>
            <H1>{m.profile.name}</H1>
            <P muted>{m.booking.code} · {event.title}</P>

            <View style={styles.box}>
              {!!m.email && <Line label="Email" value={m.email} />}
              <Line label="Phone" value={m.profile.phone} />
              <Line label="City" value={m.profile.city} />
              <Line label="Emergency" value={`${m.profile.emergencyName}, ${m.profile.emergencyPhone}`} />
            </View>

            <H2>Timeline</H2>
            <View style={styles.timeline}>
              {[...STAGES, 'declined' as const, 'cancelled' as const].filter((s) => m.booking.reachedAt[s]).map((s) => (
                <Row key={s} style={styles.timeRow}>
                  <P>{LABEL[s]}</P>
                  <P muted>{new Date(m.booking.reachedAt[s]!).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}, {clock(m.booking.reachedAt[s]!)}</P>
                </Row>
              ))}
            </View>

            <FormError message={error} />
            {m.booking.stage === 'applied' && <Button title="Verify member" onPress={() => doAct('verify')} busy={busy === 'verify'} />}
            {m.booking.stage === 'verified' && (event.isDemo && m.isDemo
              ? <SampleMemberPays bookingId={m.booking.id} reached={m.booking.reachedAt.verified ?? 0} />
              : <P muted>Waiting for the member to pay {fee(event.fee)}.</P>)}
            {m.booking.stage === 'paid' && (
              <View>
                <P muted>The member made a demo payment of {fee(event.fee)}. Confirm it to give them their QR.</P>
                <Button style={styles.gap} title="Confirm payment" onPress={() => doAct('confirm')} busy={busy === 'confirm'} />
              </View>
            )}
            {m.booking.stage === 'confirmed' && (
              <Button
                kind={m.isCaptain ? 'secondary' : 'primary'}
                title={m.isCaptain ? 'Remove as captain' : 'Make captain'}
                onPress={() => run('captain', () => setCaptain(eventId, m.booking.userId, !m.isCaptain))}
                busy={busy === 'captain'}
              />
            )}
            {(m.booking.stage === 'applied' || m.booking.stage === 'verified') && (
              <View style={styles.gap}>
                {confirmDecline ? (
                  <View>
                    <P>Decline {m.profile.name.split(' ')[0]}? This cannot be undone.</P>
                    <Row style={styles.gap}>
                      <Button kind="secondary" title="Keep" onPress={() => setConfirmDecline(false)} style={styles.flex} />
                      <Button title="Yes, decline" onPress={() => doAct('decline')} busy={busy === 'decline'} style={styles.flex} />
                    </Row>
                  </View>
                ) : (
                  <Button kind="secondary" title="Decline" onPress={() => setConfirmDecline(true)} />
                )}
              </View>
            )}
          </Screen>
        )
      }
    </Async>
  );
}

/** On a practice event, a sample member pays by themselves about 4 seconds after being verified. */
function SampleMemberPays({ bookingId, reached }: { bookingId: string; reached: number }) {
  useDemoAdvance(bookingId, reached, true);
  return <P muted>Sample member: they pay by themselves in a few seconds.</P>;
}

const Line = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.line}>
    <Text style={styles.lineLabel}>{label}</Text>
    <Text style={styles.lineValue} selectable>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  stage: { fontFamily: font.medium, fontSize: 13, color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 6 },
  box: { marginTop: 16, marginBottom: 24, backgroundColor: color.paper, borderRadius: 16, borderWidth: 1, borderColor: color.line, paddingHorizontal: 14 },
  line: { paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line },
  lineLabel: { fontFamily: font.body, fontSize: 13, color: color.muted },
  lineValue: { fontFamily: font.medium, fontSize: 16, color: color.ink, marginTop: 2 },
  timeline: { marginTop: 8, marginBottom: 24 },
  timeRow: { paddingVertical: 4 },
  gap: { marginTop: 12 },
  flex: { flex: 1 },
});
