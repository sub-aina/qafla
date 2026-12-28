import { HeaderHeightContext } from 'expo-router/react-navigation';
import { useContext, useState, type ReactNode } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type TextInputProps, type ViewStyle,
} from 'react-native';
import { color, font } from './theme';

/** Scrolling page that keeps inputs above the keyboard. Pass onRefresh for pull to refresh. */
export function Screen({ children, footer, onRefresh }: { children: ReactNode; footer?: ReactNode; onRefresh?: () => Promise<unknown> }) {
  const header = useContext(HeaderHeightContext) ?? 0;
  const [refreshing, setRefreshing] = useState(false);
  const refresh = onRefresh && (() => {
    setRefreshing(true);
    void onRefresh().finally(() => setRefreshing(false));
  });
  return (
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={header} style={styles.page}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={color.ink} colors={[color.ink]} /> : undefined}
      >
        {children}
      </ScrollView>
      {footer && <View style={styles.footer}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export const H1 = ({ children }: { children: ReactNode }) => <Text style={styles.h1} accessibilityRole="header">{children}</Text>;
export const H2 = ({ children }: { children: ReactNode }) => <Text style={styles.h2} accessibilityRole="header">{children}</Text>;
export const P = ({ children, muted }: { children: ReactNode; muted?: boolean }) => <Text style={[styles.p, muted && styles.muted]}>{children}</Text>;

export function Button({
  title, onPress, kind = 'primary', busy, disabled, style,
}: { title: string; onPress: () => void; kind?: 'primary' | 'secondary'; busy?: boolean; disabled?: boolean; style?: ViewStyle }) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.button, kind === 'secondary' && styles.secondary, off && styles.off, pressed && styles.pressed, style]}
    >
      {busy ? (
        <ActivityIndicator color={kind === 'primary' ? color.paper : color.ink} />
      ) : (
        <Text style={[styles.buttonText, kind === 'secondary' && styles.secondaryText]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function Field({ label, error, hint, ...input }: TextInputProps & { label: string; error?: string; hint?: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={color.muted}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        {...input}
        style={[styles.input, input.multiline && styles.multiline, !!error && styles.inputError]}
      />
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** Small label for sample (demo) events. */
export const SampleTag = () => <Text style={styles.sample}>Sample</Text>;

/** A form-level error, for problems that are not about one field. */
export const FormError = ({ message }: { message?: string }) =>
  message ? <Text style={[styles.error, styles.formError]} accessibilityLiveRegion="assertive">{message}</Text> : null;

export const Loading = () => (
  <View style={styles.center} accessibilityLabel="Loading">
    <ActivityIndicator color={color.ink} size="large" />
  </View>
);

export function Empty({ title, body, action }: { title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.center}>
      <Text style={styles.h2}>{title}</Text>
      {body && <Text style={[styles.p, styles.muted, styles.centerText]}>{body}</Text>}
      {action && <View style={styles.emptyAction}>{action}</View>}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <Empty title="Could not load this" body={message} action={<Button title="Try again" kind="secondary" onPress={onRetry} />} />;
}

/** Renders loading, error or the content, so every screen handles all three. */
export function Async<T>({ q, children }: { q: { data?: T; error?: string; loading: boolean; refetch: () => void }; children: (data: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error) return <ErrorState message={q.error} onRetry={q.refetch} />;
  return <Loading />;
}

export function Card({ children, onPress, label }: { children: ReactNode; onPress?: () => void; label?: string }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={label}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

export const Row = ({ children, style }: { children: ReactNode; style?: ViewStyle }) => <View style={[styles.row, style]}>{children}</View>;

// ---------- formatting ----------

export const fee = (rs: number) => (rs === 0 ? 'Free' : `Rs ${rs.toLocaleString('en-US')}`);
export function when(ms: number) {
  const d = new Date(ms);
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return `${day}, ${clock(ms)}`;
}
export function clock(ms: number) {
  const d = new Date(ms);
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}
export const seats = (n: number) => (n === 0 ? 'Full' : n === 1 ? '1 seat left' : `${n} seats left`);
export const seatsOf = (e: { seatsLeft: number; capacity: number }) => (e.seatsLeft === 0 ? `Full, ${e.capacity} seats` : `${seats(e.seatsLeft)} of ${e.capacity}`);

export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: color.page },
  content: { flexGrow: 1, padding: 20, paddingBottom: 32, width: '100%', maxWidth: 520, alignSelf: 'center' },
  footer: { padding: 16, paddingTop: 12, borderTopWidth: 1, borderColor: color.line, backgroundColor: color.page, width: '100%', maxWidth: 520, alignSelf: 'center' },
  h1: { fontFamily: font.display, fontSize: 30, lineHeight: 34, letterSpacing: -0.5, color: color.ink },
  h2: { fontFamily: font.medium, fontSize: 19, lineHeight: 25, color: color.ink },
  p: { fontFamily: font.body, fontSize: 16, lineHeight: 23, color: color.ink },
  muted: { color: color.muted },
  button: { backgroundColor: color.ink, borderRadius: 14, minHeight: 52, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: color.ink },
  secondary: { backgroundColor: 'transparent' },
  off: { opacity: 0.45 },
  pressed: { opacity: 0.7 },
  buttonText: { fontFamily: font.medium, fontSize: 16, color: color.paper, textAlign: 'center' },
  secondaryText: { color: color.ink },
  field: { marginBottom: 16 },
  label: { fontFamily: font.medium, fontSize: 15, color: color.ink, marginBottom: 6 },
  input: {
    fontFamily: font.body, fontSize: 16, color: color.ink, backgroundColor: color.paper, minHeight: 48,
    borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12,
  },
  multiline: { minHeight: 104, textAlignVertical: 'top' },
  inputError: { borderColor: color.danger, borderWidth: 2 },
  error: { fontFamily: font.medium, fontSize: 14, lineHeight: 20, color: color.danger, marginTop: 6 },
  formError: { marginTop: 0, marginBottom: 12 },
  hint: { fontFamily: font.body, fontSize: 14, lineHeight: 20, color: color.muted, marginTop: 6 },
  chip: { minHeight: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1, borderColor: color.line, justifyContent: 'center', marginRight: 8, marginBottom: 8 },
  chipOn: { backgroundColor: color.ink, borderColor: color.ink },
  chipText: { fontFamily: font.medium, fontSize: 15, color: color.ink },
  chipTextOn: { color: color.paper },
  sample: { fontFamily: font.medium, fontSize: 12, color: color.ink, backgroundColor: color.paid, borderRadius: 6, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 48, paddingHorizontal: 8 },
  centerText: { textAlign: 'center', marginTop: 6 },
  emptyAction: { marginTop: 20, alignSelf: 'stretch' },
  card: { backgroundColor: color.paper, borderRadius: 18, borderWidth: 1, borderColor: color.line, padding: 16, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
});
