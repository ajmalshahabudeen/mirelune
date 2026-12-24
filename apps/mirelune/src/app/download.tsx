import { Ionicons } from '@expo/vector-icons';
import { FlashList } from '@shopify/flash-list';
import { BlurTargetView } from 'expo-blur';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentRef, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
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
import { BlurSurface } from '@/components/BlurOverlayHost';
import { GlassDialog } from '@/components/GlassDialog';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
import { formatDuration, Palette } from '@/constants/theme';
import { useDownloadHistory } from '@/hooks/use-download-history';
import { audioEngine } from '@/services/audioEngine';
import { deviceMatcher } from '@/services/combined-tracks';
import { isTrackVisible } from '@/services/device-library';
import {
  buildPlaylistDuplicateSummary,
  createDuplicateChecker,
  duplicateLocationLabel,
  resolveDownloadHistoryTrack,
  type DuplicateMatch,
} from '@/services/download-duplicates';
import { triggerHaptic } from '@/services/haptics';
import {
  analyzeMusic,
  downloadError,
  queueMusic,
  type DownloadJob,
  type DownloadPreview,
} from '@/services/music-downloads';
import { sharedDownloadUrl } from '@/services/song-links';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore, useTrackVisibility } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

const stages = {
  queued: 'Queued',
  downloading: 'Downloading',
  processing: 'Processing',
  saving: 'Saving',
  completed: 'Saved',
  failed: 'Failed',
};

function DuplicateTags({ match }: { match: DuplicateMatch }) {
  const isDevice = match.location === 'device' || match.location === 'both';
  const isServer = match.location === 'server' || match.location === 'both';

  return (
    <View style={styles.tagRow}>
      <View style={styles.duplicateTag}>
        <Ionicons name="copy-outline" size={11} color={Palette.amber} />
        <Text style={styles.duplicateTagText}>Already exists</Text>
      </View>
      {isDevice ? (
        <View style={[styles.sourceTag, styles.deviceTag]}>
          <Ionicons name="phone-portrait-outline" size={10} color={Palette.sky} />
          <Text style={[styles.sourceTagText, { color: Palette.sky }]}>Device</Text>
        </View>
      ) : null}
      {isServer ? (
        <View style={[styles.sourceTag, styles.serverTag]}>
          <Ionicons name="cloud-outline" size={10} color={Palette.emerald} />
          <Text style={[styles.sourceTagText, { color: Palette.emerald }]}>Server</Text>
        </View>
      ) : null}
    </View>
  );
}

function HistoryRow({
  job,
  track,
  selectionActive,
  checked,
  isLiked,
  onPlay,
  onToggle,
  onStartSelection,
}: {
  job: DownloadJob;
  track: Track | null;
  selectionActive: boolean;
  checked: boolean;
  isLiked: boolean;
  onPlay: (track: Track) => void;
  onToggle: (track: Track) => void;
  onStartSelection: (track: Track) => void;
}) {
  const saved = job.status === 'completed';
  const failed = job.status === 'failed';
  const active = !saved && !failed;
  const selectable = Boolean(track);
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
    <Pressable
      disabled={!selectable}
      accessibilityLabel={selectable && !selectionActive ? 'Play ' + job.title : undefined}
      accessibilityRole={selectionActive ? 'checkbox' : 'button'}
      accessibilityState={selectionActive && selectable ? { checked } : undefined}
      onPress={() => {
        if (track) (selectionActive ? onToggle : onPlay)(track);
      }}
      onLongPress={() => {
        if (!track) return;
        if (selectionActive) {
          onToggle(track);
        } else {
          triggerHaptic('light');
          onStartSelection(track);
        }
      }}
      style={({ pressed }) => [
        styles.song,
        selectionActive && !selectable && styles.dimmedRow,
        (checked || (pressed && selectable)) && styles.pressedRow,
      ]}
    >
      <Ionicons
        size={25}
        color={color}
        name={
          selectable && !selectionActive
            ? 'play-circle'
            : saved
              ? 'checkmark-circle'
              : failed
                ? 'alert-circle-outline'
                : 'cloud-download-outline'
        }
      />
      <View style={styles.flex}>
        <Text style={styles.label} numberOfLines={1}>
          {job.title}
        </Text>
        {job.artist ? (
          <Text style={styles.muted} numberOfLines={1}>
            {job.artist}
          </Text>
        ) : null}
        <Text style={[styles.caption, { color }]}>
          {stages[job.status]}
          {active && job.progress > 0 ? ' · ' + job.progress + '%' : ''}
          {saved ? ' · ' + target : ''}
          {job.finished_at ? ' · ' + new Date(job.finished_at).toLocaleString() : ''}
        </Text>
        {active ? (
          <View
            style={styles.bar}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: job.progress }}
          >
            <View style={[styles.fill, { width: `${job.progress}%` }]} />
          </View>
        ) : null}
        {!!job.error && <Text style={styles.muted}>{job.error}</Text>}
      </View>

      {selectionActive ? (
        selectable ? (
          <Ionicons
            name={checked ? 'checkmark-circle' : 'ellipse-outline'}
            size={24}
            color={checked ? Palette.primary : Palette.textSecondary}
          />
        ) : null
      ) : isLiked ? (
        <View style={styles.likedBadge} accessibilityLabel="Liked song">
          <Ionicons name="heart" size={16} color={Palette.primary} />
        </View>
      ) : null}
    </Pressable>
  );
}

