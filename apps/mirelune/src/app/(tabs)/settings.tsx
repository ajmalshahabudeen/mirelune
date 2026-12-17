import { Ionicons } from '@expo/vector-icons';
import { isRunningInExpoGo } from 'expo';
import { BatteryState } from 'expo-battery';
import { Link, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AccountTopCard } from '@/components/AccountTopCard';
import { scanProgressEntrance } from '@/components/Motion';
import { SyncAuthPromptModal } from '@/components/SyncAuthPromptModal';
import { BottomTabInset, MiniPlayerHeight, Palette, formatBytes } from '@/constants/theme';
import {
  canInstallApkInApp,
  openInstallUnknownAppsSettings,
  openReleasePage,
} from '@/services/app-updates';
import {
  openBatteryOptimizationSettings,
  refreshBatteryDiagnostics,
  setupNotificationSystem,
} from '@/services/backgroundTasks';
import { useConnectionStore } from '@/store/useConnectionStore';
import { canSaveOffline, pickOfflineFolder, type OfflineFolder } from '@/services/offline-songs';
import { triggerHaptic } from '@/services/haptics';
import { syncLibraryNow } from '@/services/library-sync';
import { useAuthStore } from '@/store/useAuthStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSyncStore } from '@/store/useSyncStore';
import { useSystemStore } from '@/store/useSystemStore';
import { useUpdateStore } from '@/store/useUpdateStore';
import type { ConnectionPreference } from '@/types/music';

const TIMEOUT_PRESETS = [10, 20, 30, 60];

