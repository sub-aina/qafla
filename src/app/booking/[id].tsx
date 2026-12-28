import { useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Platform, Share, StyleSheet, Text, TextInput, View } from 'react-native';
import { act, errorText, getBooking, getFamilyLink, setFamilyLink } from '../../api';
import { isActive, type Status } from '../../booking';
import { LivePass } from '../../LivePass';
import type { MyBooking } from '../../server';
import { color, font } from '../../theme';
import { useDemoAdvance } from '../../useDemoAdvance';
import { useQuery } from '../../useQuery';
import { Async, Button, FormError, H2, P, Row, Screen, fee, when } from '../../ui';

const MESSAGE: Record<Status, { title: string; body: string }> = {
  applied: { title: 'The organizer is checking your details', body: 'Nothing to do yet. You pay only after you are verified.' },
  verified: { title: 'You are verified. Pay to claim your seat', body: 'Your seat is not booked until you pay.' },
  paid: { title: 'Payment sent', body: 'The organizer is matching your payment. Your QR appears here once that is done.' },
  confirmed: { title: 'Your seat is confirmed', body: 'Show this pass when you arrive.' },
  declined: { title: 'The organizer declined this booking', body: 'You were not charged. You can look for another event.' },
  cancelled: { title: 'You cancelled this booking', body: 'Your seat is free for someone else.' },
};

export default function BookingScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useQuery(() => getBooking(id), [id]);
  return <Screen onRefresh={q.reload}><Async q={q}>{(b) => <Pass b={b} />}</Async></Screen>;
}

function Pass({ b }: { b: MyBooking }) {
  // Sample events approve themselves after applying and after paying.
  useDemoAdvance(b.id, b.reachedAt[b.stage] ?? 0, !!b.event.isDemo && (b.stage === 'applied' || b.stage === 'paid'));
  const [busy, setBusy] = useState<'pay' | 'cancel'>();
  const [error, setError] = useState<string>();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [now] = useState(Date.now);
  const started = b.event.startsAt <= now;
  const message = MESSAGE[b.stage];

  const run = async (action: 'pay' | 'cancel') => {
    setBusy(action);
    setError(undefined);
    try {
      await act(b.id, action);
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setConfirmCancel(false);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <View>
      <LivePass booking={b} event={{ title: b.event.title, date: when(b.event.startsAt), place: b.event.place }} />

      <View style={styles.message} accessibilityLiveRegion="polite">
        <H2>{message.title}</H2>
        <P muted>{message.body}</P>
        {b.event.isDemo && isActive(b.stage) && b.stage !== 'confirmed' && <P muted>Sample event: approval is automatic.</P>}
      </View>

      <FormError message={error} />

      {b.stage === 'verified' && (
        <View style={styles.pay}>
          <Text style={styles.demo}>Demo payment</Text>
          <P muted>No money moves and no card details are asked for.</P>
          {b.event.seatsLeft === 0 ? (
            <View style={styles.gap}><P>No seats left right now. If someone cancels, you can pay here.</P></View>
          ) : (
            <Button style={styles.gap} title={`Pay ${fee(b.event.fee)} (demo)`} onPress={() => run('pay')} busy={busy === 'pay'} />
          )}
        </View>
      )}

      {b.stage === 'confirmed' && <FamilyLinkBox bookingId={b.id} />}

      {isActive(b.stage) && !started && (
        <View style={styles.cancel}>
          {confirmCancel ? (
            <View>
              <P>Cancel this booking? {b.stage === 'paid' || b.stage === 'confirmed' ? 'Your seat goes to someone else.' : ''}</P>
              <Row style={styles.gap}>
                <Button kind="secondary" title="Keep it" onPress={() => setConfirmCancel(false)} style={styles.flex} />
                <Button title="Yes, cancel" onPress={() => run('cancel')} busy={busy === 'cancel'} style={styles.flex} />
              </Row>
            </View>
          ) : (
            <Button kind="secondary" title="Cancel booking" onPress={() => setConfirmCancel(true)} />
          )}
        </View>
      )}
    </View>
  );
}

const webBase = () => process.env.EXPO_PUBLIC_WEB_URL || (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : '');

function FamilyLinkBox({ bookingId }: { bookingId: string }) {
  const q = useQuery(() => getFamilyLink(bookingId), [bookingId]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [shared, setShared] = useState<'copied' | 'manual'>();

  // Phones (and browsers with a share sheet) share. Desktop browsers often have none: copy the link instead,
  // and if copying is blocked, show it selected so it can be copied by hand.
  const share = async (url: string) => {
    if (Platform.OS !== 'web' || typeof navigator.share === 'function') {
      return void Share.share({ message: `Follow my trip on Qafla: ${url}` }).catch(() => {});
    }
    try {
      await navigator.clipboard.writeText(url);
      setShared('copied');
    } catch {
      setShared('manual');
    }
  };

  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      await setFamilyLink(bookingId, on);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.family}>
      <H2>Family link</H2>
      <P muted>A page your family can open to see the group’s last checkpoint. It shows your first name only.</P>
      <FormError message={error ?? q.error} />
      {q.data?.active ? (
        <View>
          <Text selectable style={styles.link}>{`${webBase()}/family/${q.data.token}`}</Text>
          <Button title="Share link" style={styles.gap} onPress={() => share(`${webBase()}/family/${q.data!.token}`)} />
          {shared === 'copied' && <View style={styles.gap} accessibilityLiveRegion="polite"><P>Link copied</P></View>}
          {shared === 'manual' && (
            <View style={styles.gap}>
              <P muted>Copy this link:</P>
              <TextInput
                style={styles.copyBox}
                value={`${webBase()}/family/${q.data.token}`}
                readOnly
                autoFocus
                selectTextOnFocus
                accessibilityLabel="Family link"
              />
            </View>
          )}
          <Button kind="secondary" title="Turn off link" style={styles.gap} onPress={() => toggle(false)} busy={busy} />
        </View>
      ) : (
        <Button title={q.data ? 'Turn link back on' : 'Create family link'} style={styles.gap} onPress={() => toggle(true)} busy={busy || q.loading} />
      )}
      {q.data && !q.data.active && <View style={styles.gap}><P muted>The old link no longer works. Turning it on makes a new one.</P></View>}
    </View>
  );
}

const styles = StyleSheet.create({
  message: { marginTop: 24, marginBottom: 16 },
  pay: { marginBottom: 16 },
  demo: { fontFamily: font.medium, fontSize: 13, color: color.muted, textTransform: 'uppercase', letterSpacing: 0.6 },
  gap: { marginTop: 12 },
  flex: { flex: 1 },
  cancel: { marginTop: 28, paddingTop: 16, borderTopWidth: 1, borderColor: color.line },
  family: { marginTop: 8, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: color.line, backgroundColor: color.paper },
  link: { fontFamily: font.body, fontSize: 14, color: color.ink, marginTop: 12 },
  copyBox: { fontFamily: font.body, fontSize: 14, color: color.ink, marginTop: 6, padding: 10, borderRadius: 10, borderWidth: 1, borderColor: color.line, backgroundColor: color.page },
});
