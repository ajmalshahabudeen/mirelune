import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { GlassSheet, SheetScrollView } from '@/components/GlassSheet';
import { ContentTransition } from '@/components/Motion';
import { SleepOptions, SleepStatus, SoundOptions } from '@/components/playback-options';
import { DeleteSongsForm } from '@/components/SongSelection';
import { PlaylistForm, PlaylistStatus } from '@/components/playlist-form';
import { Palette, formatBytes, formatDuration } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { isTrackVisible } from '@/services/device-library';
import { triggerHaptic } from '@/services/haptics';
import { canSaveOffline } from '@/services/offline-songs';
import { shareSongFile, shareSongLink } from '@/services/song-sharing';
import { usePlaylistStore } from '@/store/playlist-store';
import { useIsFavorite, useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

type MenuPage = 'Options' | 'Sleep timer' | 'Sound modes' | 'Share song' | 'Playlist';

interface TrackOptionsSheetProps {
  track: Track | null;
  visible: boolean;
  onClose: () => void;
  contextTracks?: Track[];
  playlistOnly?: boolean;
  playerOptions?: boolean;
  onSelect?: (track: Track) => void;
}

export function TrackOptionsSheet({
  track,
  visible,
  onClose,
  contextTracks,
  onSelect,
  playerOptions = false,
  playlistOnly: directPlaylist = false,
}: TrackOptionsSheetProps) {
  const insets = useSafeAreaInsets();
  const playlists = useVisiblePlaylists();
  const { status, saving, addTrackToPlaylist, removeTrackFromPlaylist } = usePlaylistStore();

  const [retained, setRetained] = useState<{ track: Track; directPlaylist: boolean } | null>(null);
  if (visible && track && (track !== retained?.track || directPlaylist !== retained.directPlaylist)) {
    setRetained({ track, directPlaylist });
  }
  const activeTrack = retained?.track;
  const playlistOnly = retained?.directPlaylist;

  const hidden = useLibraryStore((s) => activeTrack && !isTrackVisible(activeTrack, s));
  const offlineCopies = useLibraryStore((s) => s.offlineCopies);
  const saveOffline = useLibraryStore((s) => s.saveOffline);
  const downloading = useLibraryStore((s) => !!activeTrack && s.savingOffline.has(activeTrack.id));
  const isFav = useIsFavorite(activeTrack);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [panel, setPanel] = useState<MenuPage>('Options');
  const soundMode = usePlayerStore((s) => s.soundMode);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    if (hidden && visible) onClose();
  }, [hidden, visible, onClose]);

  const closeAll = useCallback(() => {
    if (usePlaylistStore.getState().saving) return;
    onClose();
  }, [onClose]);

  const handleClosed = useCallback(() => {
    setPanel('Options');
    setConfirmId(null);
    setSaveError(null);
    setRetained(null);
  }, []);

  if (!activeTrack || (hidden && visible)) return null;

  const sheetVisible = visible && Boolean(track) && !hidden;
  const page = playlistOnly ? 'Playlist' : confirmId === activeTrack.id ? 'Delete' : panel;

  return (
    <GlassSheet
      visible={sheetVisible}
      onClose={closeAll}
      onClosed={handleClosed}
      closeDisabled={saving}
      maxHeight="94%"
      animateContentChanges
      keyboardAvoiding
    >
      <View style={[styles.sheetInner, { paddingBottom: Math.max(insets.bottom + 14, 28) }]}>
        <View style={styles.handle} />

        <View style={styles.header}>
          <ArtworkTile
            seed={`${activeTrack.id}-${activeTrack.album}`}
            artworkUrl={activeTrack.artworkUrl}
            size={54}
            borderRadius={12}
            source={activeTrack.source}
          />
          <View style={styles.headerMeta}>
            <Text numberOfLines={1} style={styles.trackTitle}>
              {activeTrack.title}
            </Text>
            <Text numberOfLines={1} style={styles.trackSubtitle}>
              {activeTrack.artist} · {activeTrack.album}
            </Text>
            <Text numberOfLines={1} style={styles.techLine}>
              {activeTrack.source === 'device'
                ? 'Device Storage'
                : `Server (${activeTrack.driveKey ?? 'LAN'})`}
              {activeTrack.extension ? ` · ${activeTrack.extension.replace('.', '').toUpperCase()}` : ''}
              {activeTrack.bitrate ? ` · ${Math.round(activeTrack.bitrate / 1000)} kbps` : ''}
              {activeTrack.sizeBytes ? ` · ${formatBytes(activeTrack.sizeBytes)}` : ''}
              {activeTrack.durationSeconds ? ` · ${formatDuration(activeTrack.durationSeconds)}` : ''}
            </Text>
          </View>
        </View>

        <ContentTransition
          contentKey={page}
          variant={page === 'Options' ? 'menu' : 'submenu'}
          style={styles.body}
        >
          {page === 'Delete' ? (
            <SheetScrollView keyboardShouldPersistTaps="handled">
              <DeleteSongsForm songs={[activeTrack]} cancel={() => setConfirmId(null)} done={closeAll} />
            </SheetScrollView>
          ) : page === 'Sleep timer' || page === 'Sound modes' || page === 'Share song' ? (
            <View style={styles.playlistPicker}>
              <View style={styles.pickerHeader}>
                <Pressable accessibilityLabel="Back to song options" hitSlop={10} onPress={() => setPanel('Options')}>
                  <Ionicons name="arrow-back" size={20} color={Palette.text} />
                </Pressable>
                <Text style={styles.pickerTitle}>{page}</Text>
                <Pressable onPress={closeAll} hitSlop={10}>
                  <Text style={[styles.pickerTitle, { color: Palette.primary }]}>Done</Text>
                </Pressable>
              </View>
              <SheetScrollView>
                {page === 'Sleep timer' && <SleepOptions back={() => setPanel('Options')} />}
                {page === 'Sound modes' && <SoundOptions />}
                {page === 'Share song' && <ShareOptions track={activeTrack} visible={sheetVisible} />}
              </SheetScrollView>
            </View>
          ) : page === 'Options' ? (
            <SheetScrollView contentContainerStyle={styles.actionList}>
              {playerOptions && (
                <>
                  <ActionItem
                    icon="moon-outline"
                    label="Sleep timer"
                    detail={<SleepStatus />}
                    onPress={() => setPanel('Sleep timer')}
                  />
                  <ActionItem
                    icon="options-outline"
                    label="Sound modes"
                    detail={<Text style={styles.trackSubtitle}>{soundMode}</Text>}
                    onPress={() => setPanel('Sound modes')}
                  />
                </>
              )}
              <ActionItem
                icon="share-social-outline"
                label="Share song"
                onPress={() => setPanel('Share song')}
              />
              <ActionItem
                icon="play"
                label="Play Now"
                onPress={() => {
                  void audioEngine.playTrack(activeTrack, contextTracks);
                  closeAll();
                }}
              />
              <ActionItem
                icon="play-skip-forward-outline"
                label="Play Next"
                onPress={() => {
                  audioEngine.addNext(activeTrack);
                  closeAll();
                }}
              />
              <ActionItem
                icon="list-outline"
                label="Add to Queue"
                onPress={() => {
                  audioEngine.appendToQueue(activeTrack);
                  closeAll();
                }}
              />
              {canSaveOffline && activeTrack.source === 'server' ? (
                <>
                  <ActionItem
                    icon="download-outline"
                    label={downloading ? 'Saving offline…' : 'Offline save'}
                    disabled={downloading}
                    onPress={() => {
                      triggerHaptic('light');
                      setSaveError(null);
                      void saveOffline(activeTrack).catch((error: Error) =>
                        setSaveError({ id: activeTrack.id, message: error.message }),
                      );
                    }}
                  />
                  {saveError?.id === activeTrack.id ? (
                    <Text accessibilityRole="alert" style={styles.errorText}>
                      {saveError.message}
                    </Text>
                  ) : null}
                </>
              ) : null}
              <ActionItem
                icon={isFav ? 'heart' : 'heart-outline'}
                iconColor={isFav ? Palette.primary : Palette.text}
                label={isFav ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                onPress={() => {
                  triggerHaptic('light');
                  toggleFavorite(activeTrack);
                  closeAll();
                }}
              />
              <ActionItem
                icon="add-circle-outline"
                label="Add to Playlist"
                onPress={() => {
                  triggerHaptic('light');
                  setPanel('Playlist');
                }}
              />
              {onSelect && contextTracks?.some((item) => item.id === activeTrack.id) ? (
                <ActionItem
                  icon="checkmark-done-outline"
                  label="Select songs"
                  onPress={() => {
                    triggerHaptic('light');
                    closeAll();
                    onSelect(activeTrack);
                  }}
                />
              ) : null}
              <ActionItem
                icon="trash-outline"
                iconColor={Palette.danger}
                label="Delete"
                disabled={downloading}
                onPress={() => {
                  triggerHaptic('light');
                  setConfirmId(activeTrack.id);
                }}
              />
            </SheetScrollView>
          ) : (
            <View style={styles.playlistPicker}>
              <View style={styles.pickerHeader}>
                {!playlistOnly ? (
                  <Pressable
                    accessibilityLabel="Back to song options"
                    hitSlop={10}
                    onPress={() => setPanel('Options')}
                  >
                    <Ionicons name="arrow-back" size={20} color={Palette.text} />
                  </Pressable>
                ) : null}
                <Text style={styles.pickerTitle}>Add to Playlist</Text>
                <Pressable onPress={closeAll} hitSlop={10} disabled={saving}>
                  <Text style={[styles.pickerTitle, { color: Palette.primary }]}>Done</Text>
                </Pressable>
              </View>
              <PlaylistStatus />
              {status === 'ready' ? (
                <>
                  <PlaylistForm track={activeTrack} onClose={closeAll} />
                  <SheetScrollView style={styles.playlistScroll} keyboardShouldPersistTaps="handled">
                    {playlists.length === 0 ? (
                      <Text style={styles.emptyText}>
                        Create your first playlist with this song.
                      </Text>
                    ) : (
                      playlists.map((pl) => {
                        const included = pl.trackIds.includes(activeTrack.id);
                        return (
                          <Pressable
                            key={pl.id}
                            accessibilityRole="checkbox"
                            aria-checked={included}
                            disabled={saving}
                            onPress={() => {
                              triggerHaptic('light');
                              void (included
                                ? removeTrackFromPlaylist(pl.id, activeTrack.id, offlineCopies)
                                : addTrackToPlaylist(pl.id, activeTrack));
                            }}
                            style={({ pressed }) => [
                              styles.playlistItem,
                              pressed && styles.itemPressed,
                            ]}
                          >
                            <Ionicons
                              name={included ? 'checkmark-circle' : 'ellipse-outline'}
                              size={22}
                              color={included ? Palette.emerald : Palette.textSecondary}
                            />
                            <View style={styles.playlistMeta}>
                              <Text numberOfLines={1} style={styles.playlistName}>
                                {pl.name}
                              </Text>
                              <Text style={styles.playlistCount}>
                                {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })
                    )}
                  </SheetScrollView>
                </>
              ) : null}
            </View>
          )}
        </ContentTransition>
      </View>
    </GlassSheet>
  );
}

function ShareOptions({ track, visible }: { track: Track; visible: boolean }) {
  const [busy, setBusy] = useState<'file' | 'link' | null>(null);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), [visible, track.id]);

  async function share(kind: 'link' | 'file') {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(kind);
    setError('');
    setPercent(0);
    try {
      if (kind === 'link') await shareSongLink(track);
      else await shareSongFile(track, useLibraryStore.getState().serverUrl, controller.signal, setPercent);
    } catch {
      if (!controller.signal.aborted) {
        setError(kind === 'link'
          ? 'Could not open link sharing on this device.'
          : 'Could not share this file. Check the song, connection and free space, then try again.');
      }
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  }

  return (
    <>
      <ActionItem icon="link-outline" label="Share link" disabled={!!busy} onPress={() => void share('link')} />
      <Text style={styles.trackSubtitle}>
        Opens the song in Mirelune if the recipient has it on their device or server.
      </Text>
      {process.env.EXPO_OS !== 'web' && (
        <>
          <ActionItem
            icon="document-outline"
            label={busy === 'file'
              ? percent > 0 && percent < 100 ? 'Downloading… ' + percent + '%' : 'Preparing audio file…'
              : 'Share audio file'}
            disabled={!!busy}
            onPress={() => void share('file')}
          />
          <Text style={styles.trackSubtitle}>
            {track.source === 'server'
              ? 'Downloads a temporary copy from your server before sharing.'
              : 'Sends a copy of the audio file from your device.'}
          </Text>
        </>
      )}
      {error ? <Text accessibilityRole="alert" style={styles.errorText}>{error}</Text> : null}
    </>
  );
}

function ActionItem({
  icon,
  label,
  iconColor = Palette.text,
  detail,
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  iconColor?: string;
  detail?: React.ReactNode;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.actionItem, pressed && styles.itemPressed, disabled && { opacity: 0.6 }]}
    >
      <Ionicons name={icon} size={20} color={iconColor} />
      <Text style={styles.actionText}>{label}</Text>
      {detail}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheetInner: {
    flexShrink: 1,
    paddingHorizontal: 18,
    paddingTop: 10,
  },
  body: {
    flexShrink: 1,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderColor: Palette.border,
  },
  headerMeta: {
    flex: 1,
    gap: 3,
  },
  trackTitle: {
    color: Palette.text,
    fontSize: 16,
    fontWeight: '700',
  },
  trackSubtitle: {
    color: Palette.textSecondary,
    fontSize: 13,
  },
  techLine: {
    color: Palette.textMuted,
    fontSize: 11,
  },
  actionList: {
    paddingTop: 8,
    gap: 2,
  },
  actionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 13,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  itemPressed: {
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  actionText: {
    flex: 1,
    color: Palette.text,
    fontSize: 15,
    fontWeight: '600',
  },
  errorText: {
    color: Palette.danger,
    fontSize: 12.5,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  playlistPicker: {
    flexShrink: 1,
    paddingTop: 12,
    gap: 12,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 36,
  },
  pickerTitle: {
    flexGrow: 1,
    color: Palette.text,
    fontSize: 15,
    fontWeight: '700',
  },
  playlistScroll: {
    maxHeight: 220,
  },
  emptyText: {
    color: Palette.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 16,
  },
  playlistItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: 10,
  },
  playlistMeta: {
    flex: 1,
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
});