export default function SettingsScreen() {
  const serverPort = useSettingsStore((s) => s.serverPort);
  const privateServerUrl = useSettingsStore((s) => s.privateServerUrl);
  const publicServerUrl = useSettingsStore((s) => s.publicServerUrl);
  const adminServerUrl = useSettingsStore((s) => s.adminServerUrl);
  const connectionPreference = useSettingsStore((s) => s.connectionPreference);
  const autoScanLanOnOpen = useSettingsStore((s) => s.autoScanLanOnOpen);
  const backgroundSyncEnabled = useSettingsStore((s) => s.backgroundSyncEnabled);
  const streamOnCellular = useSettingsStore((s) => s.streamOnCellular);
  const streamTimeoutSeconds = useSettingsStore((s) => s.streamTimeoutSeconds);
  const hapticsEnabled = useSettingsStore((s) => s.hapticsEnabled);
  const autoCheckUpdates = useSettingsStore((s) => s.autoCheckUpdates);

  const setServerPort = useSettingsStore((s) => s.setServerPort);
  const setConnectionPreference = useSettingsStore((s) => s.setConnectionPreference);
  const setAutoScanLanOnOpen = useSettingsStore((s) => s.setAutoScanLanOnOpen);
  const setBackgroundSyncEnabled = useSettingsStore((s) => s.setBackgroundSyncEnabled);
  const setStreamOnCellular = useSettingsStore((s) => s.setStreamOnCellular);
  const setStreamTimeoutSeconds = useSettingsStore((s) => s.setStreamTimeoutSeconds);
  const setHapticsEnabled = useSettingsStore((s) => s.setHapticsEnabled);
  const setPermissionBannerDismissed = useSettingsStore((s) => s.setPermissionBannerDismissed);
  const setAutoCheckUpdates = useSettingsStore((s) => s.setAutoCheckUpdates);

  const status = useConnectionStore((s) => s.status);
  const wsStatus = useConnectionStore((s) => s.wsStatus);
  const mode = useConnectionStore((s) => s.mode);
  const activeUrl = useConnectionStore((s) => s.activeUrl);
  const localIp = useConnectionStore((s) => s.localIp);
  const health = useConnectionStore((s) => s.health);
  const scanProgress = useConnectionStore((s) => s.scanProgress);
  const lastError = useConnectionStore((s) => s.lastError);
  const connectAndScan = useConnectionStore((s) => s.connectAndScan);
  const testAndSaveUrl = useConnectionStore((s) => s.testAndSaveUrl);

  const localPermission = useLibraryStore((s) => s.localPermission);
  const localTracks = useLibraryStore((s) => s.localTracks);
  const deviceFolders = useLibraryStore((s) => s.deviceFolders);
  const filters = useLibraryStore((s) => s.songFilters);
  const setFilters = useLibraryStore((s) => s.setSongFilters);
  const offlineFolder = useSettingsStore((s) => s.offlineFolder);
  const setOfflineFolder = useSettingsStore((s) => s.setOfflineFolder);
  const localError = useLibraryStore((s) => s.localError);
  const setDeviceFolderEnabled = useLibraryStore((s) => s.setDeviceFolderEnabled);
  const serverTracks = useLibraryStore((s) => s.serverTracks);
  const localScanning = useLibraryStore((s) => s.localScanning);
  const requestLocalPermissionAndScan = useLibraryStore((s) => s.requestLocalPermissionAndScan);
  const checkLocalPermissionAndScan = useLibraryStore((s) => s.checkLocalPermissionAndScan);

  const batteryLevel = useSystemStore((s) => s.batteryLevel);
  const batteryState = useSystemStore((s) => s.batteryState);
  const lowPowerMode = useSystemStore((s) => s.lowPowerMode);
  const batteryOptimizationEnabled = useSystemStore((s) => s.batteryOptimizationEnabled);
  const notificationPermissionGranted = useSystemStore((s) => s.notificationPermissionGranted);
  const backgroundTaskRegistered = useSystemStore((s) => s.backgroundTaskRegistered);

  const updateStatus = useUpdateStore((s) => s.status);
  const currentAppVersion = useUpdateStore((s) => s.currentVersion);
  const availableUpdate = useUpdateStore((s) => s.availableUpdate);
  const updateProgress = useUpdateStore((s) => s.progress);
  const updateError = useUpdateStore((s) => s.error);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const openUpdateModal = useUpdateStore((s) => s.openModal);

  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const router = useRouter();
  const authUser = useAuthStore((s) => s.user);
  const authStatus = useAuthStore((s) => s.status);
  const discoverAdminServer = useAuthStore((s) => s.discoverAdminServer);

  const syncingLibrary = useSyncStore((s) => s.syncing);
  const pendingLikes = useSyncStore((s) => s.pendingLikes);
  const pendingPlaylists = useSyncStore((s) => s.pendingPlaylists);
  const manualSyncNotice = useSyncStore((s) => s.manualNotice);
  const syncError = useSyncStore((s) => s.lastSyncError);
  const setManualSyncNotice = useSyncStore((s) => s.setManualNotice);

  const pendingSyncCount =
    Object.keys(pendingLikes).length + Object.keys(pendingPlaylists).length;

  const [portDraft, setPortDraft] = useState<string | null>(null);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [choosingFolder, setChoosingFolder] = useState(false);
  const downloadsLabel = Platform.OS === 'ios' ? 'Files / Mirelune / Downloads' : 'Downloads';
  const [privateDraft, setPrivateDraft] = useState<string | null>(null);
  const [publicDraft, setPublicDraft] = useState<string | null>(null);
  const [adminDraft, setAdminDraft] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [syncAuthModalVisible, setSyncAuthModalVisible] = useState(false);

  const portInput = portDraft ?? String(serverPort);
  const privateInput = privateDraft ?? privateServerUrl;
  const publicInput = publicDraft ?? publicServerUrl;
  const adminInput = adminDraft ?? adminServerUrl;

  useEffect(() => {
    void refreshBatteryDiagnostics();
  }, []);

  useEffect(() => {
    if (!manualSyncNotice || syncingLibrary) return;
    const timer = setTimeout(() => {
      setManualSyncNotice(null);
    }, 5000);
    return () => clearTimeout(timer);
  }, [manualSyncNotice, setManualSyncNotice, syncingLibrary]);

  const bottomPad = BottomTabInset + (currentTrack ? MiniPlayerHeight + 24 : 24);
  const batteryPct = batteryLevel >= 0 ? `${Math.round(batteryLevel * 100)}%` : 'N/A';

  function confirmFolder(folder: OfflineFolder | null) {
    Alert.alert(
      'Change offline save location?',
      `Save new songs to ${folder?.label ?? downloadsLabel}? Existing songs will stay where they are.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use folder', onPress: () => setOfflineFolder(folder) },
      ],
    );
  }

  async function chooseFolder() {
    setChoosingFolder(true);
    try {
      const folder = await pickOfflineFolder();
      if (folder) confirmFolder(folder);
    } catch {
      Alert.alert('Could not access folder', 'Please choose a writable folder on your device.');
    } finally {
      setChoosingFolder(false);
    }
  }

  function commitPort() {
    const parsed = Number(portInput.replace(/[^\d]/g, ''));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 65535) {
      setServerPort(parsed);
      setPortDraft(null);
      return parsed;
    }
    setPortDraft(null);
    return serverPort;
  }

  async function handleSavePrivate() {
    commitPort();
    const ok = await testAndSaveUrl(privateInput, 'private');
    setPrivateDraft(null);
    setFeedback(
      ok
        ? 'Private LAN server verified and connected.'
        : 'Private URL saved, but server is currently unreachable.',
    );
  }

  async function handleSavePublic() {
    const ok = await testAndSaveUrl(publicInput, 'public');
    setPublicDraft(null);
    setFeedback(
      ok
        ? 'Public server URL verified and saved.'
        : publicInput.trim()
          ? 'Public URL saved for remote fallback.'
          : 'Cleared public server URL.',
    );
  }

  async function handleSaveAdmin() {
    const resolved = await discoverAdminServer({ customUrl: adminInput, saveUrl: true });
    setAdminDraft(null);
    setFeedback(
      resolved
        ? `Server auth connected at ${resolved}.`
        : adminInput.trim()
          ? 'Auth server URL saved, but /api/health did not respond yet.'
          : 'Cleared custom Auth server URL (using auto-discovery).',
    );
  }

  async function handleLanRadar() {
    commitPort();
    setFeedback(null);
    const url = await connectAndScan({ forceLanScan: true });
    if (url) {
      setPrivateDraft(null);
    }
    setFeedback(
      url
        ? `Discovered and connected to ${url}`
        : 'No Mirelune server responded on local network.',
    );
  }

  async function handleManualSync() {
    if (!authUser && authStatus === 'unauthenticated') {
      setSyncAuthModalVisible(true);
      return;
    }
    const res = await syncLibraryNow({ reason: 'manual' });
    if (res.requiresAuth) {
      setSyncAuthModalVisible(true);
    }
  }

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: bottomPad }]}>
        <View style={styles.pageHeader}>
          <Text style={styles.pageTitle}>Settings</Text>
        </View>

        <AccountTopCard />

        <View style={styles.musicActions}>
          <Link href="/upload" asChild>
            <Pressable accessibilityLabel="Upload songs" style={styles.uploadButton}>
              <Ionicons name="cloud-upload-outline" size={17} color={Palette.primary} />
              <Text style={styles.uploadLabel}>Upload songs</Text>
            </Pressable>
          </Link>
          <View style={styles.downloadSyncPair}>
            <Link href="/download" asChild>
              <Pressable accessibilityLabel="Download music online" style={styles.uploadButton}>
                <Ionicons name="cloud-download-outline" size={17} color={Palette.primary} />
                <Text style={styles.uploadLabel}>Download music online</Text>
              </Pressable>
            </Link>
            <Pressable
              accessibilityLabel="Sync likes and playlists"
              accessibilityRole="button"
              accessibilityState={{ busy: syncingLibrary }}
              disabled={syncingLibrary}
              onPress={() => void handleManualSync()}
              style={({ pressed }) => [
                styles.syncIconButton,
                pendingSyncCount > 0 && styles.syncIconButtonPending,
                pressed && !syncingLibrary && styles.pressed,
              ]}
            >
              {syncingLibrary ? (
                <ActivityIndicator size="small" color={Palette.primary} />
              ) : (
                <Ionicons
                  name="sync-outline"
                  size={19}
                  color={
                    syncError
                      ? Palette.danger
                      : pendingSyncCount > 0
                        ? Palette.amber
                        : authUser
                          ? Palette.primary
                          : Palette.textSecondary
                  }
                />
              )}
              {!syncingLibrary && pendingSyncCount > 0 ? (
                <View style={styles.syncPendingDot} />
              ) : null}
            </Pressable>
          </View>
        </View>

        {manualSyncNotice || syncError ? (
          <Text style={[styles.syncNotice, syncError ? styles.errorText : styles.feedbackText]}>
            {manualSyncNotice ?? syncError}
          </Text>
        ) : null}

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="radio-outline" size={18} color={Palette.primary} />
              <Text style={styles.cardTitle}>Server Connection</Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor:
                    status === 'connected'
                      ? Palette.emeraldSoft
                      : status === 'scanning'
                        ? Palette.amberSoft
                        : Palette.glassControl,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  {
                    color:
                      status === 'connected'
                        ? Palette.emerald
                        : status === 'scanning'
                          ? Palette.amber
                          : Palette.textSecondary,
                  },
                ]}
              >
                {status === 'scanning'
                  ? 'SCANNING'
                  : mode === 'lan'
                    ? 'LAN ACTIVE'
                    : mode === 'public'
                      ? 'PUBLIC ACTIVE'
                      : 'OFFLINE'}
              </Text>
            </View>
          </View>

          <Text style={styles.infoLine}>
            Active endpoint: <Text style={styles.mono}>{activeUrl ?? 'None (Device only)'}</Text>
          </Text>
          <Text style={styles.infoLine}>
            Device Wi-Fi IP: <Text style={styles.mono}>{localIp ?? 'Unavailable'}</Text>
            {activeUrl ? ` · Indexed: ${serverTracks.length} tracks` : ''}
          </Text>

          {health ? (
            <View style={styles.healthChips}>
              <HealthPill label="FastAPI" ok />
              <HealthPill label="Postgres" ok={Boolean(health.postgres?.ok)} />
              <HealthPill label="Redis" ok={Boolean(health.redis?.ok)} />
              <HealthPill label="Dramatiq" ok={Boolean(health.dramatiq?.ready)} />
              <HealthPill label="WebSocket" ok={wsStatus === 'connected'} />
              <HealthPill label="S3 Cloud" ok={Boolean(health.s3?.active)} />
            </View>
          ) : null}

          {status === 'scanning' && scanProgress ? (
            <Animated.View entering={scanProgressEntrance} style={styles.scanProgressBox}>
              <ActivityIndicator size="small" color={Palette.amber} />
              <View style={styles.flexOne}>
                <Text style={styles.scanProgressTitle}>{scanProgress.phase}</Text>
                <Text style={styles.scanProgressSub}>
                  {scanProgress.scanned}/{scanProgress.total}
                  {scanProgress.currentHost ? ` · ${scanProgress.currentHost}` : ''}
                </Text>
              </View>
            </Animated.View>
          ) : null}

          {feedback ? <Text style={styles.feedbackText}>{feedback}</Text> : null}
          {lastError && status !== 'connected' ? (
            <Text style={styles.errorText}>{lastError}</Text>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>LAN Server Port</Text>
            <View style={styles.inlineRow}>
              <TextInput
                value={portInput}
                onChangeText={setPortDraft}
                onBlur={commitPort}
                keyboardType="number-pad"
                placeholder="38468"
                placeholderTextColor={Palette.textMuted}
                style={[styles.input, styles.portInput]}
              />
              <Pressable
                onPress={() => void handleLanRadar()}
                style={({ pressed }) => [styles.primaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Ionicons name="wifi" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Scan Local Network</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Connection Priority</Text>
            <View style={styles.segmented}>
              {(
                [
                  { key: 'auto', label: 'Auto (LAN → Public)' },
                  { key: 'private', label: 'LAN Only' },
                  { key: 'public', label: 'Public Only' },
                ] as { key: ConnectionPreference; label: string }[]
              ).map((opt) => {
                const active = connectionPreference === opt.key;
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => setConnectionPreference(opt.key)}
                    style={[styles.segItem, active && styles.segItemActive]}
                  >
                    <Text style={[styles.segText, active && styles.segTextActive]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Private LAN Server URL</Text>
            <View style={styles.inlineRow}>
              <TextInput
                value={privateInput}
                onChangeText={setPrivateDraft}
                placeholder="http://192.168.1.50:38468"
                placeholderTextColor={Palette.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, styles.flexOne]}
              />
              <Pressable
                onPress={() => void handleSavePrivate()}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Save</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Public Server URL (no port)</Text>
            <View style={styles.inlineRow}>
              <TextInput
                value={publicInput}
                onChangeText={setPublicDraft}
                placeholder="https://music.yourdomain.com"
                placeholderTextColor={Palette.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, styles.flexOne]}
              />
              <Pressable
                onPress={() => void handleSavePublic()}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Save</Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Auth Server URL (optional override)</Text>
            <View style={styles.inlineRow}>
              <TextInput
                value={adminInput}
                onChangeText={setAdminDraft}
                placeholder="Auto from server (:38466) or https://..."
                placeholderTextColor={Palette.textMuted}
                autoCapitalize="none"
                autoCorrect={false}
                style={[styles.input, styles.flexOne]}
              />
              <Pressable
                onPress={() => void handleSaveAdmin()}
                style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Save</Text>
              </Pressable>
            </View>
          </View>

          <ToggleRow
            label="Auto-scan local network on app open"
            description="Automatically probe Wi-Fi subnet on saved port at startup"
            value={autoScanLanOnOpen}
            onValueChange={setAutoScanLanOnOpen}
          />
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="folder-outline" size={18} color={Palette.sky} />
              <Text style={styles.cardTitle}>Device Songs</Text>
            </View>
            <Text style={styles.countTag}>
              {localTracks.length} {localTracks.length === 1 ? 'song' : 'songs'}
            </Text>
          </View>

          <Text style={styles.infoLine}>
            Audio permission:{' '}
            <Text style={styles.boldText}>
              {Platform.OS === 'web'
                ? 'Browser sandbox'
                : localPermission.granted
                  ? localPermission.accessPrivileges === 'limited'
                    ? 'Limited access'
                    : 'Granted'
                  : 'Not granted'}
            </Text>
          </Text>

          {Platform.OS !== 'web' ? (
            <View style={styles.inlineRow}>
              <Pressable
                onPress={() => {
                  setPermissionBannerDismissed(false);
                  if (!localPermission.granted && !localPermission.canAskAgain) {
                    void Linking.openSettings();
                  } else if (!localPermission.granted) {
                    void requestLocalPermissionAndScan();
                  } else {
                    void checkLocalPermissionAndScan({ force: true });
                  }
                }}
                style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                {localScanning ? (
                  <ActivityIndicator size="small" color={Palette.sky} />
                ) : (
                  <Text style={styles.secondaryBtnText}>
                    {localPermission.granted
                      ? 'Rescan Device Songs'
                      : !localPermission.canAskAgain
                        ? 'Open System Settings'
                        : 'Grant Storage Audio Access'}
                  </Text>
                )}
              </Pressable>
            </View>
          ) : null}

          <ToggleRow
            label="Background periodic library sync"
            description={
              backgroundTaskRegistered
                ? 'OS WorkManager / BGTaskScheduler sync active'
                : 'Runs deferrable library refresh when battery permits'
            }
            value={backgroundSyncEnabled}
            onValueChange={setBackgroundSyncEnabled}
          />
        </View>

        {canSaveOffline ? (
          <View style={styles.card}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="download-outline" size={18} color={Palette.sky} />
              <Text style={styles.cardTitle}>Offline save location</Text>
            </View>
            <Text style={styles.infoLine}>{offlineFolder?.label ?? downloadsLabel}</Text>
            <View style={styles.inlineRow}>
              <Pressable
                disabled={choosingFolder}
                onPress={() => void chooseFolder()}
                style={[styles.secondaryBtn, styles.flexOne]}
              >
                <Text style={styles.secondaryBtnText}>Choose folder</Text>
              </Pressable>
              {offlineFolder ? (
                <Pressable onPress={() => confirmFolder(null)} style={styles.secondaryBtn}>
                  <Text style={styles.secondaryBtnText}>Use Downloads</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <View style={styles.titleIconWrap}>
            <Ionicons name="filter-outline" size={18} color={Palette.sky} />
            <Text style={styles.cardTitle}>Song filters</Text>
          </View>
          <ToggleRow
            label="Hide WhatsApp audio"
            description="Also hides .opus files and device folders marked with .nomedia."
            value={filters.hideWhatsAppAudio}
            onValueChange={(hideWhatsAppAudio) => setFilters({ hideWhatsAppAudio })}
          />
          <ToggleRow
            label="Hide short songs"
            description={`Hide songs under ${filters.minimumSeconds} seconds. Keep songs with unknown lengths.`}
            value={filters.hideShortSongs}
            onValueChange={(hideShortSongs) => setFilters({ hideShortSongs })}
          />
          {filters.hideShortSongs ? (
            <View style={styles.inlineRow}>
              <Text style={[styles.fieldLabel, styles.flexOne]}>Minimum length in seconds</Text>
              <TextInput
                accessibilityLabel="Minimum length in seconds"
                value={durationDraft ?? String(filters.minimumSeconds)}
                keyboardType="number-pad"
                selectTextOnFocus
                maxLength={6}
                onChangeText={(value) => setDurationDraft(value.replace(/\D/g, ''))}
                onEndEditing={({ nativeEvent }) => {
                  setFilters({ minimumSeconds: Number(nativeEvent.text) });
                  setDurationDraft(null);
                }}
                style={[styles.input, styles.portInput]}
              />
            </View>
          ) : null}
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="folder-open-outline" size={18} color={Palette.sky} />
              <Text style={styles.cardTitle}>Device Folders</Text>
            </View>
            {deviceFolders.length > 0 ? (
              <Text style={styles.countTag}>
                {deviceFolders.filter((folder) => folder.enabled).length} of {deviceFolders.length} on
              </Text>
            ) : null}
          </View>
          {localError ? <Text style={styles.infoLine}>{localError}</Text> : null}
          <Text style={styles.infoLine}>
            {deviceFolders.length
              ? 'Turn off a folder to hide its songs throughout Mirelune. Your files and saved playlists stay intact.'
              : localScanning
                ? 'Finding folders…'
                : Platform.OS === 'web'
                  ? 'Open the mobile app to manage device folders.'
                  : !localPermission.granted
                    ? 'Allow audio access above to see your folders.'
                    : 'No folders with songs found. Try rescanning above.'}
          </Text>
          {deviceFolders.map((folder) => (
            <ToggleRow
              key={folder.path}
              label={folder.name}
              description={`${folder.count} ${folder.count === 1 ? 'song' : 'songs'}${folder.path === 'other' ? '' : ' · ' + folder.path}`}
              value={folder.enabled}
              onValueChange={(enabled) => setDeviceFolderEnabled(folder.path, enabled)}
            />
          ))}
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="battery-charging-outline" size={18} color={Palette.emerald} />
              <Text style={styles.cardTitle}>Notifications & Battery Optimization</Text>
            </View>
          </View>

          <View style={styles.healthChips}>
            <HealthPill
              label={`Battery ${batteryPct}`}
              ok={!lowPowerMode && batteryState !== BatteryState.UNKNOWN}
            />
            <HealthPill label={lowPowerMode ? 'Low Power Mode' : 'Normal Power'} ok={!lowPowerMode} />
            <HealthPill
              label={notificationPermissionGranted ? 'Media Notif Ready' : 'Notif Off'}
              ok={notificationPermissionGranted}
            />
          </View>

          {Platform.OS === 'android' ? (
            <Text style={styles.infoLine}>
              Android Battery Optimization:{' '}
              <Text style={styles.boldText}>
                {batteryOptimizationEnabled === null
                  ? 'Unknown'
                  : batteryOptimizationEnabled
                    ? 'Restricted (Doze active)'
                    : 'Unrestricted (Best for background audio)'}
              </Text>
            </Text>
          ) : null}

          {Platform.OS === 'android' && isRunningInExpoGo() ? (
            <Text style={styles.infoLine}>
              Lock screen & foreground notification controls require a native build (`bunx expo
              run:android`); Expo Go runs in-app playback only.
            </Text>
          ) : null}

          <View style={styles.inlineRow}>
            {!notificationPermissionGranted && Platform.OS !== 'web' ? (
              <Pressable
                onPress={() => void setupNotificationSystem()}
                style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Enable Notifications</Text>
              </Pressable>
            ) : null}

            {Platform.OS === 'android' ? (
              <Pressable
                onPress={() => void openBatteryOptimizationSettings()}
                style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Battery Settings</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={styles.fieldLabel}>Stream timeout</Text>
            <Text style={styles.infoLine}>How long to wait for a stalled server song before offering a retry.</Text>
            <View style={styles.segmented}>
              {TIMEOUT_PRESETS.map((secs) => {
                const active = streamTimeoutSeconds === secs;
                return (
                  <Pressable
                    key={secs}
                    onPress={() => setStreamTimeoutSeconds(secs)}
                    style={[styles.segItem, active && styles.segItemActive]}
                  >
                    <Text style={[styles.segText, active && styles.segTextActive]}>{secs}s</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <ToggleRow
            label="Stream over cellular data"
            description="Use saved public server when outside Wi-Fi"
            value={streamOnCellular}
            onValueChange={setStreamOnCellular}
          />
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="pulse-outline" size={18} color={Palette.primary} />
              <Text style={styles.cardTitle}>Haptic Feedback</Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                { backgroundColor: hapticsEnabled ? Palette.emeraldSoft : Palette.glassControl },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  { color: hapticsEnabled ? Palette.emerald : Palette.textSecondary },
                ]}
              >
                {hapticsEnabled ? 'ON' : 'OFF'}
              </Text>
            </View>
          </View>

          <ToggleRow
            label="Enable haptic feedback"
            description="Subtle vibration on playback, likes, and selection actions"
            value={hapticsEnabled}
            onValueChange={(enabled) => {
              setHapticsEnabled(enabled);
              if (enabled) triggerHaptic('light');
            }}
          />
        </View>

        <View style={styles.card}>
          <View style={styles.cardTitleRow}>
            <View style={styles.titleIconWrap}>
              <Ionicons name="cloud-download-outline" size={18} color={Palette.primary} />
              <Text style={styles.cardTitle}>App Updates</Text>
            </View>
            <View
              style={[
                styles.statusBadge,
                {
                  backgroundColor: availableUpdate
                    ? Palette.emeraldSoft
                    : updateStatus === 'checking' || updateStatus === 'downloading'
                      ? Palette.amberSoft
                      : Palette.glassControl,
                },
              ]}
            >
              <Text
                style={[
                  styles.statusBadgeText,
                  {
                    color: availableUpdate
                      ? Palette.emerald
                      : updateStatus === 'checking' || updateStatus === 'downloading'
                        ? Palette.amber
                        : Palette.textSecondary,
                  },
                ]}
              >
                {availableUpdate
                  ? `${availableUpdate.tagName} Ready`
                  : updateStatus === 'checking'
                    ? 'Checking'
                    : updateStatus === 'up-to-date'
                      ? 'Up to Date'
                      : `v${currentAppVersion}`}
              </Text>
            </View>
          </View>

          <Text style={styles.infoLine}>
            Installed version: <Text style={styles.mono}>v{currentAppVersion}</Text>
            {availableUpdate
              ? ` · Latest release: ${availableUpdate.tagName}${
                  availableUpdate.apkSize ? ` (${formatBytes(availableUpdate.apkSize)})` : ''
                }`
              : ''}
          </Text>

          <Text style={styles.infoLine}>
            {updateStatus === 'checking'
              ? 'Checking GitHub Releases for new version tags…'
              : updateStatus === 'downloading' && updateProgress
                ? `Downloading ${availableUpdate?.tagName ?? 'update'}… ${Math.round(updateProgress.ratio * 100)}%`
                : updateStatus === 'installing'
                  ? 'Opening Android package installer…'
                  : availableUpdate
                    ? `${availableUpdate.title} is ready to install.`
                    : updateStatus === 'up-to-date'
                      ? 'You are running the latest GitHub Release.'
                      : 'Checks GitHub Releases (ajmalshahabudeen/mirelune) using version tags.'}
          </Text>

          {updateError ? <Text style={styles.errorText}>{updateError}</Text> : null}

          <ToggleRow
            label="Auto-check GitHub updates"
            description="Check for new tagged releases when Mirelune starts"
            value={autoCheckUpdates}
            onValueChange={setAutoCheckUpdates}
          />

          <View style={styles.inlineRow}>
            <Pressable
              disabled={updateStatus === 'checking' || updateStatus === 'downloading'}
              onPress={() => void checkForUpdates({ silent: false, ignoreDismissed: true })}
              style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryBtnText}>
                {updateStatus === 'checking' ? 'Checking…' : 'Check for Updates'}
              </Text>
            </Pressable>

            {availableUpdate ? (
              <Pressable
                onPress={() => {
                  if (canInstallApkInApp()) {
                    openUpdateModal();
                  } else {
                    void openReleasePage(availableUpdate.htmlUrl);
                  }
                }}
                style={({ pressed }) => [styles.primaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>
                  {canInstallApkInApp()
                    ? `Update ${availableUpdate.tagName}`
                    : 'Open Release'}
                </Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.inlineRow}>
            {Platform.OS === 'android' ? (
              <Pressable
                onPress={() => void openInstallUnknownAppsSettings()}
                style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
              >
                <Text style={styles.secondaryBtnText}>Install Unknown Apps</Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={() => void openReleasePage()}
              style={({ pressed }) => [styles.secondaryBtn, styles.flexOne, pressed && styles.pressed]}
            >
              <Text style={styles.secondaryBtnText}>GitHub Releases</Text>
            </Pressable>
          </View>
        </View>
      </ScrollView>
      <SyncAuthPromptModal
        visible={syncAuthModalVisible}
        onClose={() => setSyncAuthModalVisible(false)}
        onSignIn={() => {
          setSyncAuthModalVisible(false);
          router.push('/auth');
        }}
      />
    </SafeAreaView>
  );
}

function HealthPill({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={[styles.healthPill, ok ? styles.healthOk : styles.healthMuted]}>
      <View style={[styles.healthDot, { backgroundColor: ok ? Palette.emerald : Palette.textMuted }]} />
      <Text style={styles.healthText}>{label}</Text>
    </View>
  );
}

function ToggleRow({
  label,
  description,
  value,
  onValueChange,
}: {
  label: string;
  description: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <View style={styles.toggleRow}>
      <View style={styles.flexOne}>
        <Text style={styles.toggleLabel}>{label}</Text>
        <Text style={styles.toggleDesc}>{description}</Text>
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityHint={description}
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: '#222226', true: Palette.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  scroll: {
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 14,
  },
  pageHeader: {
    gap: 4,
    marginBottom: 4,
  },
  musicActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    marginVertical: 2,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Palette.border,
  },
  syncNotice: { textAlign: 'center' },
  downloadSyncPair: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  uploadButton: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12,
    minHeight: 42, borderRadius: 21,
    backgroundColor: 'rgba(249, 78, 38, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(249, 78, 38, 0.28)',
  },
  uploadLabel: { color: Palette.text, fontSize: 12.5, fontWeight: '700' },
  syncIconButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(249, 78, 38, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(249, 78, 38, 0.28)',
  },
  syncIconButtonPending: {
    borderColor: Palette.amber,
  },
  syncPendingDot: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Palette.amber,
  },
  pageTitle: {
    color: Palette.text,
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  card: {
    backgroundColor: Palette.glassCard,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    gap: 12,
  },
  cardTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleIconWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  cardTitle: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '800',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontWeight: '800',
  },
  countTag: {
    color: Palette.sky,
    fontSize: 12,
    fontWeight: '700',
  },
  infoLine: {
    color: Palette.textSecondary,
    fontSize: 12.5,
  },
  boldText: {
    color: Palette.text,
    fontWeight: '700',
  },
  mono: {
    color: Palette.text,
    fontWeight: '600',
  },
  healthChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  healthPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Palette.border,
  },
  healthOk: {
    backgroundColor: 'rgba(30, 215, 96, 0.08)',
  },
  healthMuted: {
    backgroundColor: Palette.glassInput,
  },
  healthDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  healthText: {
    color: Palette.text,
    fontSize: 11,
    fontWeight: '600',
  },
  scanProgressBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Palette.amberSoft,
    borderRadius: 12,
    padding: 10,
  },
  scanProgressTitle: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  scanProgressSub: {
    color: Palette.textSecondary,
    fontSize: 11,
  },
  feedbackText: {
    color: Palette.emerald,
    fontSize: 12.5,
    fontWeight: '600',
  },
  errorText: {
    color: Palette.danger,
    fontSize: 12.5,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    color: Palette.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  inlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flexOne: {
    flex: 1,
  },
  input: {
    backgroundColor: Palette.glassInput,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Palette.text,
    fontSize: 13.5,
  },
  portInput: {
    width: 92,
    textAlign: 'center',
    fontWeight: '700',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.primary,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
  },
  secondaryBtn: {
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: Palette.glassInput,
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: Palette.border,
    gap: 3,
  },
  segItem: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  segItemActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  segText: {
    color: Palette.textMuted,
    fontSize: 11.5,
    fontWeight: '700',
  },
  segTextActive: {
    color: Palette.text,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingTop: 4,
  },
  toggleLabel: {
    color: Palette.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  toggleDesc: {
    color: Palette.textSecondary,
    fontSize: 11.5,
    marginTop: 2,
  },
  pressed: {
    opacity: 0.78,
  },
});
