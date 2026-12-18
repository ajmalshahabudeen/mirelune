import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { StyleSheet, Text, View } from 'react-native';

import {
  AuthAlert,
  AuthButton,
  AuthFormField,
  AuthSeparator,
  AuthSwitchLink,
  GoogleAuthButton,
} from '@/components/AuthFormControls';
import { AuthShell } from '@/components/AuthShell';
import { UserBlobatar } from '@/components/UserBlobatar';
import { Palette, Spacing } from '@/constants/theme';
import { completeAuthNavigation } from '@/services/auth-navigation';
import { registerSchema, type RegisterFormValues } from '@/services/auth-validation';
import { useAuthStore } from '@/store/useAuthStore';

export default function RegisterScreen() {
  const router = useRouter();
  const hasNavigatedRef = useRef(false);
  const registerNormalUser = useAuthStore((s) => s.registerNormalUser);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);

  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const busy = submitting || googleSubmitting;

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

  function finishAuthNavigation() {
    completeAuthNavigation(router, hasNavigatedRef);
  }

  const onSubmit = () =>
    form.handleSubmit(async (values) => {
      if (busy) return;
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
      } catch {
        setErrorMsg('Couldn’t create your account. Check your connection and try again.');
      } finally {
        setSubmitting(false);
      }
    })();

  async function handleGoogleSignIn() {
    if (busy) return;
    setErrorMsg(null);
    setGoogleSubmitting(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      finishAuthNavigation();
    } catch {
      setErrorMsg('Couldn’t sign in with Google. Please try again.');
    } finally {
      setGoogleSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Create a listener profile on your Mirelune server. Admin access requires approval."
    >
      {errorMsg ? (
        <AuthAlert variant="destructive" title="Couldn’t create account" message={errorMsg} />
      ) : null}

      <View style={styles.form}>
        <AuthFormField
          control={form.control}
          name="name"
          label="Full name"
          placeholder="Alex Rivera"
          autoCapitalize="words"
          autoComplete="name"
          onSubmitEditing={() => form.setFocus('username')}
        />

        <AuthFormField
          control={form.control}
          name="username"
          label="Username"
          placeholder="alex"
          autoComplete="username"
          onSubmitEditing={() => form.setFocus('email')}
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
          label="Email address"
          placeholder="you@example.com"
          keyboardType="email-address"
          autoComplete="email"
          onSubmitEditing={() => form.setFocus('password')}
        />

        <AuthFormField
          control={form.control}
          name="password"
          label="Password"
          placeholder="At least 8 characters"
          secureTextEntry
          autoComplete="new-password"
          onSubmitEditing={() => form.setFocus('confirmPassword')}
        />

        <AuthFormField
          control={form.control}
          name="confirmPassword"
          label="Confirm password"
          placeholder="Repeat password"
          secureTextEntry
          autoComplete="new-password"
          returnKeyType="done"
          onSubmitEditing={() => void onSubmit()}
        />

        <AuthButton
          title={submitting ? 'Creating account…' : 'Create account'}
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
      </View>

      <AuthSwitchLink
        prompt="Already have an account?"
        action="Sign in"
        disabled={busy}
        onPress={() => router.replace('/auth/login')}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: Spacing.three,
  },
  previewWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  previewLabel: {
    color: Palette.textSecondary,
    fontSize: 11,
  },
});
