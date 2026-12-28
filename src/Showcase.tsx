// Desktop web only: Qafla shown inside a phone, so it reads as the mobile app it is.
// The phone holds the real app in a same-origin iframe at phone width. The app inside the iframe
// sees it is framed (window.self !== window.top) and renders normally, never this page again.

import { createElement, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Logo } from './Logo';
import { color, font } from './theme';

const SCREEN = { width: 390, height: 844 };
const BEZEL = 12;
const PHONE = { width: SCREEN.width + BEZEL * 2, height: SCREEN.height + BEZEL * 2 };
const LIVE_URL = 'https://qafla-app.expo.app';
export const SHOWCASE_MIN_WIDTH = 900;

const inBrowser = typeof window !== 'undefined';
/** True in the app running inside the showcase phone. */
export const framed = inBrowser && window.self !== window.top;

/** Whether this window should show the showcase instead of the app. */
export function useShowcase(path: string) {
  const { width } = useWindowDimensions();
  return inBrowser && !framed && width >= SHOWCASE_MIN_WIDTH && !path.startsWith('/family/');
}

/** Inside the phone: tell the page around it where we are, so its address bar, refresh and back stay in step. */
export function useReportPath(path: string, query: string) {
  useEffect(() => {
    if (!framed) return;
    // The router writes the new URL just after this render, so read it on the next tick.
    const t = setTimeout(() => window.parent.postMessage({ qafla: 'path', path: window.location.pathname + window.location.search }, window.location.origin), 0);
    return () => clearTimeout(t);
  }, [path, query]);
}

export function Showcase() {
  const { height } = useWindowDimensions();
  // Open the phone on whatever link brought the visitor here, e.g. an event. Set once, so the iframe never reloads.
  const [src] = useState(() => window.location.pathname + window.location.search);
  const scale = Math.min(1, (height - 48) / PHONE.height);

  useEffect(() => {
    document.title = 'Qafla';
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.data?.qafla !== 'path' || typeof e.data.path !== 'string') return;
      if (e.data.path !== window.location.pathname + window.location.search) window.history.replaceState(window.history.state, '', e.data.path);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <View style={styles.page}>
      <View style={styles.row}>
        <View style={styles.intro}>
          <Logo height={96} />
          <Text style={styles.heading} accessibilityRole="header">Group trips, without the chasing.</Text>
          <Text style={styles.body}>
            Book, get approved, and watch your pass update live. Organizers run everything from one board, and captains take roll call by QR.
          </Text>
          <View style={styles.qrRow}>
            <View style={styles.qr}>
              <QRCode value={LIVE_URL} size={104} color={color.ink} backgroundColor={color.paper} />
            </View>
            <Text style={styles.qrText}>Scan to open on your phone</Text>
          </View>
          <View style={styles.links}>
            <ExternalLink label="View code" url="https://github.com/sub-aina/qafla" />
            <Text style={styles.dot}>·</Text>
            <ExternalLink label="Built by Subaina Munib" url="https://subaina.com" />
          </View>
          <Text style={styles.note}>Demo app. Payments are simulated.</Text>
        </View>

        <View style={{ width: PHONE.width * scale, height: PHONE.height * scale }}>
          <View style={[styles.phone, { transform: [{ scale }] }]}>
            <View style={styles.screen}>
              {createElement('iframe', {
                src,
                title: 'Qafla app',
                allow: 'camera; clipboard-write; web-share',
                style: { width: SCREEN.width, height: SCREEN.height, border: 0, display: 'block', backgroundColor: color.page },
              })}
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

function ExternalLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => window.open(url, '_blank', 'noopener,noreferrer')}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, minHeight: '100%', backgroundColor: color.page, alignItems: 'center', justifyContent: 'center', padding: 24 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 72 },
  intro: { maxWidth: 420, flexShrink: 1, alignItems: 'flex-start' },
  heading: { fontFamily: font.display, fontSize: 44, lineHeight: 48, color: color.ink, marginTop: 28 },
  body: { fontFamily: font.body, fontSize: 18, lineHeight: 27, color: color.muted, marginTop: 16 },
  qrRow: { flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 32 },
  qr: { padding: 10, backgroundColor: color.paper, borderRadius: 14, borderWidth: 1, borderColor: color.line },
  qrText: { fontFamily: font.medium, fontSize: 15, color: color.ink, flexShrink: 1 },
  links: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 32 },
  link: { fontFamily: font.medium, fontSize: 14, color: color.ink, textDecorationLine: 'underline' },
  dot: { fontFamily: font.body, fontSize: 14, color: color.muted, marginHorizontal: 10 },
  note: { fontFamily: font.body, fontSize: 14, color: color.muted, marginTop: 10 },
  phone: {
    width: PHONE.width, height: PHONE.height, padding: BEZEL, borderRadius: 60, backgroundColor: color.ink,
    transformOrigin: 'top left', boxShadow: `0 24px 60px ${color.ink}47`,
  },
  screen: { flex: 1, borderRadius: 48, overflow: 'hidden', backgroundColor: color.page },
});
