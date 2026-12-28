import { CameraView, useCameraPermissions } from 'expo-camera';
import { useLocalSearchParams } from 'expo-router';
import { useNetworkState } from 'expo-network';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { checkIn, checkpoints, errorText, getEvent, loadRollCall, postCheckpoint, roster, storeRollCall, type SavedRollCall } from '../../api';
import { afterSync, isPresent, record, type ScanResult } from '../../rollcall';
import { color, font } from '../../theme';
import { useQuery } from '../../useQuery';
import { Button, Card, Empty, Field, FormError, H1, H2, Loading, P, Row, Screen, clock } from '../../ui';

export default function RollCall() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const net = useNetworkState();
  const online = net.isConnected !== false && net.isInternetReachable !== false;

  const [saved, setSavedState] = useState<SavedRollCall & { title: string } | null>();
  const ref = useRef(saved);
  const setSaved = useCallback((next: SavedRollCall & { title: string }) => {
    ref.current = next;
    setSavedState(next);
    void storeRollCall(id, next);
  }, [id]);
  useEffect(() => {
    loadRollCall(id).then((s) => {
      ref.current = s as typeof saved;
      setSavedState(s as typeof saved);
    });
  }, [id]);

  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [result, setResult] = useState<ScanResult>();

  const download = async () => {
    if (!online) return setError('You need internet to download the roster.');
    setBusy('download');
    setError(undefined);
    try {
      const [r, ev] = await Promise.all([roster(id), getEvent(id)]);
      setSaved({ roster: r, queue: ref.current?.queue ?? [], savedAt: Date.now(), title: ev.title });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  const syncing = useRef(false);
  const sync = useCallback(async () => {
    const s = ref.current;
    if (!online || !s?.queue.length || syncing.current) return;
    syncing.current = true;
    const sent = s.queue;
    try {
      await checkIn(id, sent);
      const now = ref.current!;
      setSaved({ ...now, ...afterSync(now.roster, sent, now.queue) });
    } catch (e) {
      setError(`Could not sync yet: ${errorText(e)}`);
    } finally {
      syncing.current = false;
    }
  }, [id, online, setSaved]);
  useEffect(() => void sync(), [sync, saved?.queue.length]);

  const handle = (input: { qr: string } | { bookingId: string }) => {
    const s = ref.current;
    if (!s) return;
    const { result: r, queue } = record(s.roster, s.queue, input, Date.now());
    setResult(r);
    if (queue !== s.queue) setSaved({ ...s, queue });
  };

  if (saved === undefined) return <Loading />;
  if (!saved)
    return (
      <Screen>
        <Empty
          title="Download the roster before you leave"
          body="It is saved on this phone, so you can scan passes with no internet."
          action={<View><FormError message={error} /><Button title="Download roster" onPress={download} busy={busy === 'download'} /></View>}
        />
      </Screen>
    );

  const present = saved.roster.filter((r) => isPresent(r, saved.queue));
  const missing = saved.roster.filter((r) => !isPresent(r, saved.queue));

  return (
    <Screen>
      <H1>{saved.title}</H1>
      <P muted>
        {online ? 'Online' : 'Offline'} · roster saved {clock(saved.savedAt)} · {present.length} of {saved.roster.length} here
      </P>
      <View style={[styles.sync, saved.queue.length > 0 && styles.syncWaiting]} accessibilityLiveRegion="polite">
        <Text style={styles.syncText}>
          {saved.queue.length === 0 ? 'All scans synced' : `${saved.queue.length} ${saved.queue.length === 1 ? 'scan' : 'scans'} waiting to sync`}
        </Text>
        {saved.queue.length > 0 && online && <Button kind="secondary" title="Sync now" onPress={sync} />}
      </View>
      <FormError message={error} />

      <Scanner onScan={(qr) => handle({ qr })} />
      {result && <ResultBanner r={result} />}

      <Row style={styles.gapTop}>
        <Button kind="secondary" title="Refresh roster" onPress={download} busy={busy === 'download'} disabled={!online} style={styles.flex} />
      </Row>
      {!online && <P muted>Refreshing needs internet. Scans still work.</P>}

      <View style={styles.section}>
        <H2>Missing · {missing.length}</H2>
        {missing.length === 0 && <P muted>Everyone is here.</P>}
        {missing.map((r) => (
          <Card key={r.bookingId}>
            <Row>
              <View style={styles.flex}>
                <Text style={styles.name}>{r.name}</Text>
                <Text style={styles.code}>{r.code}</Text>
              </View>
              <Button kind="secondary" title="Check in" onPress={() => handle({ bookingId: r.bookingId })} />
            </Row>
          </Card>
        ))}
      </View>
      <View style={styles.section}>
        <H2>Present · {present.length}</H2>
        {present.map((r) => (
          <View key={r.bookingId} style={styles.presentRow}>
            <Text style={styles.name}>{r.name}</Text>
            <Text style={styles.code}>{r.code}{r.checkedIn ? '' : ' · not synced'}</Text>
          </View>
        ))}
      </View>

      <Checkpoints eventId={id} online={online} />
    </Screen>
  );
}

function Scanner({ onScan }: { onScan: (data: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const [open, setOpen] = useState(false);
  const [noCamera, setNoCamera] = useState(false);
  const last = useRef({ data: '', at: 0 });

  // A computer may have no camera at all. Say so, and point to the Check in buttons instead.
  const start = async () => {
    if (Platform.OS === 'web' && !(await CameraView.isAvailableAsync().catch(() => false))) return setNoCamera(true);
    setOpen(true);
  };
  if (noCamera)
    return (
      <View style={styles.gapTop}>
        <P>No camera found on this device. Use Check in next to each name below.</P>
      </View>
    );
  if (!open) return <Button title="Scan passes" onPress={start} style={styles.gapTop} />;
  if (!permission) return <Loading />;
  if (!permission.granted)
    return (
      <View style={styles.gapTop}>
        <P>Qafla needs the camera to scan passes.</P>
        <Button style={styles.gapTop} title={permission.canAskAgain ? 'Allow camera' : 'Camera blocked. Use manual check-in below.'} onPress={request} disabled={!permission.canAskAgain} />
      </View>
    );
  return (
    <View style={styles.gapTop}>
      <CameraView
        style={styles.camera}
        facing="back"
        onMountError={() => setNoCamera(true)}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          const now = Date.now();
          if (data === last.current.data && now - last.current.at < 2500) return; // the same QR stays in view for many frames
          last.current = { data, at: now };
          onScan(data);
        }}
      />
      <Button kind="secondary" title="Stop scanning" onPress={() => setOpen(false)} style={styles.gapTop} />
    </View>
  );
}

function ResultBanner({ r }: { r: ScanResult }) {
  const text = r.kind === 'in' ? `Checked in: ${r.name}` : r.kind === 'again' ? `Already checked in: ${r.name}` : 'Not on this list';
  return (
    <View style={[styles.result, r.kind === 'in' ? styles.resultIn : r.kind === 'again' ? styles.resultAgain : styles.resultNo]} accessibilityLiveRegion="assertive">
      <Text style={[styles.resultText, r.kind === 'in' && styles.resultTextIn]}>{text}</Text>
    </View>
  );
}

function Checkpoints({ eventId, online }: { eventId: string; online: boolean }) {
  const q = useQuery(() => checkpoints(eventId), [eventId]);
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const post = async (safe: boolean) => {
    const text = safe && !label.trim() ? 'Reached safely' : label;
    if (!text.trim()) return setError('Write where the group is.');
    setBusy(safe ? 'safe' : 'post');
    setError(undefined);
    try {
      await postCheckpoint(eventId, text, safe);
      setLabel('');
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <View style={styles.section}>
      <H2>Checkpoints</H2>
      <P muted>Families with a link see the latest one.</P>
      <View style={styles.gapTop}>
        <Field label="Where is the group?" value={label} onChangeText={setLabel} error={error} placeholder="e.g. Left Islamabad" maxLength={80} />
      </View>
      <Button title="Post checkpoint" onPress={() => post(false)} busy={busy === 'post'} disabled={!online} />
      <Button kind="secondary" title="Post: reached safely" onPress={() => post(true)} busy={busy === 'safe'} disabled={!online} style={styles.gapTop} />
      {!online && <P muted>Posting needs internet.</P>}
      {q.error && <FormError message={q.error} />}
      {q.data?.map((c) => (
        <Row key={c.id} style={styles.presentRow}>
          <Text style={[styles.name, styles.flex]}>{c.label}{c.safe ? ' ✓' : ''}</Text>
          <Text style={styles.code}>{clock(c.at)}</Text>
        </Row>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gapTop: { marginTop: 12 },
  section: { marginTop: 28 },
  sync: { marginTop: 14, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: color.line, gap: 8 },
  syncWaiting: { backgroundColor: color.paid, borderColor: color.paid },
  syncText: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  camera: { height: 300, borderRadius: 18, overflow: 'hidden' },
  result: { marginTop: 12, padding: 16, borderRadius: 16, borderWidth: 2 },
  resultIn: { backgroundColor: color.confirmed, borderColor: color.confirmed },
  resultAgain: { backgroundColor: color.paid, borderColor: color.paid },
  resultNo: { backgroundColor: color.paper, borderColor: color.danger },
  resultText: { fontFamily: font.medium, fontSize: 18, color: color.ink },
  resultTextIn: { color: color.paper },
  name: { fontFamily: font.medium, fontSize: 16, color: color.ink },
  code: { fontFamily: font.body, fontSize: 14, color: color.muted, marginTop: 2 },
  presentRow: { paddingVertical: 10, borderBottomWidth: 1, borderColor: color.line },
});
