import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { eventBookings, getEvent } from '../../api';
import { STAGES, type Status } from '../../booking';
import { LABEL } from '../../LivePass';
import type { Applicant } from '../../server';
import { color, font } from '../../theme';
import { useQuery } from '../../useQuery';
import { Async, Button, Card, Empty, H1, P, Row, Screen, seatsOf, when } from '../../ui';

const GROUPS: { title: string; stages: Status[] }[] = [
  ...STAGES.map((s) => ({ title: LABEL[s], stages: [s] as Status[] })),
  { title: 'Declined or cancelled', stages: ['declined', 'cancelled'] },
];

export default function Board() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(async () => ({ event: await getEvent(id), members: await eventBookings(id) }), [id]);

  return (
    <Async q={q}>
      {({ event, members }) => (
        <Screen onRefresh={q.reload}>
          <Stack.Screen options={{ title: 'Members' }} />
          <H1>{event.title}</H1>
          <P muted>{when(event.startsAt)} · {seatsOf(event)}</P>
          <Row style={styles.actions}>
            <Button kind="secondary" title="Edit event" onPress={() => router.push(`/edit-event?id=${id}`)} style={styles.flex} />
            <Button kind="secondary" title="Roll call" onPress={() => router.push(`/rollcall/${id}`)} style={styles.flex} />
          </Row>
          <View style={styles.counts} accessibilityLabel={STAGES.map((s) => `${LABEL[s]} ${members.filter((m) => m.booking.stage === s).length}`).join(', ')}>
            {STAGES.map((s) => (
              <View key={s} style={styles.count}>
                <Text style={styles.countNum}>{members.filter((m) => m.booking.stage === s).length}</Text>
                <Text style={styles.countLabel}>{LABEL[s]}</Text>
              </View>
            ))}
          </View>
          {members.length === 0 ? (
            <Empty title="No one has applied yet" body="Share the event. Applications show up here as they come in." />
          ) : (
            GROUPS.map((g) => {
              const list = members.filter((m) => g.stages.includes(m.booking.stage));
              if (!list.length) return null;
              return (
                <View key={g.title} style={styles.group}>
                  <Text style={styles.groupTitle} accessibilityRole="header">{g.title} · {list.length}</Text>
                  {list.map((m) => <Member key={m.booking.id} m={m} eventId={id} />)}
                </View>
              );
            })
          )}
        </Screen>
      )}
    </Async>
  );
}

function Member({ m, eventId }: { m: Applicant; eventId: string }) {
  const todo = m.booking.stage === 'applied' ? 'Needs review' : m.booking.stage === 'paid' ? 'Check payment' : '';
  return (
    <Card onPress={() => router.push(`/member/${m.booking.id}?event=${eventId}`)} label={`${m.profile.name}, ${LABEL[m.booking.stage]}${todo ? `, ${todo}` : ''}`}>
      <Row>
        <Text style={styles.name} numberOfLines={1}>{m.profile.name}{m.isCaptain ? ' · Captain' : ''}</Text>
        {!!todo && <Text style={styles.todo}>{todo}</Text>}
      </Row>
      <Text style={styles.sub}>{m.profile.city} · {m.booking.code}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  actions: { marginTop: 16 },
  counts: { flexDirection: 'row', marginTop: 20, marginBottom: 8, borderWidth: 1, borderColor: color.line, borderRadius: 16, backgroundColor: color.paper },
  count: { flex: 1, alignItems: 'center', paddingVertical: 12 },
  countNum: { fontFamily: font.display, fontSize: 24, color: color.ink },
  countLabel: { fontFamily: font.body, fontSize: 13, color: color.muted },
  group: { marginTop: 20 },
  groupTitle: { fontFamily: font.medium, fontSize: 16, color: color.ink, marginBottom: 10 },
  name: { fontFamily: font.medium, fontSize: 17, color: color.ink, flex: 1 },
  todo: { fontFamily: font.medium, fontSize: 13, color: color.ink, backgroundColor: color.paid, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden' },
  sub: { fontFamily: font.body, fontSize: 15, color: color.muted, marginTop: 4 },
});
