import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { myBookings } from '../../api';
import { isActive } from '../../booking';
import { LABEL } from '../../LivePass';
import type { MyBooking } from '../../server';
import { color, font } from '../../theme';
import { useQuery } from '../../useQuery';
import { Async, Button, Card, Empty, H2, Row, Screen, when } from '../../ui';

export default function Bookings() {
  const q = useQuery(myBookings, []);
  const [now] = useState(Date.now);
  return (
    <Screen>
      <Async q={q}>
        {(list) => {
          const active = list.filter((b) => isActive(b.stage) && b.event.startsAt > now);
          const past = list.filter((b) => !active.includes(b)).reverse();
          if (list.length === 0)
            return <Empty title="No bookings yet" body="Find an event and apply. Your pass shows up here." action={<Button title="Explore events" onPress={() => router.navigate('/')} />} />;
          return (
            <View>
              <H2>Active</H2>
              <View style={styles.gap} />
              {active.length ? active.map((b) => <Item key={b.id} b={b} />) : <Text style={styles.none}>No active bookings.</Text>}
              {past.length > 0 && (
                <>
                  <View style={styles.section} />
                  <H2>Past</H2>
                  <View style={styles.gap} />
                  {past.map((b) => <Item key={b.id} b={b} />)}
                </>
              )}
            </View>
          );
        }}
      </Async>
    </Screen>
  );
}

function Item({ b }: { b: MyBooking }) {
  const strong = b.stage === 'confirmed';
  return (
    <Card onPress={() => router.push(`/booking/${b.id}`)} label={`${b.event.title}, ${LABEL[b.stage]}`}>
      <Row>
        <Text style={styles.title} numberOfLines={2}>{b.event.title}</Text>
        <Text style={[styles.badge, strong && styles.badgeOn]}>{LABEL[b.stage]}</Text>
      </Row>
      <Text style={styles.detail}>{when(b.event.startsAt)}</Text>
      <Text style={styles.detail}>{b.event.place} · {b.code}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  gap: { height: 10 },
  section: { height: 24 },
  none: { fontFamily: font.body, fontSize: 15, color: color.muted, marginBottom: 8 },
  title: { fontFamily: font.medium, fontSize: 17, color: color.ink, flex: 1 },
  badge: {
    fontFamily: font.medium, fontSize: 13, color: color.ink, backgroundColor: color.paid,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, overflow: 'hidden',
  },
  badgeOn: { backgroundColor: color.confirmed, color: color.paper },
  detail: { fontFamily: font.body, fontSize: 15, lineHeight: 22, color: color.muted, marginTop: 4 },
});
