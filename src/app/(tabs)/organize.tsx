import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { createDemoEvent, errorText, getProfile, myEvents, rollCallEvents } from '../../api';
import { EventCard } from '../../EventCard';
import { profileComplete } from '../../server';
import { useQuery } from '../../useQuery';
import { Async, Button, Empty, FormError, H2, P, Screen } from '../../ui';

export default function Organize() {
  const q = useQuery(async () => {
    const [events, rollCall, profile] = await Promise.all([myEvents(), rollCallEvents(), getProfile()]);
    return { events, captainOf: rollCall.filter((e) => e.role === 'captain'), ready: profileComplete(profile ?? undefined) };
  }, []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const create = (ready: boolean) => router.push(ready ? '/edit-event' : '/profile?next=/edit-event');
  // A practice event with six sample members, then straight to its board.
  const tryOrganizer = async (ready: boolean) => {
    if (!ready) return router.push('/profile?next=/organize');
    setBusy(true);
    setError(undefined);
    try {
      router.push(`/board/${await createDemoEvent()}`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Async q={q}>
        {({ events, captainOf, ready }) => (
          <View>
            {captainOf.length > 0 && (
              <View style={{ marginBottom: 24 }}>
                <H2>You are a captain</H2>
                <View style={{ height: 10 }} />
                {captainOf.map((e) => <EventCard key={e.id} e={e} onPress={() => router.push(`/rollcall/${e.id}`)} />)}
              </View>
            )}
            {events.length === 0 ? (
              <Empty
                title="You have not organized anything yet"
                body="Create an event and you become its organizer. You approve members and confirm payments."
                action={
                  <View>
                    <Button title="Create event" onPress={() => create(ready)} />
                    <Button kind="secondary" title="Try the organizer side" onPress={() => tryOrganizer(ready)} busy={busy} style={{ marginTop: 12 }} />
                    <View style={{ marginTop: 12 }}><FormError message={error} /></View>
                  </View>
                }
              />
            ) : (
              <View>
                <Button title="Create event" onPress={() => create(ready)} />
                <View style={{ height: 20 }} />
                <H2>Your events</H2>
                <P muted>Tap one to see members.</P>
                <View style={{ height: 10 }} />
                {events.map((e) => <EventCard key={e.id} e={e} onPress={() => router.push(`/board/${e.id}`)} />)}
              </View>
            )}
          </View>
        )}
      </Async>
    </Screen>
  );
}
