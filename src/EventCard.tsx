import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import type { PublicEvent } from './server';
import { color, font } from './theme';
import { Card, SampleTag, fee, seats, when } from './ui';

export function EventCard({ e, onPress }: { e: PublicEvent; onPress?: () => void }) {
  return (
    <Card onPress={onPress ?? (() => router.push(`/event/${e.id}`))} label={`${e.isDemo ? 'Sample event, ' : ''}${e.title}, ${when(e.startsAt)}, ${e.place}, ${fee(e.fee)}, ${seats(e.seatsLeft)}`}>
      <View style={styles.top}>
        <Text style={styles.category}>{e.category}</Text>
        {e.isDemo && <SampleTag />}
      </View>
      <Text style={styles.title}>{e.title}</Text>
      <Text style={styles.detail}>{when(e.startsAt)}</Text>
      <Text style={styles.detail}>{e.place}</Text>
      <View style={styles.meta}>
        <Text style={styles.fee}>{fee(e.fee)}</Text>
        <Text style={[styles.seats, e.seatsLeft === 0 && styles.full]}>{seats(e.seatsLeft)}</Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  category: { fontFamily: font.medium, fontSize: 13, color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  title: { fontFamily: font.display, fontSize: 24, lineHeight: 28, color: color.ink, marginTop: 4, marginBottom: 6 },
  detail: { fontFamily: font.body, fontSize: 15, lineHeight: 22, color: color.ink },
  meta: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderColor: color.line, gap: 8 },
  fee: { fontFamily: font.medium, fontSize: 16, color: color.ink },
  seats: { fontFamily: font.medium, fontSize: 15, color: color.confirmed },
  full: { color: color.muted },
});
