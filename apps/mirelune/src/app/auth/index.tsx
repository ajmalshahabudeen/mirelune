import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useRouter } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import {
  AuthAlert,
  AuthButton,
  AuthSeparator,
  GoogleAuthButton,
} from '@/components/AuthFormControls';
import { AuthShell } from '@/components/AuthShell';
import { UserBlobatar } from '@/components/UserBlobatar';
import { Palette } from '@/constants/theme';
import { completeAuthNavigation } from '@/services/auth-navigation';
import { useAuthStore } from '@/store/useAuthStore';

export default function AuthLandingScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const hasNavigatedRef = useRef(false);
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const user = useAuthStore((s) => s.user);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      hasNavigatedRef.current = false;
      return;
    }
    if (!isFocused) {
      return;
    }
    completeAuthNavigation(router, hasNavigatedRef);
  }, [isFocused, router, user]);

  async function handleGoogleSignIn() {
    if (googleLoading) return;
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      completeAuthNavigation(router, hasNavigatedRef);
    } catch {
      setErrorMsg('Couldn’t sign in with Google. Please try again.');
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <AuthShell
      title="Mirelune account"
      subtitle="Sign in to sync your music library. You can keep listening without an account."
    >
      <View style={styles.heroBox}>
        <UserBlobatar seed={guestSeed} size={74} animate title="Preview avatar" />
        <View style={styles.heroTextWrap}>
          <Text style={styles.heroTitle}>Your avatar</Text>
          <Text style={styles.heroDesc}>
            Your username gives you a unique avatar across devices.
          </Text>
        </View>
      </View>

      {errorMsg ? (
        <AuthAlert variant="destructive" title="Authentication Error" message={errorMsg} />
      ) : null}

      <View style={styles.actions}>
        <AuthButton
          title="Sign in"
          variant="primary"
          disabled={googleLoading}
          onPress={() => router.push('/auth/login')}
          icon={<Ionicons name="log-in-outline" size={17} color={Palette.bg} />}
        />

        <AuthButton
          title="Create account"
          variant="secondary"
          disabled={googleLoading}
          onPress={() => router.push('/auth/register')}
          icon={<Ionicons name="person-add-outline" size={16} color={Palette.text} />}
        />
      </View>

      <AuthSeparator label="OR" />

      <GoogleAuthButton loading={googleLoading} onPress={() => void handleGoogleSignIn()} />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  heroBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Palette.glassInput,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Palette.border,
    padding: 14,
  },
  heroTextWrap: {
    flex: 1,
    gap: 4,
  },
  heroTitle: {
    color: Palette.text,
    fontSize: 14.5,
    fontWeight: '700',
  },
  heroDesc: {
    color: Palette.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    gap: 10,
  },
});
