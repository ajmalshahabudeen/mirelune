import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { isAxiosError } from 'axios';
import * as DocumentPicker from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { Palette, formatBytes, formatDuration } from '@/constants/theme';
import { fetchServerDrives, uploadTracksToServer } from '@/services/api';
import {
  destinationPath,
  deviceSong,
  pickedSong,
  selectionSize,
  sendSelection,
  uploadDestinations,
  type UploadSong,
} from '@/services/song-uploads';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { ServerDrive } from '@/types/music';

function capacity(drive: ServerDrive) {
  if (drive.total_bytes > 0) {
    return `${formatBytes(drive.free_bytes)} free of ${formatBytes(drive.total_bytes)}`;
  }
  return drive.kind === 's3_bucket'
    ? `${formatBytes(drive.used_bytes)} indexed · Capacity unavailable`
    : 'Capacity unavailable';
}

export default function UploadScreen() {
  const router = useRouter();
  const tracks = useLibraryStore((s) => s.deviceTracks);
  const scanning = useLibraryStore((s) => s.localScanning);
  const permission = useLibraryStore((s) => s.localPermission);
  const scanError = useLibraryStore((s) => s.localError);
  const activeUrl = useConnectionStore((s) => s.activeUrl);
  const connecting = useConnectionStore((s) => s.status === 'scanning');
  const [manual, setManual] = useState<UploadSong[]>([]);
  const [selected, setSelected] = useState(new Map<string, UploadSong>());
  const [query, setQuery] = useState('');
  const [review, setReview] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [locations, setLocations] = useState<{ url: string; drives: ServerDrive[] } | null>(null);
  const [destination, setDestination] = useState<ServerDrive | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [progress, setProgress] = useState<{ index: number; percent: number } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const controller = useRef<AbortController | null>(null);
  const busy = progress !== null;

  const songs = useMemo(() => {
    const byKey = new Map<string, UploadSong>();
    for (const song of manual) byKey.set(song.key, song);
    for (const track of tracks) byKey.set(track.uri, deviceSong(track));
    return [...byKey.values()];
  }, [manual, tracks]);
  const selection = useMemo(() => [...selected.values()], [selected]);
  const results = useMemo(() => {
    const search = query.trim().toLowerCase();
    const source = review ? selection : songs;
    return search
      ? source.filter((s) =>
          [s.title, s.subtitle, s.asset.name].some((value) => value.toLowerCase().includes(search)),
        )
      : source;
  }, [query, review, selection, songs]);

  // Require a fresh choice if discovery switches servers while this screen is open.
  const destinations = locations?.url === activeUrl ? locations.drives : null;
  const target = destinations?.find((drive) => drive === destination);
  const size = selectionSize(selection);
  const tooLarge = choosing && !!target && target.total_bytes > 0 && size > target.free_bytes;
  const disabled = !selection.length || busy || (choosing && (!activeUrl || !target || tooLarge));
  const summary =
    `${selection.length} ${selection.length === 1 ? 'song' : 'songs'}` +
    (size && selection.every((s) => s.asset.size != null) ? ' · ' + formatBytes(size) : '');

  useEffect(() => {
    if (!choosing || !activeUrl) return;
    let active = true;
    void fetchServerDrives(activeUrl)
      .then((drives) => {
        if (active) {
          setError('');
          setLocations({ url: activeUrl, drives: uploadDestinations(drives) });
        }
      })
      .catch(() => {
        if (active) {
          setLocations({ url: activeUrl, drives: [] });
          setError('Could not load server storage. Refresh to try again.');
        }
      });
    return () => {
      active = false;
    };
  }, [activeUrl, choosing, refresh]);

  useEffect(() => () => controller.current?.abort(), []);

  useEffect(() => {
    if (!choosing) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!busy) setChoosing(false);
      return true;
    });
    return () => sub.remove();
  }, [busy, choosing]);

  function back() {
    if (busy) return;
    if (choosing) setChoosing(false);
    else if (router.canGoBack()) router.back();
    else router.replace('/settings');
  }

  function toggle(song: UploadSong) {
    setNotice('');
    setError('');
    setSelected((prev) => {
      const next = new Map(prev);
      if (next.has(song.key)) next.delete(song.key);
      else next.set(song.key, song);
      return next;
    });
  }

  async function browse() {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        multiple: true,
        copyToCacheDirectory: true,
        base64: false,
      });
      if (result.canceled) return;
      const extra = result.assets.map(pickedSong);
      setManual((prev) => [...extra, ...prev]);
      setSelected((prev) => {
        const next = new Map(prev);
        for (const song of extra) next.set(song.key, song);
        return next;
      });
      setQuery('');
      setReview(false);
      setNotice('');
      setError('');
    } catch {
      setError('Could not open those files. Choose them again.');
    }
  }

  function chooseLocation() {
    setError('');
    setNotice('');
    setLocations(null);
    setDestination(null);
    setChoosing(true);
    setRefresh((n) => n + 1);
  }

  async function upload() {
    if (controller.current || !activeUrl || !target || !selection.length || tooLarge) return;
    const job = new AbortController();
    controller.current = job;
    setError('');
    setNotice('');
    const { sent, errors } = await sendSelection(
      selection,
      async (song, report) => {
        try {
          const result = await uploadTracksToServer(
            activeUrl,
            [song.asset],
            target.key,
            report,
            job.signal,
          );
          return result.uploaded.length ? null : result.errors[0]?.error || 'Upload failed';
        } catch (cause) {
          const detail = isAxiosError(cause) && cause.response?.data?.detail;
          throw new Error(
            typeof detail === 'string' ? detail : 'Upload interrupted. Check your connection.',
          );
        }
      },
      (index, percent) => setProgress({ index, percent }),
      job.signal,
    );
    controller.current = null;
    if (job.signal.aborted) return;
    setProgress(null);
    setSelected(new Map(selection.filter((s) => !sent.has(s.key)).map((s) => [s.key, s])));
    if (sent.size) {
      setNotice(
        `Uploaded ${sent.size} ${sent.size === 1 ? 'song' : 'songs'} to ${destinationPath(target)}.`,
      );
      void useLibraryStore.getState().syncServerTracks();
      void useConnectionStore.getState().refreshServerMeta();
    }
    setChoosing(false);
    setQuery('');
    setReview(errors.length > 0);
    if (errors.length) setError(errors[0] + ' Remaining songs are still selected.');
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back" disabled={busy} onPress={back} style={styles.icon}>
          <Ionicons name="chevron-back" size={23} color={Palette.text} />
        </Pressable>
        <Text style={styles.heading}>{choosing ? 'Save to' : 'Upload songs'}</Text>
        <Pressable
          accessibilityLabel={choosing ? 'Refresh locations' : 'Add audio files'}
          disabled={busy}
          onPress={choosing ? chooseLocation : browse}
          style={[styles.icon, { backgroundColor: Palette.primarySoft }]}
        >
          <Ionicons name={choosing ? 'refresh' : 'add'} size={25} color={Palette.primary} />
        </Pressable>
      </View>

      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={[styles.message, { color: Palette.emerald }]}>
          {notice}
        </Text>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.message}>
          {error}
        </Text>
      )}

      {choosing ? (
        <ScrollView contentContainerStyle={styles.locations}>
          <View style={styles.row}>
            <Text style={styles.label}>{summary} selected</Text>
            <Pressable disabled={busy} onPress={back} hitSlop={10}>
              <Text style={styles.action}>Edit selection</Text>
            </Pressable>
          </View>
          {!activeUrl ? (
            <View style={styles.empty}>
              <Text style={styles.muted}>
                Connect to your Mirelune server to choose a location.
              </Text>
              <Pressable
                disabled={connecting}
                onPress={() => void useConnectionStore.getState().connectAndScan()}
              >
                <Text style={styles.action}>
                  {connecting ? 'Connecting…' : 'Connect to server'}
                </Text>
              </Pressable>
            </View>
          ) : !destinations ? (
            <ActivityIndicator color={Palette.primary} />
          ) : !destinations.length && !error ? (
            <Text style={styles.muted}>
              No writable locations found. Check server storage and refresh.
            </Text>
          ) : (
            destinations.map((drive) => {
              const checked = drive === target;
              const cloud = drive.kind === 's3_bucket';
              return (
                <Pressable
                  key={drive.key}
                  accessibilityRole="radio"
                  accessibilityState={{ checked }}
                  onPress={() => setDestination(drive)}
                  disabled={busy}
                  style={[styles.location, checked && styles.checked]}
                >
                  <Ionicons
                    name={cloud ? 'cloud-outline' : 'server-outline'}
                    color={checked ? Palette.primary : Palette.textSecondary}
                    size={23}
                  />
                  <View style={styles.meta}>
                    <Text style={styles.label}>{drive.label}</Text>
                    <Text style={styles.muted}>{destinationPath(drive)}</Text>
                    {drive.total_bytes > 0 && (
                      <View style={styles.bar}>
                        <View
                          style={[
                            styles.fill,
                            {
                              width: `${Math.min(100, (drive.used_bytes / drive.total_bytes) * 100)}%`,
                            },
                          ]}
                        />
                      </View>
                    )}
                    <Text style={styles.muted}>{capacity(drive)}</Text>
                  </View>
                  <Ionicons
                    name={checked ? 'radio-button-on' : 'radio-button-off'}
                    color={checked ? Palette.primary : Palette.textMuted}
                    size={22}
                  />
                </Pressable>
              );
            })
          )}
        </ScrollView>
      ) : (
        <>
          <View style={styles.search}>
            <Ionicons name="search" size={19} color={Palette.textSecondary} />
            <TextInput
              accessibilityLabel="Search audio files"
              value={query}
              placeholder="Search songs or filenames"
              placeholderTextColor={Palette.textSecondary}
              onChangeText={setQuery}
              style={styles.input}
            />
            {!!query && (
              <Pressable accessibilityLabel="Clear search" onPress={() => setQuery('')}>
                <Ionicons name="close-circle" size={19} color={Palette.textSecondary} />
              </Pressable>
            )}
          </View>
          <View style={[styles.row, styles.filters]}>
            <Pressable onPress={() => setReview(false)} hitSlop={8}>
              <Text style={review ? styles.muted : styles.label}>All files ({songs.length})</Text>
            </Pressable>
            <Pressable onPress={() => setReview(true)} hitSlop={8}>
              <Text style={review ? styles.action : styles.muted}>
                Selected ({selection.length})
              </Text>
            </Pressable>
          </View>
          {scanning && <ActivityIndicator size="small" color={Palette.sky} />}
          {Platform.OS !== 'web' && !permission.granted && (
            <Pressable
              style={styles.access}
              onPress={() =>
                permission.canAskAgain
                  ? void useLibraryStore.getState().requestLocalPermissionAndScan()
                  : void Linking.openSettings()
              }
            >
              <Text style={styles.action}>Allow access to device audio</Text>
            </Pressable>
          )}
          {!!scanError && <Text style={styles.message}>{scanError}</Text>}
          <FlashList
            data={results}
            extraData={selected}
            keyExtractor={(song) => song.key}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 12 }}
            ListEmptyComponent={
              scanning ? null : (
                <View style={styles.empty}>
                  <Text style={styles.muted}>
                    {query
                      ? 'No matching songs.'
                      : review
                        ? 'No songs selected.'
                        : 'Choose audio files from your device.'}
                  </Text>
                  <Pressable onPress={review ? () => setReview(false) : browse} hitSlop={8}>
                    <Text style={styles.action}>{review ? 'Show all files' : '+ Add files'}</Text>
                  </Pressable>
                </View>
              )
            }
            renderItem={({ item }) => {
              const checked = selected.has(item.key);
              return (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked }}
                  onPress={() => toggle(item)}
                  style={({ pressed }) => [styles.song, pressed && { opacity: 0.65 }]}
                >
                  <ArtworkTile seed={item.key} size={44} source="device" />
                  <View style={styles.meta}>
                    <Text style={styles.label} numberOfLines={1}>
                      {item.title}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {item.subtitle}
                      {item.duration
                        ? ' · ' + formatDuration(item.duration)
                        : item.asset.size
                          ? ' · ' + formatBytes(item.asset.size)
                          : ''}
                    </Text>
                  </View>
                  <Ionicons
                    name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                    size={24}
                    color={checked ? Palette.primary : Palette.textMuted}
                  />
                </Pressable>
              );
            }}
          />
        </>
      )}

      <View style={styles.footer}>
        {tooLarge && (
          <Text style={styles.message}>Not enough free space. Choose another drive.</Text>
        )}
        {progress && (
          <>
            <Text style={styles.muted} numberOfLines={1}>
              {selection[progress.index].asset.name}
            </Text>
            <View style={styles.bar}>
              <View
                style={[
                  styles.fill,
                  { width: `${(progress.index * 100 + progress.percent) / selection.length}%` },
                ]}
              />
            </View>
          </>
        )}
        <Pressable
          disabled={disabled}
          onPress={choosing ? upload : chooseLocation}
          style={({ pressed }) => [styles.cta, { opacity: disabled || pressed ? 0.55 : 1 }]}
        >
          {busy && <ActivityIndicator size="small" color="#fff" />}
          <Text style={styles.ctaText}>
            {progress
              ? `Uploading ${progress.index + 1} of ${selection.length} · ${progress.percent}%`
              : choosing
                ? `Upload ${summary}`
                : selection.length
                  ? `Choose location · ${summary}`
                  : 'Select songs to upload'}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  heading: { flex: 1, fontSize: 23, fontWeight: '800', color: Palette.text, letterSpacing: -0.5 },
  icon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 18,
    paddingHorizontal: 14,
    borderRadius: 15,
    backgroundColor: Palette.glassInput,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  input: { flex: 1, color: Palette.text, fontSize: 15, paddingVertical: 13 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  filters: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 10 },
  song: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 10 },
  meta: { flex: 1, gap: 4 },
  label: { color: Palette.text, fontSize: 15, fontWeight: '700' },
  muted: { color: Palette.textSecondary, fontSize: 13, lineHeight: 18 },
  action: { color: Palette.primary, fontSize: 14, fontWeight: '700' },
  message: { color: Palette.danger, marginHorizontal: 18, marginBottom: 10, fontSize: 14 },
  access: { alignSelf: 'flex-start', padding: 18 },
  empty: { alignItems: 'center', gap: 16, paddingVertical: 46 },
  locations: { padding: 18, gap: 14 },
  location: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    backgroundColor: Palette.glassCard,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  checked: { borderColor: Palette.primary, backgroundColor: Palette.primarySoft },
  bar: {
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    height: 5,
    borderRadius: 5,
    overflow: 'hidden',
    marginVertical: 4,
  },
  fill: { backgroundColor: Palette.primary, height: 5, borderRadius: 5 },
  footer: {
    gap: 7,
    padding: 16,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    borderTopColor: Palette.glassSheetBorder,
    borderTopWidth: 1,
  },
  cta: {
    minHeight: 50,
    padding: 12,
    borderRadius: 26,
    gap: 8,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: Palette.primary,
  },
  ctaText: { fontSize: 15, fontWeight: '800', color: '#fff', textAlign: 'center' },
});
