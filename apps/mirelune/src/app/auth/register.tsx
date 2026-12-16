import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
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
import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors } from '@/constants/theme';
import {
  registerSchema,
  type RegisterFormValues,
} from '@/services/auth-validation';
import { useAuthStore } from '@/store/useAuthStore';

export default function RegisterScreen() {
  const router = useRouter();
  const adminUrl = useAuthStore((s) => s.adminUrl);
  const discoverAdminServer = useAuthStore((s) => s.discoverAdminServer);
  const registerNormalUser = useAuthStore((s) => s.registerNormalUser);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);

  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const form = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      name: '',
      username: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  });

  const watchedUsername = useWatch({
    control: form.control,
    name: 'username',
  });

  useEffect(() => {
    if (!adminUrl) {
      void discoverAdminServer();
    }
  }, [adminUrl, discoverAdminServer]);

  function finishAuthNavigation() {
    if (router.canDismiss()) {
      router.dismissAll();
    }
    router.replace('/(tabs)/settings');
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await registerNormalUser({
        name: values.name,
        username: values.username,
        email: values.email,
        password: values.password,
      });
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      finishAuthNavigation();
    } finally {
      setSubmitting(false);
    }
  });

  async function handleGoogleSignIn() {
    setErrorMsg(null);
    setGoogleSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      finishAuthNavigation();
    } finally {
      setGoogleSubmitting(false);
    }
  }

  const busy = submitting || googleSubmitting;

  return (
    <AuthShell
      title="Create Account"
      subtitle="Register a standard Mirelune listener account for the mobile app."
    >
      <AuthAlert
        variant="info"
        title="Standard App Account"
        message="This creates a normal listener account for the mobile app. Admin dashboard access requires administrator approval."
      />

      {errorMsg ? (
        <AuthAlert variant="destructive" title="Registration Failed" message={errorMsg} />
      ) : null}

      <Animated.View entering={FadeInUp.duration(220)} style={styles.form}>
        <AuthFormField
          control={form.control}
          name="name"
          label="Full Name"
          placeholder="Ajmal"
          autoCapitalize="words"
          autoComplete="name"
        />

        <AuthFormField
          control={form.control}
          name="username"
          label="Username"
          placeholder="ajmal"
          autoComplete="username"
          labelRight={
            <View style={styles.previewWrap}>
              <Text style={styles.previewLabel}>Avatar</Text>
              <UserBlobatar
                seed={watchedUsername?.trim() || 'mirelune-user'}
                size={24}
                animate={false}
              />
            </View>
          }
        />

        <AuthFormField
          control={form.control}
          name="email"
          label="Email Address"
          placeholder="you@example.com"
          keyboardType="email-address"
          autoComplete="email"
        />

        <AuthFormField
          control={form.control}
          name="password"
          label="Password"
          placeholder="At least 8 characters"
          secureTextEntry
          autoComplete="new-password"
        />

        <AuthFormField
          control={form.control}
          name="confirmPassword"
          label="Confirm Password"
          placeholder="Repeat password"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={() => void onSubmit()}
        />

        <AuthButton
          title={submitting ? 'Creating account...' : 'Create Account'}
          loading={submitting}
          disabled={busy}
          onPress={() => void onSubmit()}
        />

        <AuthSeparator label="OR" />

        <GoogleAuthButton
          loading={googleSubmitting}
          disabled={busy}
          onPress={() => void handleGoogleSignIn()}
        />
      </Animated.View>

      <View style={styles.footerRow}>
        <Text style={styles.footerMuted}>Already have an account? </Text>
        <Pressable
          disabled={busy}
          onPress={() => router.replace('/auth/login')}
          style={({ pressed }) => pressed && styles.pressed}
        >
          <Text style={styles.footerLink}>Sign in</Text>
        </Pressable>
      </View>
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: 13,
  },
  previewWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewLabel: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 11,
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
