import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { UserBlobatar } from '@/components/UserBlobatar';
import { AdminAuthColors } from '@/constants/theme';
import { useAuthStore } from '@/store/useAuthStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaylistStore } from '@/store/playlist-store';

interface SyncAuthPromptModalProps {
  visible: boolean;
  onClose: () => void;
  onSignIn: () => void;
}

export function SyncAuthPromptModal({
  visible,
  onClose,
  onSignIn,
}: SyncAuthPromptModalProps) {
  const guestSeed = useAuthStore((s) => s.guestSeed);
  const likesCount = useLibraryStore((s) => s.favoriteIds.length);
  const playlistsCount = usePlaylistStore((s) => s.playlists.length);

  const deviceSummary =
    likesCount > 0 || playlistsCount > 0
      ? `${likesCount} ${likesCount === 1 ? 'liked song' : 'liked songs'} · ${playlistsCount} ${
          playlistsCount === 1 ? 'playlist' : 'playlists'
        } ready to sync`
      : 'Likes and playlists will sync automatically once signed in';

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          accessibilityLabel="Close sign in prompt"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconCircle}>
              <Ionicons name="sync-outline" size={20} color={AdminAuthColors.primaryBright} />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>Sign in to sync</Text>
              <Text style={styles.subtitle}>Mirelune Account Sync</Text>
            </View>
            <Pressable
              accessibilityLabel="Dismiss"
              onPress={onClose}
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={18} color={AdminAuthColors.mutedForeground} />
            </Pressable>
          </View>

          <Text style={styles.bodyText}>
            Your likes and playlists are saved on this device. Sign in to back them up and sync them with your Mirelune server across devices.
          </Text>

          <View style={styles.summaryBox}>
            <UserBlobatar seed={guestSeed} size={34} animate={false} title="Device listener" />
            <View style={styles.summaryTextWrap}>
              <Text style={styles.summaryTitle}>On this device</Text>
              <Text style={styles.summarySub} numberOfLines={2}>
                {deviceSummary}
              </Text>
            </View>
          </View>

          <View style={styles.actionsRow}>
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [
                styles.secondaryBtn,
                styles.flexOne,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.secondaryBtnText}>Not now</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={onSignIn}
              style={({ pressed }) => [
                styles.primaryBtn,
                styles.flexOne,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name="log-in-outline"
                size={16}
                color={AdminAuthColors.primaryForeground}
              />
              <Text style={styles.primaryBtnText}>Sign In</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: AdminAuthColors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    padding: 18,
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: AdminAuthColors.primarySoft,
    borderWidth: 1,
    borderColor: AdminAuthColors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: AdminAuthColors.foreground,
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    color: AdminAuthColors.primaryBright,
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 6,
    borderRadius: 10,
  },
  bodyText: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 13.5,
    lineHeight: 20,
  },
  summaryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  summaryTextWrap: {
    flex: 1,
    gap: 2,
  },
  summaryTitle: {
    color: AdminAuthColors.foreground,
    fontSize: 13,
    fontWeight: '700',
  },
  summarySub: {
    color: AdminAuthColors.mutedForeground,
    fontSize: 12,
    lineHeight: 16,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  flexOne: {
    flex: 1,
  },
  secondaryBtn: {
    backgroundColor: AdminAuthColors.secondary,
    borderWidth: 1,
    borderColor: AdminAuthColors.inputBorder,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: AdminAuthColors.secondaryForeground,
    fontSize: 13.5,
    fontWeight: '700',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: AdminAuthColors.primary,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    color: AdminAuthColors.primaryForeground,
    fontSize: 13.5,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
  },
});
