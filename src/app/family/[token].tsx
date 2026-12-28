import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { familyPage } from '../../api';
import { Logo } from '../../Logo';
import { color, font } from '../../theme';
import { useQuery } from '../../useQuery';
import { Async, Empty, H1, P, Screen, when } from '../../ui';

/** Public page for family. Shows only what familyPage() returns: no phone numbers, no other members. */
export default function Family() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const q = useQuery(() => familyPage(token), [token]);
  return (
    <SafeAreaView style={styles.safe}>
      <Screen>
        <View style={styles.brand}>
          <Logo height={40} />
        </View>
        <Async q={q}>
          {(page) =>
            !page ? (
              <Empty title="This link is not active" body="The traveller turned it off, or it was typed wrong. Ask them for a new link." />
            ) : (
              <View>
                <P muted>{page.eventTitle}</P>
                <H1>{page.firstName}’s trip</H1>
                {page.reachedSafely && (
                  <View style={styles.safeBox} accessibilityLiveRegion="polite">
                    <Text style={styles.safeText}>Reached safely</Text>
                  </View>
                )}
                <View style={styles.box}>
                  <Text style={styles.label}>Last checkpoint</Text>
                  {page.checkpoint ? (
                    <>
                      <Text style={styles.value}>{page.checkpoint.label}</Text>
                      <Text style={styles.time}>{when(page.checkpoint.at)}</Text>
                    </>
                  ) : (
                    <Text style={styles.value}>No checkpoint yet. The captain posts one when the group moves.</Text>
                  )}
                </View>
                <P muted>Refresh this page to see the latest checkpoint.</P>
              </View>
            )
          }
        </Async>
      </Screen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.page },
  brand: { alignItems: 'flex-end', marginBottom: 24 },
  safeBox: { marginTop: 20, backgroundColor: color.confirmed, borderRadius: 16, padding: 18 },
  safeText: { fontFamily: font.display, fontSize: 24, color: color.paper },
  box: { marginTop: 20, marginBottom: 16, backgroundColor: color.paper, borderRadius: 16, borderWidth: 1, borderColor: color.line, padding: 18 },
  label: { fontFamily: font.body, fontSize: 14, color: color.muted },
  value: { fontFamily: font.medium, fontSize: 19, lineHeight: 25, color: color.ink, marginTop: 4 },
  time: { fontFamily: font.body, fontSize: 15, color: color.muted, marginTop: 4 },
});
