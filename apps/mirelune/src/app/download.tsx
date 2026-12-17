import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { formatDuration, Palette } from '@/constants/theme';
import { useDownloadHistory } from '@/hooks/use-download-history';
import {
  analyzeMusic,
  downloadError,
  queueMusic,
  type DownloadJob,
  type DownloadPreview,
} from '@/services/music-downloads';
import { useConnectionStore } from '@/store/useConnectionStore';

const stages = {
  queued: 'Queued',
  downloading: 'Downloading',
  processing: 'Processing',
  saving: 'Saving',
  completed: 'Saved',
  failed: 'Failed',
};

function HistoryRow({ job }: { job: DownloadJob }) {
  const saved = job.status === 'completed';
  const failed = job.status === 'failed';
  const active = !saved && !failed;
  const color = saved ? Palette.emerald : failed ? Palette.danger : Palette.primary;
  const target =
    job.destination === 's3'
      ? 'S3'
      : job.destination === 'storage'
        ? 'Server storage'
        : job.destination === 'root'
          ? 'Server disk'
          : 'Drive ' + job.destination.toUpperCase();
  return (
    <View style={styles.song}>
      <Ionicons
        size={25}
        color={color}
        name={
          saved ? 'checkmark-circle' : failed ? 'alert-circle-outline' : 'cloud-download-outline'
        }
      />
      <View style={styles.flex}>
        <Text style={styles.label} numberOfLines={1}>
          {job.title}
        </Text>
        {job.artist && (
          <Text style={styles.muted} numberOfLines={1}>
            {job.artist}
          </Text>
        )}
        <Text style={[styles.caption, { color }]}>
          {stages[job.status]}
          {active && job.progress > 0 ? ' · ' + job.progress + '%' : ''}
          {saved && ' · ' + target}
          {job.finished_at && ' · ' + new Date(job.finished_at).toLocaleString()}
        </Text>
        {active && (
          <View
            style={styles.bar}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: job.progress }}
          >
            <View style={[styles.fill, { width: `${job.progress}%` }]} />
          </View>
        )}
        {!!job.error && <Text style={styles.muted}>{job.error}</Text>}
      </View>
    </View>
  );
}

