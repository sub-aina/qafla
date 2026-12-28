import { BricolageGrotesque_700Bold, useFonts } from '@expo-google-fonts/bricolage-grotesque';
import { InstrumentSans_400Regular, InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans';
import * as Linking from 'expo-linking';
import { router, Stack, useGlobalSearchParams, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getSession, subscribe } from '../api';
import { Showcase, useReportPath, useShowcase } from '../Showcase';
import { color, font } from '../theme';

// Deep links (an event link, say) get Explore underneath, so there is always a way back.
export const unstable_settings = { anchor: '(tabs)' };

/** The screen the app was opened on, if it needs a login (an event link, say), so we can go there after signing in. */
function startPath() {
  if (Platform.OS === 'web' && typeof window === 'undefined') return null;
  const url = Linking.getLinkingURL();
  if (!url) return null;
  const path = '/' + (Linking.parse(url).path ?? '').replace(/^\/+/, '');
  if (!/^\/(event|booking|board|member|rollcall)\/[^/]+$/.test(path)) return null;
  const query = url.split('#')[0]!.split('?')[1];
  return query ? `${path}?${query}` : path;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ BricolageGrotesque_700Bold, InstrumentSans_400Regular, InstrumentSans_600SemiBold });
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [returnTo] = useState(startPath);
  const wasSignedOut = useRef(false);
  const returned = useRef(false);
  const path = usePathname();
  const params = useGlobalSearchParams();
  const showcase = useShowcase(path);
  useReportPath(path, JSON.stringify(params));

  useEffect(() => {
    const check = () => void getSession().then((s) => {
      if (!s) wasSignedOut.current = true;
      setSignedIn(!!s);
    });
    check();
    return subscribe(check);
  }, []);

  // Opened a link while logged out, then signed up or logged in: go back to that link.
  useEffect(() => {
    if (!signedIn || !returnTo || returned.current) return;
    returned.current = true;
    if (wasSignedOut.current) setTimeout(() => router.push(returnTo as never, { withAnchor: true }), 0);
  }, [signedIn, returnTo]);

  if ((!fontsLoaded && !fontError) || signedIn === null) return null;
  // Desktop web: the app runs inside a phone on a showcase page (see Showcase.tsx).
  if (showcase) return <Showcase />;

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: color.page },
          headerTintColor: color.ink,
          headerTitleStyle: { fontFamily: font.medium },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: color.page },
        }}
      >
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Qafla' }} />
          <Stack.Screen name="event/[id]" options={{ title: 'Event' }} />
          <Stack.Screen name="booking/[id]" options={{ title: 'Your pass' }} />
          <Stack.Screen name="edit-event" options={{ title: 'Event' }} />
          <Stack.Screen name="board/[id]" options={{ title: 'Members' }} />
          <Stack.Screen name="member/[id]" options={{ title: 'Member' }} />
          <Stack.Screen name="rollcall/[id]" options={{ title: 'Roll call' }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="auth" options={{ headerShown: false, title: 'Log in' }} />
        </Stack.Protected>
        <Stack.Screen name="family/[token]" options={{ headerShown: false, title: 'Qafla' }} />
      </Stack>
    </SafeAreaProvider>
  );
}
