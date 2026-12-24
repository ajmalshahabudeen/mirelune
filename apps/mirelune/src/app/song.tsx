import { Ionicons } from '@expo/vector-icons';
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Palette } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { findSharedSong, validSongParams, type SongParams } from '@/services/song-links';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useCatalog, useLibraryStore } from '@/store/useLibraryStore';
import { useSettingsStore } from '@/store/useSettingsStore';

export default function SharedSongScreen() {
  const router = useRouter();
  const focused = useIsFocused();
  const { title, artist, ms, bytes } = useLocalSearchParams<SongParams>();
  const params = useMemo(() => ({ title, artist, ms, bytes }), [title, artist, ms, bytes]);
  const valid = validSongParams(params);
  const { localTracks, serverTracks } = useCatalog();
  const ready = useSettingsStore((s) => s.hasHydrated);
  const autoConnect = useSettingsStore((s) => s.autoScanLanOnOpen);
  const status = useConnectionStore((s) => s.status);
  const scanning = useLibraryStore((s) => s.localScanning || s.serverLoading);
  const [waiting, setWaiting] = useState(true);
  const match = useMemo(
    () => findSharedSong(params, localTracks, serverTracks),
    [params, localTracks, serverTracks],
  );

  useEffect(() => {
    if (!ready || !focused || !valid) return;
    // Allow the root layout's delayed startup scans to begin on cold launch.
    const timer = setTimeout(() => setWaiting(false), 750);
    return () => clearTimeout(timer);
  }, [focused, ready, valid]);

  useEffect(() => {
    if (!focused || !ready || !match) return;
    let active = true;
    void audioEngine.playTrack(match).then(() => {
      if (active) router.replace('/player');
    });
    return () => {
      active = false;
    };
  }, [focused, match, ready, router]);

  const loading =
    valid &&
    (!!match ||
      !ready ||
      scanning ||
      status === 'scanning' ||
      (waiting && autoConnect && status === 'idle'));

  async function retry() {
    const library = useLibraryStore.getState();
    const connection = useConnectionStore.getState();
    await Promise.all([
      library.checkLocalPermissionAndScan(),
      connection.activeUrl ? library.syncServerTracks() : connection.connectAndScan(),
    ]);
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: Palette.bg }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
        style={{ alignSelf: 'flex-start', padding: 18 }}
      >
        <Ionicons name="chevron-back" size={24} color={Palette.text} />
      </Pressable>
      <View
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 }}
      >
        {loading ? (
          <ActivityIndicator color={Palette.primary} />
        ) : (
          <Ionicons name="musical-notes-outline" size={44} color={Palette.textMuted} />
        )}
        <Text
          numberOfLines={3}
          style={{ color: Palette.text, textAlign: 'center', fontSize: 20, fontWeight: '700' }}
        >
          {valid ? title : 'Invalid song link'}
        </Text>
        {valid && (
          <Text style={{ color: Palette.textSecondary, textAlign: 'center' }}>
            {loading
              ? 'Looking in your library…'
              : 'This song isn’t available on your device or connected server. Check your connection or ask the sender for the audio file.'}
          </Text>
        )}
        {valid && !loading && (
          <Pressable accessibilityRole="button" onPress={retry} style={{ padding: 12 }}>
            <Text style={{ color: Palette.primary, fontWeight: '700' }}>Check again</Text>
          </Pressable>
        )}
      </View>
    </SafeAreaView>
  );
}