function Downloader({ server }: { server: string }) {
  const [url, setUrl] = useState('');
  const [preview, setPreview] = useState<DownloadPreview | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<AbortController | null>(null);
  const { history, error: historyError, refresh, queued, loadMore } = useDownloadHistory(server);
  const all = selected.size === preview?.songs.length;
  useEffect(() => () => request.current?.abort(), []);

  async function submit() {
    if (request.current || !url.trim() || (preview && !selected.size)) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    try {
      if (!preview) {
        const result = await analyzeMusic(server, url, controller.signal);
        if (controller.signal.aborted) return;
        setPreview(result);
        setSelected(new Set(result.songs.map((song) => song.id)));
      } else {
        const jobs = await queueMusic(server, preview, selected);
        if (controller.signal.aborted) return;
        queued(jobs);
        setPreview(null);
        setUrl('');
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(downloadError(cause));
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const actionDisabled = busy || !url.trim() || (!!preview && !selected.size);
  const action = (
    <Pressable
      accessibilityRole="button"
      onPress={submit}
      disabled={actionDisabled}
      style={({ pressed }) => [styles.cta, (pressed || actionDisabled) && { opacity: 0.55 }]}
    >
      {busy && <ActivityIndicator color="white" />}
      <Text style={styles.ctaText}>
        {busy
          ? preview
            ? 'Queuing…'
            : 'Analyzing…'
          : !preview
            ? 'Analyze link'
            : preview.kind === 'single'
              ? 'Download song'
              : all
                ? `Download all (${selected.size})`
                : `Download selected (${selected.size})`}
      </Text>
    </Pressable>
  );

  if (preview) {
    const playlist = preview.kind === 'playlist';
    return (
      <>
        <View style={styles.panel}>
          <View style={styles.row}>
            <Text style={styles.section}>{playlist ? 'Review playlist' : 'Review song'}</Text>
            <Pressable
              hitSlop={10}
              disabled={busy}
              onPress={() => {
                setPreview(null);
                setError('');
              }}
            >
              <Text style={styles.action}>Change link</Text>
            </Pressable>
          </View>
          {playlist && (
            <>
              <Text numberOfLines={2} style={styles.label}>
                {preview.title || 'Playlist'}
              </Text>
              <View style={styles.row}>
                <Text style={styles.muted}>
                  {selected.size} of {preview.songs.length} selected
                </Text>
                <Pressable
                  hitSlop={10}
                  disabled={busy}
                  onPress={() =>
                    setSelected(new Set(all ? [] : preview.songs.map((song) => song.id)))
                  }
                >
                  <Text style={styles.action}>{all ? 'Clear all' : 'Select all'}</Text>
                </Pressable>
              </View>
              {preview.skipped > 0 && (
                <Text style={styles.muted}>
                  Skipped {preview.skipped} unavailable or duplicate entries.
                </Text>
              )}
            </>
          )}
        </View>
        <FlashList
          data={preview.songs}
          keyExtractor={(song) => song.id}
          extraData={selected}
          renderItem={({ item }) => {
            const checked = selected.has(item.id);
            return (
              <Pressable
                style={styles.song}
                disabled={busy || !playlist}
                accessibilityRole={playlist ? 'checkbox' : 'text'}
                accessibilityState={playlist ? { checked } : undefined}
                onPress={() => toggle(item.id)}
              >
                <ArtworkTile seed={item.id} size={46} source="server" />
                <View style={styles.flex}>
                  <Text numberOfLines={2} style={styles.label}>
                    {item.title}
                  </Text>
                  <Text numberOfLines={1} style={styles.muted}>
                    {item.artist || 'YouTube'}
                    {item.duration ? ' · ' + formatDuration(item.duration) : ''}
                  </Text>
                </View>
                {playlist && (
                  <Ionicons
                    name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                    color={checked ? Palette.primary : Palette.textMuted}
                    size={25}
                  />
                )}
              </Pressable>
            );
          }}
        />
        <View
          style={[
            styles.panel,
            {
              backgroundColor: 'rgba(0, 0, 0, 0.92)',
              borderTopWidth: 1,
              borderTopColor: Palette.glassSheetBorder,
            },
          ]}
        >
          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <Text style={styles.muted}>Songs will be saved to your server library.</Text>
          {action}
        </View>
      </>
    );
  }

  return (
    <FlashList
      data={history?.jobs ?? []}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(job) => job.id}
      ListHeaderComponent={
        <View style={styles.panel}>
          <Text style={styles.label}>YouTube or YouTube Music link</Text>
          <View style={styles.inputRow}>
            <Ionicons name="link" size={21} color={Palette.textSecondary} />
            <TextInput
              value={url}
              onChangeText={(value) => {
                setUrl(value);
                setError('');
              }}
              placeholder="Paste a song, video or playlist URL"
              placeholderTextColor={Palette.textMuted}
              accessibilityLabel="YouTube link"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={submit}
              style={styles.input}
              editable={!busy}
              maxLength={2048}
            />
            {!!url && !busy && (
              <Pressable
                accessibilityLabel="Clear link"
                hitSlop={8}
                onPress={() => {
                  setUrl('');
                  setError('');
                }}
              >
                <Ionicons name="close-circle" size={20} color={Palette.textSecondary} />
              </Pressable>
            )}
          </View>
          {!!error && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          {action}
          <View style={[styles.row, { marginTop: 15 }]}>
            <Text style={styles.section}>Download history</Text>
            <Pressable accessibilityLabel="Refresh history" onPress={refresh} hitSlop={10}>
              <Ionicons name="refresh" color={Palette.primary} size={22} />
            </Pressable>
          </View>
          {!!historyError && (
            <Text accessibilityRole="alert" style={styles.error}>
              {historyError}
            </Text>
          )}
        </View>
      }
      ListEmptyComponent={
        historyError ? null : !history ? (
          <ActivityIndicator color={Palette.primary} />
        ) : (
          <View style={styles.empty}>
            <Ionicons name="musical-notes-outline" size={34} color={Palette.textMuted} />
            <Text style={styles.muted}>Paste a link above to start your first download.</Text>
          </View>
        )
      }
      renderItem={({ item }) => <HistoryRow job={item} />}
      ListFooterComponent={
        history?.more ? (
          <Pressable onPress={loadMore} style={styles.empty}>
            <Text style={styles.action}>Show older downloads</Text>
          </Pressable>
        ) : null
      }
    />
  );
}

export default function DownloadScreen() {
  const router = useRouter();
  const server = useConnectionStore((s) => s.activeUrl);
  const connecting = useConnectionStore((s) => s.status === 'scanning');
  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel="Back"
          style={styles.back}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/settings'))}
        >
          <Ionicons name="chevron-back" size={23} color={Palette.text} />
        </Pressable>
        <Text style={styles.heading}>Download music online</Text>
      </View>
      {server ? (
        <Downloader key={server} server={server} />
      ) : (
        <View style={styles.empty}>
          <Text style={styles.muted}>Connect to your Mirelune server to download music.</Text>
          <Pressable
            disabled={connecting}
            onPress={() => void useConnectionStore.getState().connectAndScan()}
          >
            <Text style={styles.action}>{connecting ? 'Connecting…' : 'Connect to server'}</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Palette.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 },
  heading: { flex: 1, color: Palette.text, fontWeight: '800', fontSize: 22, letterSpacing: -0.5 },
  back: {
    height: 42,
    width: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.glassControl,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  panel: { padding: 18, gap: 13 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  section: { fontSize: 18, color: Palette.text, fontWeight: '800' },
  label: { fontSize: 15, color: Palette.text, fontWeight: '700' },
  muted: { fontSize: 13, color: Palette.textSecondary, lineHeight: 18 },
  caption: { fontSize: 12, fontWeight: '600' },
  error: { fontSize: 14, color: Palette.danger },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    backgroundColor: Palette.glassInput,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
    borderRadius: 15,
    paddingHorizontal: 14,
  },
  input: { flex: 1, color: Palette.text, paddingVertical: 15, fontSize: 15 },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Palette.primary,
    minHeight: 50,
    borderRadius: 25,
    gap: 10,
  },
  ctaText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  action: { color: Palette.primary, fontWeight: '700', fontSize: 14 },
  empty: { padding: 26, gap: 16, alignItems: 'center' },
  song: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  flex: { flex: 1, gap: 4 },
  bar: {
    height: 5,
    borderRadius: 5,
    marginVertical: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  fill: { height: 5, borderRadius: 5, backgroundColor: Palette.primary },
});
