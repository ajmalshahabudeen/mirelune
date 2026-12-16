import { Ionicons } from '@expo/vector-icons';
import { happy } from 'blobatar/expression';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { LogoutConfirmModal } from '@/components/LogoutConfirmModal';
import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors, Palette } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';

export function AccountTopCard() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const status = useAuthStore((s) => s.status);
  const signOut = useAuthStore((s) => s.signOut);
  const [confirmLogoutVisible, setConfirmLogoutVisible] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const isAuthenticated = Boolean(user);
  const displayUsername = user?.username?.trim() || user?.name?.trim() || 'Listener';
  const avatarSeed = user ? user.username?.trim() || user.name?.trim() || user.email : guestSeed;

  async function handleConfirmSignOut() {
    setSigningOut(true);
    try {
      await signOut();
      setConfirmLogoutVisible(false);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <View style={styles.section}>
      <View style={styles.avatarWrap}>
        <UserBlobatar
          seed={avatarSeed}
          size={92}
          animate
          plain
          expression={isAuthenticated ? happy : undefined}
          title={isAuthenticated ? `${displayUsername} avatar` : 'Random guest avatar'}
        />
      </View>

      {isAuthenticated && user ? (
        <View style={styles.identityWrap}>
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
        <View style={styles.identityWrap}>
          <Text style={styles.guestTitle}>Guest Listener</Text>
          <Text style={styles.guestSub} numberOfLines={2}>
            Optional · Sign in with your Mirelune account
          </Text>
        </View>
      )}

      {isAuthenticated && user ? (
        <>
          <Pressable
            accessibilityLabel="Sign out"
            accessibilityRole="button"
            disabled={signingOut}
            onPress={() => setConfirmLogoutVisible(true)}
            style={({ pressed }) => [styles.signOutBtn, pressed && styles.pressed]}
          >
            {signingOut ? (
              <ActivityIndicator size="small" color={Palette.text} />
            ) : (
              <>
                <Ionicons name="log-out-outline" size={15} color={Palette.textSecondary} />
                <Text style={styles.signOutText}>Logout</Text>
              </>
            )}
          </Pressable>

          <LogoutConfirmModal
            visible={confirmLogoutVisible}
            displayUsername={displayUsername}
            avatarSeed={avatarSeed}
            email={user.email}
            signingOut={signingOut}
            onClose={() => setConfirmLogoutVisible(false)}
            onConfirm={() => void handleConfirmSignOut()}
          />
        </>
      ) : (
        <Pressable
          accessibilityLabel="Login"
          accessibilityRole="button"
          onPress={() => router.push('/auth')}
          style={({ pressed }) => [styles.loginBtn, pressed && styles.pressed]}
        >
          {status === 'checking' ? (
            <ActivityIndicator size="small" color={AdminAuthColors.primaryForeground} />
          ) : (
            <Ionicons name="log-in-outline" size={16} color={AdminAuthColors.primaryForeground} />
          )}
          <Text style={styles.loginText}>Login</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    alignItems: 'center',
    paddingTop: 6,
    paddingBottom: 8,
    paddingHorizontal: 12,
    gap: 10,
  },
  avatarWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  identityWrap: {
    alignItems: 'center',
    gap: 3,
    maxWidth: '100%',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    maxWidth: '100%',
  },
  usernameText: {
    color: Palette.text,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.3,
    flexShrink: 1,
    textAlign: 'center',
  },
  rolePill: {
    backgroundColor: AdminAuthColors.primarySoft,
    borderWidth: 1,
    borderColor: AdminAuthColors.primaryBorder,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  rolePillText: {
    color: AdminAuthColors.primaryBright,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  emailText: {
    color: Palette.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  guestTitle: {
    color: Palette.text,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.25,
    textAlign: 'center',
  },
  guestSub: {
    color: Palette.textSecondary,
    fontSize: 12.5,
    lineHeight: 17,
    textAlign: 'center',
  },
  loginBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: AdminAuthColors.primary,
    borderRadius: 999,
    paddingHorizontal: 22,
    minHeight: 40,
  },
  loginText: {
    color: AdminAuthColors.primaryForeground,
    fontSize: 13.5,
    fontWeight: '800',
  },
  signOutBtn: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 999,
    paddingHorizontal: 18,
    minHeight: 38,
  },
  signOutText: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