function Downloader({ server, shared }: { server: string; shared?: string }) {
  const router = useRouter();
  const [initialLink] = useState(() => shared && sharedDownloadUrl(shared));
  const [url, setUrl] = useState(initialLink ?? '');
  const [preview, setPreview] = useState<DownloadPreview | null>(null);
  const [selected, setSelected] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    shared && !initialLink ? 'Share a YouTube or YouTube Music song, video or playlist link.' : '',
  );
  const [historyNotice, setHistoryNotice] = useState('');
  const [confirmSelectAllVisible, setConfirmSelectAllVisible] = useState(false);
  const [selectionHeight, setSelectionHeight] = useState(102);
  const [previewFooterHeight, setPreviewFooterHeight] = useState(124);

  const request = useRef<AbortController | null>(null);
  const listTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const previewTargetRef = useRef<ComponentRef<typeof View> | null>(null);

  const { history, error: historyError, refresh, queued, loadMore } = useDownloadHistory(server);

  const localTracks = useLibraryStore((s) => s.localTracks);
  const rawServerTracks = useLibraryStore((s) => s.serverTracks);
  const hiddenServerIds = useLibraryStore((s) => s.hiddenServerIds);
  const favoriteIds = useLibraryStore((s) => s.favoriteIds);
  const visibility = useTrackVisibility();
  const { offlineCopies } = visibility;

  const serverTracks = useMemo(
    () => rawServerTracks.filter((track) => !hiddenServerIds[track.id]),
    [hiddenServerIds, rawServerTracks],
  );
  const serverTracksById = useMemo(
    () =>
      new Map(
        serverTracks.flatMap((track) =>
          track.serverTrackId != null ? [[track.serverTrackId, track] as const] : [],
        ),
      ),
    [serverTracks],
  );
  const matchDeviceTrack = useMemo(() => deviceMatcher(localTracks), [localTracks]);

  const checkDuplicate = useMemo(
    () => createDuplicateChecker(localTracks, serverTracks),
    [localTracks, serverTracks],
  );

  const duplicatesById = useMemo(() => {
    const map = new Map<string, DuplicateMatch>();
    if (!preview) return map;
    for (const song of preview.songs) {
      const match = checkDuplicate(song);
      if (match) map.set(song.id, match);
    }
    return map;
  }, [checkDuplicate, preview]);

  const duplicateSummary = useMemo(
    () => buildPlaylistDuplicateSummary(preview?.songs ?? [], duplicatesById),
    [duplicatesById, preview],
  );

  const [syncedJobTrackIds, setSyncedJobTrackIds] = useState<Set<number>>(() => new Set());
  const pendingSyncTrackIdsRef = useRef(new Set<number>());

  const missingCompletedTrackIds = useMemo(() => {
    const missing: number[] = [];
    for (const job of history?.jobs ?? []) {
      if (job.status !== 'completed' || job.track_id == null) continue;
      const srvId = `srv:${job.track_id}`;
      if (hiddenServerIds[srvId] || offlineCopies.has(srvId)) continue;
      if (!serverTracksById.has(job.track_id)) {
        missing.push(job.track_id);
      }
    }
    return missing;
  }, [hiddenServerIds, history?.jobs, offlineCopies, serverTracksById]);

  useEffect(() => {
    const unchecked = missingCompletedTrackIds.filter(
      (id) => !syncedJobTrackIds.has(id) && !pendingSyncTrackIdsRef.current.has(id),
    );
    if (!unchecked.length) return;
    for (const id of unchecked) pendingSyncTrackIdsRef.current.add(id);
    void useLibraryStore
      .getState()
      .syncServerTracks()
      .catch(() => {})
      .finally(() => {
        for (const id of unchecked) pendingSyncTrackIdsRef.current.delete(id);
        setSyncedJobTrackIds((prev) => {
          const next = new Set(prev);
          for (const id of unchecked) next.add(id);
          return next;
        });
      });
  }, [missingCompletedTrackIds, syncedJobTrackIds]);

  const historyTrackByJobId = useMemo(() => {
    const map = new Map<string, Track>();
    for (const job of history?.jobs ?? []) {
      if (job.track_id == null) continue;
      const resolved = resolveDownloadHistoryTrack(job, {
        serverUrl: server,
        serverTracksById,
        matchDeviceTrack,
        visibility,
        serverSyncChecked: syncedJobTrackIds.has(job.track_id),
      });
      if (resolved && isTrackVisible(resolved, visibility)) map.set(job.id, resolved);
    }
    return map;
  }, [history?.jobs, matchDeviceTrack, server, serverTracksById, syncedJobTrackIds, visibility]);

  const selectableHistoryTracks = useMemo(() => {
    const byId = new Map<string, Track>();
    for (const track of historyTrackByJobId.values()) {
      byId.set(track.id, track);
    }
    return [...byId.values()];
  }, [historyTrackByJobId]);

  const likedIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const id of favoriteIds) {
      set.add(id);
      const copy = offlineCopies.get(id);
      if (copy) set.add(copy.id);
    }
    return set;
  }, [favoriteIds, offlineCopies]);

  const selection = useSongSelection(selectableHistoryTracks);

  const previewExtraData = useMemo(
    () => ({ selected, duplicatesById }),
    [duplicatesById, selected],
  );
  const historyExtraData = useMemo(
    () => ({
      active: selection.active,
      ids: selection.ids,
      likedIdSet,
      historyTrackByJobId,
    }),
    [historyTrackByJobId, likedIdSet, selection.active, selection.ids],
  );

  const all = Boolean(preview && selected.size === preview.songs.length);
  useEffect(() => () => request.current?.abort(), []);

  // A share is a one-time request to analyze. Never resubmit a preview or
  // enqueue a download on a reconnect, focus change or subsequent render.
  const analyzeSharedLink = useEffectEvent(() => {
    if (!initialLink || preview || url !== initialLink) return;
    router.setParams({ shared: '' });
    void submit();
  });
  useEffect(() => {
    if (!initialLink) return;
    const timer = setTimeout(() => analyzeSharedLink(), 0);
    return () => clearTimeout(timer);
  }, [initialLink]);

  async function submit() {
    if (request.current || !url.trim() || (preview && !selected.size)) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError('');
    setConfirmSelectAllVisible(false);
    try {
      if (!preview) {
        selection.close();
        setHistoryNotice('');
        const libraryState = useLibraryStore.getState();
        const ensureSynced =
          !libraryState.lastServerSyncAt && !libraryState.serverLoading
            ? libraryState.syncServerTracks().catch(() => {})
            : Promise.resolve();
        const [result] = await Promise.all([
          analyzeMusic(server, url, controller.signal),
          ensureSynced,
        ]);
        if (controller.signal.aborted) return;

        const latest = useLibraryStore.getState();
        const latestServer = latest.serverTracks.filter((t) => !latest.hiddenServerIds[t.id]);
        const latestChecker = createDuplicateChecker(latest.localTracks, latestServer);

        setPreview(result);
        if (result.kind === 'playlist') {
          setSelected(
            new Set(result.songs.filter((song) => !latestChecker(song)).map((song) => song.id)),
          );
        } else {
          setSelected(new Set(result.songs.map((song) => song.id)));
        }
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
    triggerHaptic('light');
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleToggleSelectAll() {
    if (!preview) return;
    triggerHaptic('light');
    if (all) {
      setSelected(new Set());
      return;
    }
    const hasUnselectedDuplicates = duplicateSummary.duplicateSongs.some(
      (song) => !selected.has(song.id),
    );
    if (hasUnselectedDuplicates) {
      setConfirmSelectAllVisible(true);
      return;
    }
    setSelected(new Set(preview.songs.map((song) => song.id)));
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
    const singleMatch = !playlist && preview.songs[0] ? duplicatesById.get(preview.songs[0].id) : null;
    const selectedDuplicateCount = preview.songs.reduce(
      (count, song) => count + (selected.has(song.id) && duplicatesById.has(song.id) ? 1 : 0),
      0,
    );
    const showNewOnlyShortcut =
      playlist &&
      duplicateSummary.duplicateSongs.length > 0 &&
      duplicateSummary.newSongs.length > 0 &&
      (selected.size !== duplicateSummary.newSongs.length ||
        duplicateSummary.newSongs.some((s) => !selected.has(s.id)));

    const breakdownParts: string[] = [];
    if (duplicateSummary.deviceCount > 0) {
      breakdownParts.push(`${duplicateSummary.deviceCount} on device`);
    }
    if (duplicateSummary.serverCount > 0) {
      breakdownParts.push(`${duplicateSummary.serverCount} on server`);
    }
    const breakdownText = breakdownParts.join(' · ');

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
                setConfirmSelectAllVisible(false);
                setError('');
              }}
            >
              <Text style={styles.action}>Change link</Text>
            </Pressable>
          </View>

          {!playlist && singleMatch ? (
            <View style={styles.duplicateBanner}>
              <Ionicons name="copy-outline" size={18} color={Palette.amber} />
              <View style={styles.flex}>
                <Text style={styles.duplicateBannerTitle}>
                  Already exists · {duplicateLocationLabel(singleMatch.location)}
                </Text>
                <Text style={styles.muted}>
                  Matches title and duration in your library. You can still download it if you want.
                </Text>
              </View>
            </View>
          ) : null}

          {playlist ? (
            <>
              <Text numberOfLines={2} style={styles.label}>
                {preview.title || 'Playlist'}
              </Text>
              <View style={styles.row}>
                <Text style={styles.muted}>
                  {selected.size} of {preview.songs.length} selected
                </Text>
                <View style={styles.inlineActions}>
                  {showNewOnlyShortcut ? (
                    <Pressable
                      hitSlop={8}
                      disabled={busy}
                      onPress={() => {
                        triggerHaptic('light');
                        setSelected(new Set(duplicateSummary.newSongs.map((song) => song.id)));
                      }}
                      style={({ pressed }) => [styles.glassPill, pressed && styles.pressed]}
                    >
                      <Text style={styles.glassPillText}>
                        New only ({duplicateSummary.newSongs.length})
                      </Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    hitSlop={10}
                    disabled={busy}
                    onPress={handleToggleSelectAll}
                  >
                    <Text style={styles.action}>{all ? 'Clear all' : 'Select all'}</Text>
                  </Pressable>
                </View>
              </View>

              {duplicateSummary.duplicateSongs.length > 0 ? (
                <View style={styles.duplicateBanner}>
                  <Ionicons name="copy-outline" size={17} color={Palette.amber} />
                  <View style={styles.flex}>
                    <Text style={styles.duplicateBannerTitle}>
                      {duplicateSummary.duplicateSongs.length}{' '}
                      {duplicateSummary.duplicateSongs.length === 1
                        ? 'song already exists'
                        : 'songs already exist'}
                      {breakdownText ? ` · ${breakdownText}` : ''}
                    </Text>
                    <Text style={styles.muted}>
                      Skipped from default selection. Tap any song or Select all to include duplicates.
                    </Text>
                  </View>
                </View>
              ) : null}

              {preview.skipped > 0 ? (
                <Text style={styles.muted}>
                  Skipped {preview.skipped} unavailable or duplicate entries.
                </Text>
              ) : null}
            </>
          ) : null}
        </View>

        <View style={styles.listStage}>
          <BlurTargetView ref={previewTargetRef} style={styles.listStage}>
            <View style={styles.blurTargetCanvas}>
              <FlashList
                data={preview.songs}
                keyExtractor={(song) => song.id}
                extraData={previewExtraData}
                contentContainerStyle={{ paddingBottom: previewFooterHeight + 14 }}
                renderItem={({ item }) => {
                  const checked = selected.has(item.id);
                  const dupMatch = duplicatesById.get(item.id);
                  return (
                    <Pressable
                      style={({ pressed }) => [
                        styles.song,
                        pressed && playlist && styles.pressedRow,
                      ]}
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
                        {dupMatch ? <DuplicateTags match={dupMatch} /> : null}
                      </View>
                      {playlist ? (
                        <Ionicons
                          name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                          color={checked ? Palette.primary : Palette.textMuted}
                          size={25}
                        />
                      ) : null}
                    </Pressable>
                  );
                }}
              />
            </View>
          </BlurTargetView>

          <View
            onLayout={(event) => {
              const h = event.nativeEvent.layout.height;
              if (h > 0) setPreviewFooterHeight(h);
            }}
            style={styles.floatingFooter}
          >
            <BlurSurface
              blurTarget={previewTargetRef}
              intensity={22}
              tintColor="rgba(0, 0, 0, 0.82)"
            />
            <View style={styles.floatingFooterContent}>
              {!!error && (
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
              )}
              <Text style={styles.muted}>
                {selectedDuplicateCount > 0
                  ? `Includes ${selectedDuplicateCount} existing ${selectedDuplicateCount === 1 ? 'song' : 'songs'} · Saved to your server library.`
                  : 'Songs will be saved to your server library.'}
              </Text>
              {action}
            </View>
            <View pointerEvents="none" style={styles.floatingFooterBorder} />
          </View>
        </View>

        <GlassDialog
          visible={confirmSelectAllVisible}
          onClose={() => setConfirmSelectAllVisible(false)}
          closeLabel="Cancel select all"
        >
          <View style={styles.dialogHeaderRow}>
            <View style={styles.dialogIconCircle}>
              <Ionicons name="copy-outline" size={20} color={Palette.amber} />
            </View>
            <View style={styles.dialogHeaderText}>
              <Text style={styles.dialogTitle}>Include existing songs?</Text>
              <Text style={styles.dialogSubtitle}>
                {duplicateSummary.duplicateSongs.length} of {preview.songs.length} already exist
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Dismiss"
              onPress={() => setConfirmSelectAllVisible(false)}
              style={({ pressed }) => [styles.dialogCloseBtn, pressed && styles.pressed]}
            >
              <Ionicons name="close" size={16} color={Palette.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.dialogBody}>
            {breakdownText
              ? `${breakdownText} matched by title and duration. `
              : 'Matches found by title and duration in your library. '}
            Select all songs anyway to download another copy, or keep only new songs.
          </Text>

          <View style={styles.dialogListBox}>
            {duplicateSummary.duplicateSongs.slice(0, 4).map((song) => {
              const dup = duplicatesById.get(song.id);
              return (
                <View key={song.id} style={styles.dialogDupRow}>
                  <Text numberOfLines={1} style={styles.dialogDupTitle}>
                    {song.title}
                  </Text>
                  {dup ? (
                    <Text style={styles.dialogDupSource}>
                      {duplicateLocationLabel(dup.location)}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            {duplicateSummary.duplicateSongs.length > 4 ? (
              <Text style={styles.muted}>
                +{duplicateSummary.duplicateSongs.length - 4} more duplicate songs
              </Text>
            ) : null}
          </View>

          <View style={styles.dialogActionsCol}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                triggerHaptic('light');
                setSelected(new Set(preview.songs.map((song) => song.id)));
                setConfirmSelectAllVisible(false);
              }}
              style={({ pressed }) => [styles.dialogPrimaryBtn, pressed && styles.pressed]}
            >
              <Ionicons name="checkmark-done-outline" size={16} color="#FFFFFF" />
              <Text style={styles.dialogPrimaryText}>
                Select all ({preview.songs.length})
              </Text>
            </Pressable>

            <View style={styles.dialogActionsRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirmSelectAllVisible(false)}
                style={({ pressed }) => [
                  styles.dialogSecondaryBtn,
                  styles.flexOne,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.dialogSecondaryText}>Cancel</Text>
              </Pressable>

              {duplicateSummary.newSongs.length > 0 &&
              duplicateSummary.newSongs.some((song) => !selected.has(song.id)) ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    triggerHaptic('light');
                    setSelected(new Set(duplicateSummary.newSongs.map((song) => song.id)));
                    setConfirmSelectAllVisible(false);
                  }}
                  style={({ pressed }) => [
                    styles.dialogSecondaryBtn,
                    styles.flexOne,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.dialogSecondaryText}>
                    New only ({duplicateSummary.newSongs.length})
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </GlassDialog>
      </>
    );
  }

  return (
    <View style={styles.listStage}>
      <BlurTargetView ref={listTargetRef} style={styles.listStage}>
        <View style={styles.blurTargetCanvas}>
          <FlashList
            data={history?.jobs ?? []}
            extraData={historyExtraData}
            keyboardShouldPersistTaps="handled"
            keyExtractor={(job) => job.id}
            contentContainerStyle={{
              paddingBottom: selection.active ? selectionHeight + 28 : 20,
            }}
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
                  <View style={styles.inlineActions}>
                    {selectableHistoryTracks.length > 0 ? (
                      <Pressable
                        accessibilityLabel={
                          selection.active ? 'Done selecting history' : 'Select songs from history'
                        }
                        hitSlop={8}
                        onPress={() => {
                          triggerHaptic('light');
                          if (selection.active) selection.close();
                          else {
                            setHistoryNotice('');
                            selection.open();
                          }
                        }}
                        style={({ pressed }) => [
                          styles.glassPill,
                          selection.active && styles.glassPillActive,
                          pressed && styles.pressed,
                        ]}
                      >
                        <Ionicons
                          name={selection.active ? 'close' : 'checkbox-outline'}
                          size={14}
                          color={selection.active ? '#FFFFFF' : Palette.text}
                        />
                        <Text
                          style={[
                            styles.glassPillText,
                            selection.active && styles.glassPillTextActive,
                          ]}
                        >
                          {selection.active ? 'Done' : 'Select'}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityLabel="Refresh history"
                      onPress={() => {
                        setHistoryNotice('');
                        void refresh();
                      }}
                      hitSlop={10}
                    >
                      <Ionicons name="refresh" color={Palette.primary} size={22} />
                    </Pressable>
                  </View>
                </View>
                {selectableHistoryTracks.length > 0 && !selection.active ? (
                  <Text style={styles.muted}>
                    Tap a saved song to play. Hold to select songs.
                  </Text>
                ) : null}
                {!!historyNotice && (
                  <Pressable
                    onPress={() => setHistoryNotice('')}
                    style={styles.noticePill}
                    accessibilityLiveRegion="polite"
                  >
                    <Ionicons name="checkmark-circle" size={15} color={Palette.emerald} />
                    <Text style={styles.noticeText}>{historyNotice}</Text>
                  </Pressable>
                )}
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
            renderItem={({ item }) => {
              const track = historyTrackByJobId.get(item.id) ?? null;
              const checked = Boolean(track && selection.ids.has(track.id));
              const isLiked = Boolean(
                track &&
                  (likedIdSet.has(track.id) ||
                    (track.serverTrackId != null && likedIdSet.has(`srv:${track.serverTrackId}`))),
              );
              return (
                <HistoryRow
                  job={item}
                  track={track}
                  selectionActive={selection.active}
                  checked={checked}
                  isLiked={isLiked}
                  onPlay={async (song) => {
                    await audioEngine.playTrack(song, selectableHistoryTracks);
                    router.push('/player');
                  }}
                  onToggle={selection.toggle}
                  onStartSelection={selection.start}
                />
              );
            }}
            ListFooterComponent={
              history?.more ? (
                <Pressable onPress={loadMore} style={styles.empty}>
                  <Text style={styles.action}>Show older downloads</Text>
                </Pressable>
              ) : null
            }
          />
        </View>
      </BlurTargetView>

      <SelectionBar
        selection={selection}
        blurTarget={listTargetRef}
        bottomOffset={12}
        onHeightChange={setSelectionHeight}
        allowOffline={false}
        allowDelete={false}
        onLiked={(songs) =>
          setHistoryNotice(`Liked ${songs.length} ${songs.length === 1 ? 'song' : 'songs'}.`)
        }
        onAddedToPlaylist={(songs) =>
          setHistoryNotice(
            `Added ${songs.length} ${songs.length === 1 ? 'song' : 'songs'} to playlist.`,
          )
        }
      />
    </View>
  );
}

export default function DownloadScreen() {
  const router = useRouter();
  const { shared, receipt } = useLocalSearchParams<{ shared?: string; receipt?: string }>();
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
        <Downloader
          key={server + ':' + (receipt ?? '')}
          server={server}
          shared={typeof shared === 'string' ? shared : undefined}
        />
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
  listStage: { flex: 1 },
  blurTargetCanvas: { flex: 1, backgroundColor: Palette.bg },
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
  inlineActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  pressedRow: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  dimmedRow: {
    opacity: 0.45,
  },
  flex: { flex: 1, gap: 4 },
  flexOne: { flex: 1 },
  bar: {
    height: 5,
    borderRadius: 5,
    marginVertical: 4,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  fill: { height: 5, borderRadius: 5, backgroundColor: Palette.primary },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  duplicateTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: Palette.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.34)',
  },
  duplicateTagText: {
    color: Palette.amber,
    fontSize: 10.5,
    fontWeight: '700',
  },
  sourceTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  deviceTag: {
    backgroundColor: Palette.skySoft,
  },
  serverTag: {
    backgroundColor: Palette.emeraldSoft,
  },
  sourceTagText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  duplicateBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.32)',
  },
  duplicateBannerTitle: {
    color: Palette.amber,
    fontSize: 13,
    fontWeight: '700',
  },
  glassPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  glassPillActive: {
    backgroundColor: Palette.primary,
    borderColor: Palette.primary,
  },
  glassPillText: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  glassPillTextActive: {
    color: '#FFFFFF',
  },
  noticePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.56)',
    borderWidth: 1,
    borderColor: 'rgba(30, 215, 96, 0.32)',
  },
  noticeText: {
    color: Palette.emerald,
    fontSize: 12.5,
    fontWeight: '700',
    flex: 1,
  },
  likedBadge: {
    padding: 4,
  },
  floatingFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  floatingFooterContent: {
    zIndex: 1,
    padding: 18,
    gap: 11,
  },
  floatingFooterBorder: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    borderTopWidth: 1,
    borderTopColor: Palette.glassSheetBorder,
  },
  dialogHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  dialogIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: Palette.amberSoft,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.36)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogHeaderText: {
    flex: 1,
    gap: 2,
  },
  dialogTitle: {
    color: Palette.text,
    fontSize: 17,
    fontWeight: '800',
  },
  dialogSubtitle: {
    color: Palette.amber,
    fontSize: 12,
    fontWeight: '700',
  },
  dialogCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogBody: {
    color: Palette.textSecondary,
    fontSize: 13.5,
    lineHeight: 20,
  },
  dialogListBox: {
    backgroundColor: 'rgba(0, 0, 0, 0.46)',
    borderWidth: 1,
    borderColor: Palette.border,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  dialogDupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  dialogDupTitle: {
    flex: 1,
    color: Palette.text,
    fontSize: 13,
    fontWeight: '600',
  },
  dialogDupSource: {
    color: Palette.amber,
    fontSize: 11.5,
    fontWeight: '700',
  },
  dialogActionsCol: {
    gap: 10,
    paddingTop: 2,
  },
  dialogActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dialogSecondaryBtn: {
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogSecondaryText: {
    color: Palette.text,
    fontSize: 13.5,
    fontWeight: '700',
  },
  dialogPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: Palette.primary,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 14,
  },
  dialogPrimaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.78,
  },
});
