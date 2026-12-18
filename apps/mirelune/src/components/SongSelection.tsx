import { Ionicons } from '@expo/vector-icons';
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BlurSurface } from '@/components/BlurOverlayHost';
import { GlassSheet, SheetScrollView } from '@/components/GlassSheet';
import { PlaylistForm, PlaylistStatus } from '@/components/playlist-form';
import { Palette } from '@/constants/theme';
import { triggerHaptic } from '@/services/haptics';
import { canSaveOffline } from '@/services/offline-songs';
import { deleteSongs, isDeletionCode, saveSongsOffline } from '@/services/song-actions';
import { usePlaylistStore } from '@/store/playlist-store';
import { useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

type SelectionPanel = { type: 'playlist' | 'delete'; songs: Track[] };

export function useSongSelection(tracks: Track[]) {
  const [selecting, setSelecting] = useState(false);
  const [ids, setIds] = useState(new Set<string>());
  const [progress, setProgress] = useState('');
  const [panel, setPanel] = useState<SelectionPanel | null>(null);
  const chosen = new Map<string, Track>();
  if (ids.size) {
    for (const track of tracks) if (ids.has(track.id)) chosen.set(track.id, track);
  }
  const selected = panel?.songs ?? [...chosen.values()];
  function close() {
    setSelecting(false);
    setIds(new Set());
    setPanel(null);
  }
  function toggle(track: Track) {
    if (progress || panel) return;
    triggerHaptic('light');
    setIds((prev) => {
      const next = new Set(prev);
      if (next.has(track.id)) next.delete(track.id);
      else next.add(track.id);
      return next;
    });
  }
  return {
    active: selecting || selected.length > 0 || !!progress || !!panel,
    selected,
    ids,
    progress,
    setProgress,
    panel,
    setPanel,
    toggle,
    close,
    open: () => setSelecting(true),
    start: (track: Track) => {
      setSelecting(false);
      setIds(new Set([track.id]));
    },
    all: () => setIds(new Set(tracks.map((track) => track.id))),
  };
}

export type SongSelection = ReturnType<typeof useSongSelection>;

export function DeleteSongsForm({
  songs,
  cancel,
  done,
}: {
  songs: Track[];
  cancel: () => void;
  done: () => void;
}) {
  const server = songs.filter((song) => song.source === 'server').length;
  const device = songs.length - server;
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const disabled = busy || !songs.length || server > 1000 || (!!server && !isDeletionCode(code));

  async function confirm() {
    if (pending.current || disabled) return;
    pending.current = true;
    setBusy(true);
    try {
      const { removed, failures } = await deleteSongs(songs, code);
      done();
      if (failures.length) {
        Alert.alert(
          `Deleted ${removed.length} of ${songs.length} songs`,
          failures.slice(0, 3).join('\n'),
        );
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete songs.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>
        Delete {songs.length === 1 ? 'this song' : `${songs.length} songs`}?
      </Text>
      <Text style={styles.note}>
        {device ? `${device} on this device. ` : ''}
        {server ? `${server} on the server for all listeners. ` : ''}
        Only the selected files will be deleted. This cannot be undone in Mirelune.
      </Text>
      {device > 0 && server > 0 ? (
        <Text style={styles.note}>
          Server files are deleted first. Canceling the device prompt won’t restore them.
        </Text>
      ) : null}
      {songs.slice(0, 3).map((song) => (
        <Text key={song.id} numberOfLines={1} style={styles.label}>
          {song.source === 'server' ? 'Server' : 'Device'} · {song.title}
        </Text>
      ))}
      {songs.length > 3 ? <Text style={styles.note}>And {songs.length - 3} more</Text> : null}
      {server > 1000 ? (
        <Text style={styles.error}>Select up to 1,000 server songs at once.</Text>
      ) : server > 0 ? (
        <>
          <Text style={styles.note}>
            In Admin, open Music Library → Phone deletion code. Enter the 6 digits within 5 minutes.
            You have 3 attempts.
          </Text>
          <TextInput
            accessibilityLabel="Phone deletion code"
            keyboardType="number-pad"
            autoCorrect={false}
            placeholder="6-digit code"
            placeholderTextColor={Palette.textMuted}
            maxLength={6}
            style={styles.input}
            value={code}
            editable={!busy}
            onChangeText={(value) => {
              setError('');
              setCode(value.replace(/[^0-9]/g, ''));
            }}
          />
          {/[^1-6]/.test(code) || new Set(code).size !== code.length ? (
            <Text accessibilityRole="alert" style={styles.error}>
              Use each digit from 1 to 6 once.
            </Text>
          ) : null}
        </>
      ) : null}
      {!!error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.row}>
        <Pressable
          style={({ pressed }) => [styles.button, styles.flexOne, pressed && styles.pressed]}
          disabled={busy}
          onPress={cancel}
        >
          <Text style={styles.label}>Cancel</Text>
        </Pressable>
        <Pressable
          disabled={disabled}
          style={({ pressed }) => [
            styles.button,
            styles.flexOne,
            { backgroundColor: Palette.danger, opacity: disabled ? 0.45 : 1 },
            pressed && !disabled && styles.pressed,
          ]}
          onPress={() => void confirm()}
        >
          <Text style={styles.label}>{busy ? 'Deleting…' : 'Delete permanently'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function PlaylistPicker({ songs, done }: { songs: Track[]; done: () => void }) {
  const playlists = useVisiblePlaylists();
  const { status, saving, addTracksToPlaylist } = usePlaylistStore();
  const copies = useLibraryStore((s) => s.offlineCopies);

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Add {songs.length} to playlist</Text>
      <PlaylistStatus />
      {status === 'ready' ? (
        <>
          <PlaylistForm track={songs} onClose={done} />
          <SheetScrollView
            style={styles.playlistScroll}
            keyboardShouldPersistTaps="handled"
            nestedScrollEnabled
          >
            {playlists.length === 0 ? (
              <Text style={styles.emptyText}>Create a playlist above to add these songs.</Text>
            ) : (
              playlists.map((list) => (
                <Pressable
                  key={list.id}
                  disabled={saving}
                  style={({ pressed }) => [styles.playlistRow, pressed && styles.pressed]}
                  onPress={async () => {
                    triggerHaptic('light');
                    if (await addTracksToPlaylist(list.id, songs, copies)) done();
                  }}
                >
                  <Ionicons name="musical-notes-outline" size={20} color={Palette.primary} />
                  <View style={styles.flexOne}>
                    <Text numberOfLines={1} style={styles.playlistName}>
                      {list.name}
                    </Text>
                    <Text style={styles.playlistCount}>
                      {list.trackIds.length} {list.trackIds.length === 1 ? 'song' : 'songs'}
                    </Text>
                  </View>
                  <Ionicons name="add-circle-outline" size={20} color={Palette.textSecondary} />
                </Pressable>
              ))
            )}
          </SheetScrollView>
        </>
      ) : null}
    </View>
  );
}

interface SelectionBarProps {
  selection: SongSelection;
  blurTarget?: RefObject<ComponentRef<typeof View> | null> | null;
  bottomOffset?: number;
  onHeightChange?: (height: number) => void;
  allowOffline?: boolean;
  allowDelete?: boolean;
  onLiked?: (songs: Track[]) => void;
  onAddedToPlaylist?: (songs: Track[]) => void;
}

export function SelectionBar({
  selection,
  blurTarget,
  bottomOffset = 12,
  onHeightChange,
  allowOffline = true,
  allowDelete = true,
  onLiked,
  onAddedToPlaylist,
}: SelectionBarProps) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { selected, panel, setPanel, progress, setProgress, close } = selection;
  const [closingPanel, setClosingPanel] = useState<SelectionPanel | null>(panel);

  const slideY = useSharedValue(selection.active ? 0 : 16);

  if (panel && panel !== closingPanel) {
    setClosingPanel(panel);
  }

  useEffect(() => {
    if (!selection.active) {
      slideY.set(16);
      return;
    }
    if (reduceMotion) {
      slideY.set(0);
      return;
    }
    slideY.set(16);
    slideY.set(withTiming(0, { duration: 190, easing: Easing.out(Easing.cubic) }));
  }, [reduceMotion, selection.active, slideY]);

  const animatedBarStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: slideY.get() }],
  }));

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      onHeightChange?.(event.nativeEvent.layout.height);
    },
    [onHeightChange],
  );

  const canDownload = allowOffline && canSaveOffline && selected.some((t) => t.source === 'server');
  const hasSelection = selected.length > 0;

  const cancel = useCallback(() => setPanel(null), [setPanel]);
  const handlePanelClosed = useCallback(() => setClosingPanel(null), []);

  async function download() {
    if (!hasSelection) return;
    triggerHaptic('light');
    const failed = await saveSongsOffline(selected, (i, total) =>
      setProgress(`Saving ${i} of ${total}…`),
    );
    setProgress('');
    close();
    if (failed.length) {
      Alert.alert(
        'Some songs could not be saved',
        failed
          .slice(0, 4)
          .map((t) => t.title)
          .join('\n'),
      );
    }
  }

  const activePanel = panel ?? closingPanel;

  if (!selection.active && !closingPanel) return null;

  return (
    <>
      {selection.active ? (
        <Animated.View
          onLayout={handleLayout}
          style={[styles.barWrap, { bottom: bottomOffset }, animatedBarStyle]}
        >
          <BlurSurface
            blurTarget={blurTarget}
            intensity={22}
            tintColor="rgba(0, 0, 0, 0.82)"
            borderRadius={18}
          />

          <View style={styles.barContent}>
            <View style={styles.headerRow}>
              <Text style={[styles.heading, styles.flexOne]}>
                {progress || `${selected.length} selected`}
              </Text>
              {!progress ? (
                <>
                  <Pressable
                    hitSlop={8}
                    onPress={() => {
                      triggerHaptic('light');
                      selection.all();
                    }}
                    style={({ pressed }) => [styles.selectAllPill, pressed && styles.pressed]}
                  >
                    <Text style={styles.label}>Select all</Text>
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Exit selection"
                    hitSlop={8}
                    onPress={close}
                    style={({ pressed }) => [styles.closeIconBtn, pressed && styles.pressed]}
                  >
                    <Ionicons name="close" color={Palette.text} size={18} />
                  </Pressable>
                </>
              ) : null}
            </View>

            {!progress ? (
              <View style={styles.actionsRow}>
                <Action
                  icon="heart-outline"
                  label="Like"
                  disabled={!hasSelection}
                  run={() => {
                    if (!hasSelection) return;
                    const chosenSongs = selected;
                    triggerHaptic('light');
                    useLibraryStore.getState().likeTracks(chosenSongs);
                    close();
                    onLiked?.(chosenSongs);
                  }}
                />
                <Action
                  icon="add-circle-outline"
                  label="Playlist"
                  disabled={!hasSelection}
                  run={() => {
                    if (!hasSelection) return;
                    triggerHaptic('light');
                    setPanel({ type: 'playlist', songs: selected });
                  }}
                />
                {canDownload ? (
                  <Action
                    icon="download-outline"
                    label="Offline"
                    run={() => void download()}
                  />
                ) : null}
                {allowDelete ? (
                  <Action
                    icon="trash-outline"
                    label="Delete"
                    disabled={!hasSelection}
                    run={() => {
                      if (!hasSelection) return;
                      triggerHaptic('light');
                      setPanel({ type: 'delete', songs: selected });
                    }}
                    danger
                  />
                ) : null}
              </View>
            ) : null}
          </View>
          <View pointerEvents="none" style={styles.barBorderOverlay} />
        </Animated.View>
      ) : null}

      <GlassSheet
        visible={Boolean(panel)}
        onClose={cancel}
        onClosed={handlePanelClosed}
        maxHeight="88%"
        keyboardAvoiding
      >
        {activePanel ? (
          <View style={[styles.drawerInner, { paddingBottom: Math.max(insets.bottom + 14, 28) }]}>
            <View style={styles.handle} />
            <SheetScrollView keyboardShouldPersistTaps="handled">
              {activePanel.type === 'delete' ? (
                <DeleteSongsForm songs={activePanel.songs} cancel={cancel} done={close} />
              ) : (
                <>
                  <PlaylistPicker
                    songs={activePanel.songs}
                    done={() => {
                      const savedSongs = activePanel.songs;
                      close();
                      onAddedToPlaylist?.(savedSongs);
                    }}
                  />
                  <Pressable
                    style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                    onPress={cancel}
                  >
                    <Text style={styles.label}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </SheetScrollView>
          </View>
        ) : null}
      </GlassSheet>
    </>
  );
}

function Action({
  icon,
  label,
  run,
  danger,
  disabled,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  run: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? Palette.danger : Palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={disabled ? { disabled: true } : undefined}
      disabled={disabled}
      style={({ pressed }) => [
        styles.action,
        danger && styles.actionDanger,
        disabled && styles.actionDisabled,
        pressed && !disabled && styles.pressed,
      ]}
      onPress={run}
    >
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.actionLabel, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flexOne: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  barWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 20,
    borderRadius: 18,
    overflow: 'hidden',
  },
  barBorderOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  barContent: {
    zIndex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    gap: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectAllPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.border,
  },
  closeIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heading: { color: Palette.text, fontWeight: '700', fontSize: 16.5 },
  label: { color: Palette.text, fontWeight: '600', fontSize: 12.5 },
  note: { color: Palette.textSecondary, lineHeight: 20, fontSize: 14 },
  error: { color: Palette.danger },
  button: {
    padding: 13,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.border,
    alignItems: 'center',
  },
  action: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(0, 0, 0, 0.46)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  actionDanger: {
    backgroundColor: 'rgba(0, 0, 0, 0.46)',
    borderColor: 'rgba(251, 113, 133, 0.28)',
  },
  actionDisabled: {
    opacity: 0.42,
  },
  actionLabel: {
    fontWeight: '700',
    fontSize: 11.5,
  },
  input: {
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    padding: 12,
    borderRadius: 10,
    color: Palette.text,
  },
  drawerInner: {
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    marginBottom: 8,
  },
  panel: { gap: 12, paddingVertical: 10, paddingBottom: 14 },
  playlistScroll: { maxHeight: 230 },
  playlistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  playlistName: {
    color: Palette.text,
    fontSize: 14.5,
    fontWeight: '600',
  },
  playlistCount: {
    color: Palette.textMuted,
    fontSize: 12,
  },
  emptyText: {
    color: Palette.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 14,
  },
  pressed: {
    opacity: 0.78,
  },
});
