import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AuthAlert,
  AuthButton,
  AuthFormField,
  AuthSeparator,
  AuthSwitchLink,
  GoogleAuthButton,
} from '@/components/AuthFormControls';
import { AuthShell } from '@/components/AuthShell';
import { Palette, Spacing } from '@/constants/theme';
import { completeAuthNavigation } from '@/services/auth-navigation';
import {
  loginSchema,
  twoFactorSchema,
  type LoginFormValues,
  type TwoFactorFormValues,
} from '@/services/auth-validation';
import { useAuthStore } from '@/store/useAuthStore';

export default function LoginScreen() {
  const router = useRouter();
  const hasNavigatedRef = useRef(false);
  const signInWithPassword = useAuthStore((s) => s.signInWithPassword);
  const verifyTwoFactor = useAuthStore((s) => s.verifyTwoFactor);
  const sendTwoFactorEmailOtp = useAuthStore((s) => s.sendTwoFactorEmailOtp);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);

  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [sendingCode, setSendingCode] = useState(false);
  const busy = submitting || googleSubmitting || sendingCode;

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      identifier: '',
      password: '',
    },
  });

  const twoFactorForm = useForm<TwoFactorFormValues>({
    resolver: zodResolver(twoFactorSchema),
    defaultValues: {
      code: '',
    },
  });

  function finishLoginNavigation() {
    completeAuthNavigation(router, hasNavigatedRef);
  }

  const onLoginSubmit = () =>
    loginForm.handleSubmit(async (values) => {
      if (busy) return;
      setErrorMsg(null);
      setInfoMsg(null);
      setSubmitting(true);
      try {
        const res = await signInWithPassword(values.identifier, values.password);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
        if (res.twoFactorRequired) {
          setTwoFactorRequired(true);
          return;
        }
        finishLoginNavigation();
      } catch {
        setErrorMsg('Couldn’t sign in. Check your connection and try again.');
      } finally {
        setSubmitting(false);
      }
    })();

  const onTwoFactorSubmit = () =>
    twoFactorForm.handleSubmit(async (values) => {
      if (busy) return;
      setErrorMsg(null);
      setInfoMsg(null);
      setSubmitting(true);
      try {
        const res = await verifyTwoFactor(values.code);
        if (!res.ok) {
          setErrorMsg(res.error);
          return;
        }
        finishLoginNavigation();
      } catch {
        setErrorMsg('Couldn’t verify the code. Please try again.');
      } finally {
        setSubmitting(false);
      }
    })();

  async function handleSendEmailTwoFactorOtp() {
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setSendingCode(true);
    try {
      const res = await sendTwoFactorEmailOtp();
      if (!res.ok) {
        setErrorMsg(res.error ?? 'Couldn’t send the code. Please try again.');
      } else {
        setInfoMsg('Check your email for a six-digit code.');
      }
    } catch {
      setErrorMsg('Couldn’t send the code. Please try again.');
    } finally {
      setSendingCode(false);
    }
  }

  async function handleGoogleSignIn() {
    if (busy) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      finishLoginNavigation();
    } catch {
      setErrorMsg('Couldn’t sign in with Google. Please try again.');
    } finally {
      setGoogleSubmitting(false);
    }
  }

  return (
    <AuthShell
      title={twoFactorRequired ? 'Verify your account' : 'Sign in to Mirelune'}
      subtitle={
        twoFactorRequired
          ? 'Enter the six-digit code from your authenticator app or email.'
          : 'Sync your favorites and playlists across devices.'
      }
    >
      {errorMsg ? (
        <AuthAlert variant="destructive" title="Couldn’t sign in" message={errorMsg} />
      ) : null}

      {infoMsg ? <AuthAlert variant="info" title="Code sent" message={infoMsg} /> : null}

      {twoFactorRequired ? (
        <View style={styles.form}>
          <AuthFormField
            control={twoFactorForm.control}
            name="code"
            label="Verification code"
            autoComplete="one-time-code"
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            returnKeyType="done"
            onSubmitEditing={() => void onTwoFactorSubmit()}
          />

          <AuthButton
            title={submitting ? 'Verifying…' : 'Verify and sign in'}
            loading={submitting}
            disabled={busy}
            onPress={() => void onTwoFactorSubmit()}
          />

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ busy: sendingCode, disabled: busy }}
            disabled={busy}
            onPress={() => void handleSendEmailTwoFactorOtp()}
            style={({ pressed }) => [styles.linkCenter, pressed && styles.pressed]}
          >
            <Text style={styles.linkText}>{sendingCode ? 'Sending…' : 'Email me a code'}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.form}>
          <AuthFormField
            control={loginForm.control}
            name="identifier"
            label="Email or username"
            placeholder="you@example.com or username"
            autoComplete="username"
            keyboardType="email-address"
            onSubmitEditing={() => loginForm.setFocus('password')}
          />

          <AuthFormField
            control={loginForm.control}
            name="password"
            label="Password"
            placeholder="••••••••"
            secureTextEntry
            autoComplete="current-password"
            returnKeyType="done"
            onSubmitEditing={() => void onLoginSubmit()}
          />

          <AuthButton
            title={submitting ? 'Signing in…' : 'Sign in'}
            loading={submitting}
            disabled={busy}
            onPress={() => void onLoginSubmit()}
          />

          <AuthSeparator label="OR" />

          <GoogleAuthButton
            loading={googleSubmitting}
            disabled={busy}
            onPress={() => void handleGoogleSignIn()}
          />
        </View>
      )}

      <AuthSwitchLink
        prompt="New to Mirelune?"
        action="Create account"
        disabled={busy}
        onPress={() => router.replace('/auth/register')}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.three,
  },
  linkCenter: {
    alignSelf: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  linkText: {
    color: Palette.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
