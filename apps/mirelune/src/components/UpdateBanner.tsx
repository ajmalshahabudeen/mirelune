import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Palette } from '@/constants/theme';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUpdateStore } from '@/store/useUpdateStore';

export function UpdateBanner() {
  const availableUpdate = useUpdateStore((s) => s.availableUpdate);
  const status = useUpdateStore((s) => s.status);
  const progress = useUpdateStore((s) => s.progress);
  const openModal = useUpdateStore((s) => s.openModal);
  const dismissedUpdateTag = useSettingsStore((s) => s.dismissedUpdateTag);
  const setDismissedUpdateTag = useSettingsStore((s) => s.setDismissedUpdateTag);

  if (!availableUpdate || dismissedUpdateTag === availableUpdate.tagName) {
    return null;
  }

  const isDownloading = status === 'downloading';
  const pct = progress ? Math.round(progress.ratio * 100) : 0;

  return (
    <Pressable
      onPress={openModal}
      style={({ pressed }) => [styles.banner, pressed && styles.pressed]}
    >
      <View style={styles.iconWrap}>
        <Ionicons name="arrow-up-circle-outline" size={20} color={Palette.emerald} />
      </View>
      <View style={styles.textWrap}>
        <Text style={styles.title}>
          {isDownloading
            ? `Downloading ${availableUpdate.tagName} (${pct}%)`
            : `Update available: ${availableUpdate.tagName}`}
        </Text>
        <Text style={styles.desc} numberOfLines={1}>
          {isDownloading
            ? 'Tap to view download progress'
            : 'Tap to install the latest GitHub Release'}
        </Text>
      </View>
      {!isDownloading ? (
        <Pressable
          accessibilityLabel="Skip update banner"
          hitSlop={8}
          onPress={(event) => {
            event.stopPropagation();
            setDismissedUpdateTag(availableUpdate.tagName);
          }}
          style={styles.closeBtn}
        >
          <Ionicons name="close" size={16} color={Palette.textMuted} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 14,
    backgroundColor: Palette.emeraldSoft,
    borderWidth: 1,
    borderColor: 'rgba(30, 215, 96, 0.3)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(30, 215, 96, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 1,
  },
  title: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  desc: {
    color: Palette.textSecondary,
    fontSize: 11.5,
  },
  closeBtn: {
    padding: 4,
  },
  pressed: {
    opacity: 0.82,
  },
});
