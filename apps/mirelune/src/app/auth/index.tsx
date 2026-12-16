import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';

import {
  AuthAlert,
  AuthButton,
  AuthSeparator,
  GoogleAuthButton,
} from '@/components/AuthFormControls';
import { AuthShell } from '@/components/AuthShell';
import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';

export default function AuthLandingScreen() {
  const router = useRouter();
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const user = useAuthStore((s) => s.user);
  const adminUrl = useAuthStore((s) => s.adminUrl);
  const discoverAdminServer = useAuthStore((s) => s.discoverAdminServer);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const [googleLoading, setGoogleLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  useEffect(() => {
    if (!adminUrl) {
      void discoverAdminServer();
    }
  }, [adminUrl, discoverAdminServer]);

  useEffect(() => {
    if (user) {
      if (router.canDismiss()) {
        router.dismissAll();
      }
      router.replace('/(tabs)/settings');
    }
  }, [router, user]);

  async function handleGoogleSignIn() {
    setErrorMsg(null);
    setGoogleLoading(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setErrorMsg(res.error);
        return;
      }
      if (router.canDismiss()) {
        router.dismissAll();
      }
      router.replace('/(tabs)/settings');
    } finally {
      setGoogleLoading(false);
    }
  }

  return (
    <AuthShell
      title="Mirelune Account"
      subtitle="Optional sign-in using your Mirelune Admin server. Offline and server music continue working without an account."
    >
      <Animated.View entering={FadeInUp.duration(240)} style={styles.heroBox}>
        <UserBlobatar seed={guestSeed} size={74} animate title="Preview avatar" />
        <View style={styles.heroTextWrap}>
          <Text style={styles.heroTitle}>Your Blobatar Identity</Text>
          <Text style={styles.heroDesc}>
            Sign in with an existing account or register a new listener profile. Your username generates your matching Blobatar.
          </Text>
        </View>
      </Animated.View>

      {errorMsg ? (
        <AuthAlert variant="destructive" title="Authentication Error" message={errorMsg} />
      ) : null}

      <View style={styles.actions}>
        <AuthButton
          title="Login"
          variant="primary"
          disabled={googleLoading}
          onPress={() => router.push('/auth/login')}
          icon={
            <Ionicons
              name="log-in-outline"
              size={17}
              color={AdminAuthColors.primaryForeground}
            />
          }
        />

        <AuthButton
          title="Create Account"
          variant="secondary"
          disabled={googleLoading}
          onPress={() => router.push('/auth/register')}
          icon={
            <Ionicons
              name="person-add-outline"
              size={16}
              color={AdminAuthColors.foreground}
            />
          }
        />
      </View>

      <AuthSeparator label="OR" />

      <GoogleAuthButton
        loading={googleLoading}
        onPress={() => void handleGoogleSignIn()}
      />
    </AuthShell>
  );
}

const styles = StyleSheet.create({
  heroBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: AdminAuthColors.cardInner,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    padding: 14,
  },
  heroTextWrap: {
    flex: 1,
    gap: 4,
  },
  heroTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 14.5,
    fontWeight: '700',
  },
  heroDesc: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    lineHeight: 17,
  },
  actions: {
    gap: 10,
  },
});
