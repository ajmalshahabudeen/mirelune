import { Ionicons } from '@expo/vector-icons';
import { happy } from 'blobatar/expression';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors, Palette } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';

export function AccountTopCard() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const status = useAuthStore((s) => s.status);
  const signOut = useAuthStore((s) => s.signOut);
  const [signingOut, setSigningOut] = useState(false);

  const isAuthenticated = Boolean(user);
  const displayUsername = user?.username?.trim() || user?.name?.trim() || 'Listener';
  const avatarSeed = user ? user.username?.trim() || user.name?.trim() || user.email : guestSeed;

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.card}>
      <View style={styles.row}>
        <UserBlobatar
          seed={avatarSeed}
          size={52}
          animate
          expression={isAuthenticated ? happy : undefined}
          title={isAuthenticated ? `${displayUsername} avatar` : 'Random guest avatar'}
        />

        {isAuthenticated && user ? (
          <View style={styles.infoWrap}>
            <View style={styles.nameRow}>
              <Text style={styles.usernameText} numberOfLines={1}>
                {displayUsername}
              </Text>
              {user.role === 'admin' ? (
                <View style={styles.rolePill}>
                  <Text style={styles.rolePillText}>ADMIN</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.emailText} numberOfLines={1}>
              {user.email}
            </Text>
          </View>
        ) : (
          <View style={styles.infoWrap}>
            <Text style={styles.guestTitle}>Guest Listener</Text>
            <Text style={styles.guestSub} numberOfLines={2}>
              Optional · Sign in with your Mirelune account
            </Text>
          </View>
        )}

        {isAuthenticated ? (
          <Pressable
            accessibilityLabel="Sign out"
            disabled={signingOut}
            onPress={() => void handleSignOut()}
            style={({ pressed }) => [styles.signOutBtn, pressed && styles.pressed]}
          >
            {signingOut ? (
              <ActivityIndicator size="small" color={Palette.text} />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={15} color={Palette.text} />
                <Text style={styles.signOutText}>Logout</Text>
              </>
            )}
          </Pressable>
        ) : (
          <Pressable
            accessibilityLabel="Login"
            onPress={() => router.push('/auth')}
            style={({ pressed }) => [styles.loginBtn, pressed && styles.pressed]}
          >
            {status === 'checking' ? (
              <ActivityIndicator size="small" color={AdminAuthColors.primaryForeground} />
            ) : (
              <Ionicons name="log-in-outline" size={15} color={AdminAuthColors.primaryForeground} />
            )}
            <Text style={styles.loginText}>Login</Text>
          </Pressable>
        )}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: AdminAuthColors.card,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  infoWrap: {
    flex: 1,
    gap: 2,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  usernameText: {
    color: AdminAuthColors.foreground,
    fontSize: 15.5,
    fontWeight: '700',
    flexShrink: 1,
  },
  rolePill: {
    backgroundColor: AdminAuthColors.primarySoft,
    borderWidth: 1,
    borderColor: AdminAuthColors.primaryBorder,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  rolePillText: {
    color: AdminAuthColors.primaryBright,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  emailText: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12.5,
  },
  guestTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 14.5,
    fontWeight: '700',
  },
  guestSub: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    lineHeight: 16,
  },
  loginBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AdminAuthColors.primary,
    borderRadius: 11,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  loginText: {
    color: AdminAuthColors.primaryForeground,
    fontSize: 13,
    fontWeight: '700',
  },
  signOutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  signOutText: {
    color: AdminAuthColors.foreground,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
