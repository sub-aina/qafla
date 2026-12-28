import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EMAIL, errorText, logIn, signUp } from '../api';
import { Logo } from '../Logo';
import { color } from '../theme';
import { Button, Field, FormError, H1, P, Screen } from '../ui';

export default function Auth() {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string>();

  const submit = async () => {
    const e: typeof errors = {};
    if (!EMAIL.test(email.trim())) e.email = 'Enter an email like name@uni.edu.pk.';
    if (mode === 'signup' ? password.length < 8 : !password) e.password = mode === 'signup' ? 'Use at least 8 characters.' : 'Enter your password.';
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      if (mode === 'login') return await logIn(email, password);
      if (await signUp(email, password)) {
        setSent(`We sent a link to ${email.trim()}. Open it to confirm your email, then log in here.`);
        setMode('login');
        setPassword('');
      }
    } catch (err) {
      setErrors({ form: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const signup = mode === 'signup';
  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <Screen>
        <View style={styles.brand}>
          <Logo height={56} />
        </View>
        <H1>{signup ? 'Create your account' : 'Log in'}</H1>
        <View style={styles.gap}>
          <P muted>{signup ? 'Book group trips, camps and hangouts. Your pass updates live as you’re approved.' : 'Your passes and events are waiting.'}</P>
        </View>
        {signup && <View style={styles.sent}><P>This is a demo. Made-up details are fine, and payments are simulated.</P></View>}
        {sent && !errors.form && <View style={styles.sent} accessibilityLiveRegion="polite"><P>{sent}</P></View>}
        <FormError message={errors.form} />
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          error={errors.email}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          inputMode="email"
          textContentType="emailAddress"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          hint={signup ? 'At least 8 characters.' : undefined}
          secureTextEntry
          autoComplete={signup ? 'new-password' : 'current-password'}
          textContentType={signup ? 'newPassword' : 'password'}
          onSubmitEditing={submit}
        />
        <Button title={signup ? 'Sign up' : 'Log in'} onPress={submit} busy={busy} />
        <Button
          kind="secondary"
          style={styles.switch}
          title={signup ? 'I already have an account' : 'Create an account'}
          onPress={() => {
            setMode(signup ? 'login' : 'signup');
            setErrors({});
          }}
        />
      </Screen>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: color.page },
  brand: { alignItems: 'flex-end', marginBottom: 32 },
  gap: { marginTop: 8, marginBottom: 24 },
  switch: { marginTop: 12 },
  sent: { backgroundColor: color.paper, borderColor: color.line, borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 16 },
});
