import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { isActive, qrPayload, STAGES, type Booking, type Status } from './booking';
import { color, font } from './theme';

export type EventInfo = { title: string; date: string; place: string };

export const LABEL: Record<Status, string> = {
  applied: 'Applied',
  verified: 'Verified',
  paid: 'Paid',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
};
const STEPS = [0, 1, 2, 3];

function time(ms?: number) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}

/** The pass starts as a dashed outline and fills in as the booking becomes real. Declined and cancelled go back to the outline. */
export function LivePass({ booking, event }: { booking: Booking; event: EventInfo }) {
  const ended = !isActive(booking.stage);
  const index = ended ? 0 : STAGES.indexOf(booking.stage as (typeof STAGES)[number]);
  const [progress] = useState(() => new Animated.Value(index));

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      Animated.timing(progress, { toValue: index, duration: reduce ? 0 : 450, useNativeDriver: false }).start();
    });
    return () => {
      cancelled = true;
    };
  }, [index, progress]);

  const shade = (outputRange: string[]) => progress.interpolate({ inputRange: STEPS, outputRange });
  const fill = shade([color.page, color.paper, color.paid, color.confirmed]);
  const ink = shade([color.muted, color.ink, color.ink, color.paper]);
  const edge = shade([color.muted, color.ink, color.paid, color.confirmed]);

  const payload = qrPayload(booking);
  const dashed = (booking.stage === 'applied' || ended) && styles.dashed;

  return (
    <View accessibilityLabel={`Pass for ${event.title}. Status: ${LABEL[booking.stage]}`}>
      <Animated.View style={[styles.top, dashed, { backgroundColor: fill, borderColor: edge }]}>
        <Animated.Text style={[styles.status, { color: ink }]}>{LABEL[booking.stage]}</Animated.Text>
        <Animated.Text style={[styles.title, { color: ink }]}>{event.title}</Animated.Text>
        <Animated.Text style={[styles.detail, { color: ink }]}>{event.date}</Animated.Text>
        <Animated.Text style={[styles.detail, { color: ink }]}>{event.place}</Animated.Text>
        <Animated.Text style={[styles.name, { color: ink }]}>{booking.memberName}</Animated.Text>
      </Animated.View>

      <Animated.View style={[styles.stub, dashed, { backgroundColor: fill, borderColor: edge }]}>
        {payload ? (
          <View style={styles.qrRow}>
            <View style={styles.qr} accessibilityLabel="Entry QR code">
              <QRCode value={payload} size={104} color={color.ink} backgroundColor={color.paper} />
            </View>
            <View style={styles.qrText}>
              <Text style={styles.code} numberOfLines={1}>{booking.code}</Text>
              <Text style={styles.qrHint}>Your captain scans this at roll call.</Text>
            </View>
          </View>
        ) : (
          STAGES.map((stage, i) => {
            const done = ended ? !!booking.reachedAt[stage] : i <= index;
            return (
              <View key={stage} style={styles.step}>
                <Animated.View style={[styles.dot, { borderColor: ink }, done && { backgroundColor: ink }]} />
                <Animated.Text style={[styles.stepLabel, { color: ink }, done && styles.stepDone]}>
                  {LABEL[stage]}
                </Animated.Text>
                <Animated.Text style={[styles.stepTime, { color: ink }]}>{time(booking.reachedAt[stage])}</Animated.Text>
              </View>
            );
          })
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { borderWidth: 2, borderRadius: 22, paddingHorizontal: 22, paddingTop: 20, paddingBottom: 22 },
  // The two halves meet at rounded corners, which gives the torn-ticket notch.
  stub: { borderWidth: 2, borderRadius: 22, paddingHorizontal: 22, paddingVertical: 18, minHeight: 178, justifyContent: 'center' },
  dashed: { borderStyle: 'dashed' },
  status: { fontFamily: font.medium, fontSize: 16 },
  title: { fontFamily: font.display, fontSize: 38, lineHeight: 41, letterSpacing: -0.8, marginTop: 18, marginBottom: 12 },
  detail: { fontFamily: font.body, fontSize: 16, lineHeight: 23 },
  name: { fontFamily: font.medium, fontSize: 16, marginTop: 18 },
  step: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, marginRight: 12 },
  stepLabel: { fontFamily: font.body, fontSize: 16, flex: 1 },
  stepDone: { fontFamily: font.medium },
  stepTime: { fontFamily: font.body, fontSize: 14, fontVariant: ['tabular-nums'] },
  qrRow: { flexDirection: 'row', alignItems: 'center' },
  qr: { backgroundColor: color.paper, padding: 10, borderRadius: 12 },
  qrText: { flex: 1, marginLeft: 14 },
  code: { fontFamily: font.display, fontSize: 19, color: color.paper },
  qrHint: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: color.paper, marginTop: 6 },
});
