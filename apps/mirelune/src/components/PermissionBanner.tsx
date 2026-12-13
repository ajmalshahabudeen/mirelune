import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { MotionView } from '@/components/Motion';

import { Palette } from '@/constants/theme';
import { useLibraryStore } from '@/store/useLibraryStore';
import { useSettingsStore } from '@/store/useSettingsStore';

export function PermissionBanner() {
  const localPermission = useLibraryStore((s) => s.localPermission);
  const localScanning = useLibraryStore((s) => s.localScanning);
  const localScannedCount = useLibraryStore((s) => s.localScannedCount);
  const requestLocalPermissionAndScan = useLibraryStore((s) => s.requestLocalPermissionAndScan);
  const dismissed = useSettingsStore((s) => s.permissionBannerDismissed);
  const setDismissed = useSettingsStore((s) => s.setPermissionBannerDismissed);

  if (Platform.OS === 'web') {
    return null;
  }

  if (localScanning) {
    return (
      <MotionView
        from={{ opacity: 0, translateY: -8 }}
        animate={{ opacity: 1, translateY: 0 }}
        transition={{ type: 'timing', duration: 220 }}
        style={styles.scanningBanner}
      >
        <ActivityIndicator size="small" color={Palette.sky} />
        <View style={styles.textWrap}>
          <Text style={styles.title}>Scanning device music in background...</Text>
          <Text style={styles.desc}>
            {localScannedCount > 0
              ? `Indexed ${localScannedCount} audio track${localScannedCount === 1 ? '' : 's'} so far`
              : 'Reading local audio folders...'}
          </Text>
        </View>
      </MotionView>
    );
  }

  if (localPermission.granted || dismissed) {
    return null;
  }

  const blocked = !localPermission.canAskAgain && localPermission.status === 'denied';

  return (
    <MotionView
      from={{ opacity: 0, translateY: -10 }}
      animate={{ opacity: 1, translateY: 0 }}
      transition={{ type: 'spring', damping: 18, stiffness: 180 }}
      style={styles.banner}
    >
      <View style={styles.topRow}>
        <View style={styles.iconCircle}>
          <Ionicons name="folder-open-outline" size={20} color={Palette.primary} />
        </View>
        <View style={styles.textWrap}>
          <Text style={styles.title}>Enable Device Audio Storage Access</Text>
          <Text style={styles.desc}>
            {blocked
              ? 'Storage audio permission was denied. Open system settings so Mirelune can scan offline songs automatically.'
              : 'Allow audio permission so Mirelune scans songs stored on your phone in the background.'}
          </Text>
        </View>
        <Pressable
          accessibilityLabel="Dismiss permission banner"
          onPress={() => setDismissed(true)}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={16} color={Palette.textMuted} />
        </Pressable>
      </View>

      <View style={styles.actionRow}>
        <Pressable
          onPress={() => {
            if (blocked) {
              void Linking.openSettings();
            } else {
              void requestLocalPermissionAndScan();
            }
          }}
          style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
        >
          <Ionicons
            name={blocked ? 'settings-outline' : 'shield-checkmark-outline'}
            size={15}
            color="#FFFFFF"
          />
          <Text style={styles.primaryBtnText}>
            {blocked ? 'Open App Settings' : 'Allow Audio Scan'}
          </Text>
        </Pressable>
      </View>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 16,
    marginBottom: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: Palette.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(249, 78, 38, 0.35)',
    gap: 12,
  },
  scanningBanner: {
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: Palette.skySoft,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.3)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 3,
  },
  title: {
    color: Palette.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  desc: {
    color: Palette.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  closeBtn: {
    padding: 4,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Palette.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.8,
  },
});
