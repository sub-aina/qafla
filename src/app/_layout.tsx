import { BricolageGrotesque_700Bold, useFonts } from '@expo-google-fonts/bricolage-grotesque';
import { InstrumentSans_400Regular, InstrumentSans_600SemiBold } from '@expo-google-fonts/instrument-sans';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { getSession, subscribe } from '../api';
import { color, font } from '../theme';

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ BricolageGrotesque_700Bold, InstrumentSans_400Regular, InstrumentSans_600SemiBold });
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    const check = () => void getSession().then((s) => setSignedIn(!!s));
    check();
    return subscribe(check);
  }, []);

  if ((!fontsLoaded && !fontError) || signedIn === null) return null;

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
