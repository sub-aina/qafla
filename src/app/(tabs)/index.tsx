import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { listEvents } from '../../api';
import { Logo } from '../../Logo';
import { EventCard } from '../../EventCard';
import { CATEGORIES, type Category } from '../../server';
import { useQuery } from '../../useQuery';
import { Async, Chip, Empty, Field, Screen } from '../../ui';

const LABEL: Record<Category, string> = { trip: 'Trips', camp: 'Camps', workshop: 'Workshops', hangout: 'Hangouts' };

export default function Explore() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState<Category>();
  const events = useQuery(() => listEvents(q, category), [q, category]);

  return (
    <Screen>
      <View style={styles.brand}>
        <Logo height={40} />
      </View>
      <Field label="Search" placeholder="Title or place" value={q} onChangeText={setQ} returnKeyType="search" autoCorrect={false} />
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Category">
        <Chip label="All" selected={!category} onPress={() => setCategory(undefined)} />
        {CATEGORIES.map((c) => (
          <Chip key={c} label={LABEL[c]} selected={category === c} onPress={() => setCategory(category === c ? undefined : c)} />
        ))}
      </View>
      <Async q={events}>
        {(list) =>
          list.length === 0 ? (
            q || category ? (
              <Empty title="No events match" body="Try another word or category." />
            ) : (
              <Empty title="No upcoming events yet" body="When organizers post events, they show up here." />
            )
          ) : (
            list.map((e) => <EventCard key={e.id} e={e} />)
          )
        }
      </Async>
    </Screen>
  );
}

const styles = StyleSheet.create({
  brand: { alignItems: 'flex-end', marginBottom: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
});
