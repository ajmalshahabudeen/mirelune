import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated from 'react-native-reanimated';

import { ArtworkTile } from '@/components/ArtworkTile';
import { DeleteSongsForm } from '@/components/SongSelection';
import { trackOptionsEntrance } from '@/components/Motion';
import { PlaylistForm, PlaylistStatus } from '@/components/playlist-form';
import { Palette, formatBytes, formatDuration } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { isTrackVisible } from '@/services/device-library';
import { canSaveOffline } from '@/services/offline-songs';
import { usePlaylistStore } from '@/store/playlist-store';
import { useIsFavorite, useLibraryStore, useVisiblePlaylists } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

interface TrackOptionsSheetProps {
  track: Track | null;
  visible: boolean;
  onClose: () => void;
  contextTracks?: Track[];
  playlistOnly?: boolean;
  onSelect?: (track: Track) => void;
}

export function TrackOptionsSheet({
  track,
  visible,
  onClose,
  contextTracks,
  onSelect,
  playlistOnly = false,
}: TrackOptionsSheetProps) {
  const playlists = useVisiblePlaylists();
  const { status, saving, addTrackToPlaylist, removeTrackFromPlaylist } = usePlaylistStore();
  const hidden = useLibraryStore((s) => track && !isTrackVisible(track, s));
  const offlineCopies = useLibraryStore((s) => s.offlineCopies);
  const saveOffline = useLibraryStore((s) => s.saveOffline);
  const downloading = useLibraryStore((s) => !!track && s.savingOffline.has(track.id));
  const isFav = useIsFavorite(track);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    if (hidden && visible) onClose();
  }, [hidden, visible, onClose]);

  if (!track || hidden) return null;

  function closeAll() {
    if (usePlaylistStore.getState().saving) return;
    setShowPlaylistPicker(false);
    setConfirmId(null);
    setSaveError(null);
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={closeAll}>
      <KeyboardAvoidingView
        behavior={process.env.EXPO_OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={closeAll} />
        <Animated.View entering={trackOptionsEntrance} style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <ArtworkTile
              seed={`${track.id}-${track.album}`}
              artworkUrl={track.artworkUrl}
              size={54}
              borderRadius={12}
              source={track.source}
            />
            <View style={styles.headerMeta}>
              <Text numberOfLines={1} style={styles.trackTitle}>
                {track.title}
              </Text>
              <Text numberOfLines={1} style={styles.trackSubtitle}>
                {track.artist} · {track.album}
              </Text>
              <Text numberOfLines={1} style={styles.techLine}>
                {track.source === 'device'
                  ? 'Device Storage'
                  : `Server (${track.driveKey ?? 'LAN'})`}
                {track.extension ? ` · ${track.extension.replace('.', '').toUpperCase()}` : ''}
                {track.bitrate ? ` · ${Math.round(track.bitrate / 1000)} kbps` : ''}
                {track.sizeBytes ? ` · ${formatBytes(track.sizeBytes)}` : ''}
                {track.durationSeconds ? ` · ${formatDuration(track.durationSeconds)}` : ''}
              </Text>
            </View>
          </View>

          {!playlistOnly && confirmId === track.id ? (
            <ScrollView keyboardShouldPersistTaps="handled">
              <DeleteSongsForm songs={[track]} cancel={() => setConfirmId(null)} done={closeAll} />
            </ScrollView>
          ) : !playlistOnly && !showPlaylistPicker ? (
            <ScrollView contentContainerStyle={styles.actionList}>
              <ActionItem
                icon="play"
                label="Play Now"
                onPress={() => {
                  void audioEngine.playTrack(track, contextTracks);
                  closeAll();
                }}
              />
              <ActionItem
                icon="play-skip-forward-outline"
                label="Play Next"
                onPress={() => {
                  audioEngine.addNext(track);
                  closeAll();
                }}
              />
              <ActionItem
                icon="list-outline"
                label="Add to Queue"
                onPress={() => {
                  audioEngine.appendToQueue(track);
                  closeAll();
                }}
              />
              {canSaveOffline && track.source === 'server' ? (
                <>
                  <ActionItem
                    icon="download-outline"
                    label={downloading ? 'Saving offline…' : 'Offline save'}
                    disabled={downloading}
                    onPress={() => {
                      setSaveError(null);
                      void saveOffline(track).catch((error: Error) =>
                        setSaveError({ id: track.id, message: error.message }),
                      );
                    }}
                  />
                  {saveError?.id === track.id ? (
                    <Text accessibilityRole="alert" style={{ color: Palette.danger }}>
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
                  toggleFavorite(track);
                  closeAll();
                }}
              />
              <ActionItem
                icon="add-circle-outline"
                label="Add to Playlist"
                onPress={() => setShowPlaylistPicker(true)}
              />
              {onSelect && contextTracks?.some((item) => item.id === track.id) && (
                <ActionItem icon="checkmark-done-outline" label="Select songs" onPress={() => {
                  closeAll();
                  onSelect(track);
                }} />
              )}
              <ActionItem icon="trash-outline" iconColor={Palette.danger} label="Delete"
                disabled={downloading} onPress={() => setConfirmId(track.id)} />
            </ScrollView>
          ) : (
            <View style={styles.playlistPicker}>
              <View style={styles.pickerHeader}>
                {!playlistOnly ? (
                  <Pressable
                    accessibilityLabel="Back to song options"
                    hitSlop={10}
                    onPress={() => setShowPlaylistPicker(false)}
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
                  <PlaylistForm track={track} onClose={closeAll} />
                  <ScrollView style={styles.playlistScroll} keyboardShouldPersistTaps="handled">
                    {playlists.length === 0 ? (
                      <Text style={styles.emptyText}>
                        Create your first playlist with this song.
                      </Text>
                    ) : (
                      playlists.map((pl) => {
                        const included = pl.trackIds.includes(track.id);
                        return (
                          <Pressable
                            key={pl.id}
                            accessibilityRole="checkbox"
                            aria-checked={included}
                            disabled={saving}
                            onPress={() =>
                              void (included
                                ? removeTrackFromPlaylist(pl.id, track.id, offlineCopies)
                                : addTrackToPlaylist(pl.id, track))
                            }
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
                  </ScrollView>
                </>
              ) : null}
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ActionItem({
  icon,
  label,
  iconColor = Palette.text,
  disabled,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  iconColor?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.actionItem, pressed && styles.itemPressed]}
    >
      <Ionicons name={icon} size={20} color={iconColor} />
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  sheet: {
    maxHeight: '95%',
    backgroundColor: Palette.surfaceElevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 28,
    borderTopWidth: 1,
    borderColor: Palette.borderStrong,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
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
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  actionText: {
    color: Palette.text,
    fontSize: 15,
    fontWeight: '600',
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
