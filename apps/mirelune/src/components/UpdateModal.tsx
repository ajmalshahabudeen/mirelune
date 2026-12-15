import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { Palette, formatBytes } from '@/constants/theme';
import {
  canInstallApkInApp,
  openInstallUnknownAppsSettings,
  openReleasePage,
} from '@/services/app-updates';
import { useUpdateStore } from '@/store/useUpdateStore';

export function UpdateModal() {
  const modalVisible = useUpdateStore((s) => s.modalVisible);
  const status = useUpdateStore((s) => s.status);
  const currentVersion = useUpdateStore((s) => s.currentVersion);
  const availableUpdate = useUpdateStore((s) => s.availableUpdate);
  const progress = useUpdateStore((s) => s.progress);
  const error = useUpdateStore((s) => s.error);
  const installAvailableUpdate = useUpdateStore((s) => s.installAvailableUpdate);
  const cancelDownload = useUpdateStore((s) => s.cancelDownload);
  const closeModal = useUpdateStore((s) => s.closeModal);

  if (!availableUpdate) {
    return null;
  }

  const isDownloading = status === 'downloading';
  const isInstalling = status === 'installing';
  const isBusy = isDownloading || isInstalling;
  const canSideload = canInstallApkInApp();
  const pct = progress ? Math.round(progress.ratio * 100) : 0;

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="fade"
      onRequestClose={() => {
        if (!isBusy) closeModal(false);
      }}
    >
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            if (!isBusy) closeModal(false);
          }}
        />
        <View style={styles.card}>
          <View style={styles.headerRow}>
            <View style={styles.iconCircle}>
              <Ionicons name="cloud-download-outline" size={22} color={Palette.primary} />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={styles.title}>{availableUpdate.title}</Text>
              <Text style={styles.versionMeta}>
                v{currentVersion} → {availableUpdate.tagName}
                {availableUpdate.apkSize ? ` · ${formatBytes(availableUpdate.apkSize)}` : ''}
              </Text>
            </View>
            {!isBusy ? (
              <Pressable
                accessibilityLabel="Close update prompt"
                onPress={() => closeModal(false)}
                style={styles.closeBtn}
              >
                <Ionicons name="close" size={18} color={Palette.textSecondary} />
              </Pressable>
            ) : null}
          </View>

          <ScrollView style={styles.notesBox} contentContainerStyle={styles.notesContent}>
            <Text style={styles.notesText}>
              {availableUpdate.notes ||
                'A new Mirelune release is available on GitHub Releases.'}
            </Text>
          </ScrollView>

          {!canSideload ? (
            <Text style={styles.hintText}>
              {Platform.OS === 'android'
                ? 'In-app APK installation works in standalone preview/release builds (not Expo Go). Open GitHub Releases to download the APK.'
                : 'APK updates apply to Android builds. View the release notes on GitHub.'}
            </Text>
          ) : null}

          {isBusy ? (
            <View style={styles.progressSection}>
              <View style={styles.progressTop}>
                <View style={styles.progressLabelRow}>
                  <ActivityIndicator size="small" color={Palette.primary} />
                  <Text style={styles.progressLabel}>
                    {isInstalling ? 'Opening Android installer…' : `Downloading APK… ${pct}%`}
                  </Text>
                </View>
                {progress && progress.totalBytes > 0 ? (
                  <Text style={styles.progressBytes}>
                    {formatBytes(progress.bytesWritten)} / {formatBytes(progress.totalBytes)}
                  </Text>
                ) : null}
              </View>
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${isInstalling ? 100 : Math.max(4, pct)}%` },
                  ]}
                />
              </View>
            </View>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <View style={styles.primaryActions}>
            {isDownloading ? (
              <Pressable
                onPress={cancelDownload}
                style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Cancel Download</Text>
              </Pressable>
            ) : canSideload ? (
              <Pressable
                disabled={isInstalling}
                onPress={() => void installAvailableUpdate()}
                style={({ pressed }) => [
                  styles.primaryBtn,
                  styles.flexOne,
                  isInstalling && styles.disabledBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {isInstalling ? 'Launching Installer…' : 'Download & Install'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                onPress={() => void openReleasePage(availableUpdate.htmlUrl)}
                style={({ pressed }) => [styles.primaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Ionicons name="open-outline" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Open GitHub Release</Text>
              </Pressable>
            )}
          </View>

          {!isBusy ? (
            <View style={styles.footerRow}>
              <Pressable
                onPress={() => closeModal(true)}
                style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}
              >
                <Text style={styles.textBtnMuted}>Skip {availableUpdate.tagName}</Text>
              </Pressable>

              <View style={styles.footerRight}>
                {Platform.OS === 'android' ? (
                  <Pressable
                    onPress={() => void openInstallUnknownAppsSettings()}
                    style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}
                  >
                    <Text style={styles.textBtnLink}>Install Permission</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => void openReleasePage(availableUpdate.htmlUrl)}
                  style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.textBtnLink}>GitHub</Text>
                </Pressable>
                <Pressable
                  onPress={() => closeModal(false)}
                  style={({ pressed }) => [styles.textBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.textBtnPrimary}>Later</Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: Palette.surfaceElevated,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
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
    backgroundColor: Palette.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: Palette.text,
    fontSize: 16.5,
    fontWeight: '800',
  },
  versionMeta: {
    color: Palette.emerald,
    fontSize: 12.5,
    fontWeight: '700',
  },
  closeBtn: {
    padding: 6,
  },
  notesBox: {
    maxHeight: 170,
    backgroundColor: Palette.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  notesContent: {
    padding: 12,
  },
  notesText: {
    color: Palette.textSecondary,
    fontSize: 12.5,
    lineHeight: 18,
  },
  hintText: {
    color: Palette.amber,
    fontSize: 12,
    lineHeight: 17,
  },
  progressSection: {
    gap: 8,
  },
  progressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  progressLabel: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  progressBytes: {
    color: Palette.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: Palette.card,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: Palette.primary,
  },
  errorText: {
    color: Palette.danger,
    fontSize: 12.5,
    lineHeight: 17,
  },
  primaryActions: {
    flexDirection: 'row',
    gap: 10,
  },
  flexOne: {
    flex: 1,
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  secondaryBtn: {
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
  },
  disabledBtn: {
    opacity: 0.65,
  },
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  footerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textBtn: {
    paddingVertical: 4,
  },
  textBtnMuted: {
    color: Palette.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  textBtnLink: {
    color: Palette.sky,
    fontSize: 12,
    fontWeight: '700',
  },
  textBtnPrimary: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.78,
  },
});
