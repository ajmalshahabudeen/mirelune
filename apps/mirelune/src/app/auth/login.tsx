import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import {
  AuthAlert,
  AuthButton,
  AuthFormField,
  AuthSeparator,
  GoogleAuthButton,
} from '@/components/AuthFormControls';
import { AuthShell } from '@/components/AuthShell';
import { AdminAuthColors } from '@/constants/theme';
import {
  loginSchema,
  twoFactorSchema,
  type LoginFormValues,
  type TwoFactorFormValues,
} from '@/services/auth-validation';
import { useAuthStore } from '@/store/useAuthStore';

export default function LoginScreen() {
  const router = useRouter();
  const adminUrl = useAuthStore((s) => s.adminUrl);
  const discoverAdminServer = useAuthStore((s) => s.discoverAdminServer);
  const signInWithPassword = useAuthStore((s) => s.signInWithPassword);
  const verifyTwoFactor = useAuthStore((s) => s.verifyTwoFactor);
  const sendTwoFactorEmailOtp = useAuthStore((s) => s.sendTwoFactorEmailOtp);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);

  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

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

  useEffect(() => {
    if (!adminUrl) {
      void discoverAdminServer();
    }
  }, [adminUrl, discoverAdminServer]);

  function finishLoginNavigation() {
    if (router.canDismiss()) {
      router.dismissAll();
    }
    router.replace('/(tabs)/settings');
  }

  const onLoginSubmit = loginForm.handleSubmit(async (values) => {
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
        setInfoMsg('Two-factor authentication is enabled on your account.');
        return;
      }
      finishLoginNavigation();
    } finally {
      setSubmitting(false);
    }
  });

  const onTwoFactorSubmit = twoFactorForm.handleSubmit(async (values) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await verifyTwoFactor(values.code);
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      finishLoginNavigation();
    } finally {
      setSubmitting(false);
    }
  });

  async function handleSendEmailTwoFactorOtp() {
    setErrorMsg(null);
    setInfoMsg(null);
    const res = await sendTwoFactorEmailOtp();
    if (!res.ok) {
      setErrorMsg(res.error ?? 'Could not send 2FA email OTP.');
    } else {
      setInfoMsg('Security code sent to your email address.');
    }
  }

  async function handleGoogleSignIn() {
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
    } finally {
      setGoogleSubmitting(false);
    }
  }

  const busy = submitting || googleSubmitting;

  return (
    <AuthShell
      title="Sign in to Mirelune"
      subtitle="Use your username or email and password, or continue with Google."
    >
      {errorMsg ? (
        <AuthAlert variant="destructive" title="Authentication Error" message={errorMsg} />
      ) : null}

      {infoMsg ? (
        <AuthAlert variant="info" title="Verification Required" message={infoMsg} />
      ) : null}

      {twoFactorRequired ? (
        <Animated.View entering={FadeInUp.duration(220)} style={styles.form}>
          <AuthFormField
            control={twoFactorForm.control}
            name="code"
            label="6-Digit Authenticator or Email Code"
            placeholder="123456"
            keyboardType="number-pad"
            maxLength={6}
            returnKeyType="done"
            onSubmitEditing={() => void onTwoFactorSubmit()}
          />

          <AuthButton
            title={submitting ? 'Verifying...' : 'Verify & Sign In'}
            loading={submitting}
            disabled={busy}
            onPress={() => void onTwoFactorSubmit()}
          />

          <Pressable
            disabled={busy}
            onPress={() => void handleSendEmailTwoFactorOtp()}
            style={({ pressed }) => [styles.linkCenter, pressed && styles.pressed]}
          >
            <Text style={styles.linkText}>Send 2FA code to email instead</Text>
          </Pressable>
        </Animated.View>
      ) : (
        <Animated.View entering={FadeInUp.duration(220)} style={styles.form}>
          <AuthFormField
            control={loginForm.control}
            name="identifier"
            label="Email or Username"
            placeholder="you@example.com or username"
            autoComplete="username"
            keyboardType="email-address"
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
            title={submitting ? 'Signing in...' : 'Sign In'}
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
        </Animated.View>
      )}

      <View style={styles.footerRow}>
        <Text style={styles.footerMuted}>Need a Mirelune account? </Text>
        <Pressable
          disabled={busy}
          onPress={() => router.replace('/auth/register')}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.footerLink}>Create account</Text>
        </Pressable>
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 14,
  },
  linkCenter: {
    alignSelf: 'center',
    paddingVertical: 4,
  },
  linkText: {
    color: AdminAuthColors.primaryBright,
    fontSize: 12.5,
    fontWeight: '600',
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    paddingTop: 4,
  },
  footerMuted: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12.5,
  },
  footerLink: {
    color: AdminAuthColors.primaryBright,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
