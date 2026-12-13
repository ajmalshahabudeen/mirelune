import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ArtworkTile } from '@/components/ArtworkTile';
import { MotionView } from '@/components/Motion';
import { Palette, formatBytes, formatDuration } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

interface TrackOptionsSheetProps {
  track: Track | null;
  visible: boolean;
  onClose: () => void;
  contextTracks?: Track[];
}

export function TrackOptionsSheet({
  track,
  visible,
  onClose,
  contextTracks,
}: TrackOptionsSheetProps) {
  const playlists = useLibraryStore((s) => s.playlists);
  const favoriteIds = useLibraryStore((s) => s.favoriteIds);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);
  const createPlaylist = useLibraryStore((s) => s.createPlaylist);
  const addTrackToPlaylist = useLibraryStore((s) => s.addTrackToPlaylist);

  const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  if (!track) return null;
  const isFav = favoriteIds.includes(track.id);

  function closeAll() {
    setShowPlaylistPicker(false);
    setNewPlaylistName('');
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={closeAll}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeAll} />
        <MotionView
          from={{ opacity: 0, translateY: 36 }}
          animate={{ opacity: 1, translateY: 0 }}
          transition={{ type: 'spring', damping: 22, stiffness: 220 }}
          style={styles.sheet}
        >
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
                {track.source === 'device' ? 'Device Storage' : `Server (${track.driveKey ?? 'LAN'})`}
                {track.extension ? ` · ${track.extension.replace('.', '').toUpperCase()}` : ''}
                {track.bitrate ? ` · ${Math.round(track.bitrate / 1000)} kbps` : ''}
                {track.sizeBytes ? ` · ${formatBytes(track.sizeBytes)}` : ''}
                {track.durationSeconds ? ` · ${formatDuration(track.durationSeconds)}` : ''}
              </Text>
            </View>
          </View>

          {!showPlaylistPicker ? (
            <View style={styles.actionList}>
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
              <ActionItem
                icon={isFav ? 'heart' : 'heart-outline'}
                iconColor={isFav ? Palette.primary : Palette.text}
                label={isFav ? 'Remove from Liked Songs' : 'Add to Liked Songs'}
                onPress={() => {
                  toggleFavorite(track.id);
                  closeAll();
                }}
              />
              <ActionItem
                icon="add-circle-outline"
                label="Add to Playlist"
                onPress={() => setShowPlaylistPicker(true)}
              />
            </View>
          ) : (
            <View style={styles.playlistPicker}>
              <View style={styles.pickerHeader}>
                <Pressable onPress={() => setShowPlaylistPicker(false)} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={18} color={Palette.text} />
                  <Text style={styles.pickerTitle}>Add to Playlist</Text>
                </Pressable>
              </View>

              <View style={styles.createRow}>
                <TextInput
                  value={newPlaylistName}
                  onChangeText={setNewPlaylistName}
                  placeholder="New playlist name..."
                  placeholderTextColor={Palette.textMuted}
                  style={styles.input}
                />
                <Pressable
                  onPress={() => {
                    createPlaylist(newPlaylistName, track.id);
                    closeAll();
                  }}
                  style={styles.createBtn}
                >
                  <Text style={styles.createBtnText}>Create</Text>
                </Pressable>
              </View>

              <ScrollView style={styles.playlistScroll}>
                {playlists.length === 0 ? (
                  <Text style={styles.emptyText}>No playlists yet. Create one above.</Text>
                ) : (
                  playlists.map((pl) => {
                    const alreadyIn = pl.trackIds.includes(track.id);
                    return (
                      <Pressable
                        key={pl.id}
                        onPress={() => {
                          addTrackToPlaylist(pl.id, track.id);
                          closeAll();
                        }}
                        style={({ pressed }) => [
                          styles.playlistItem,
                          pressed && styles.itemPressed,
                        ]}
                      >
                        <Ionicons
                          name={alreadyIn ? 'checkmark-circle' : 'musical-notes-outline'}
                          size={19}
                          color={alreadyIn ? Palette.emerald : Palette.textSecondary}
                        />
                        <View style={styles.playlistMeta}>
                          <Text style={styles.playlistName}>{pl.name}</Text>
                          <Text style={styles.playlistCount}>{pl.trackIds.length} songs</Text>
                        </View>
                      </Pressable>
                    );
                  })
                )}
              </ScrollView>
            </View>
          )}
        </MotionView>
      </View>
    </Modal>
  );
}

function ActionItem({
  icon,
  label,
  iconColor = Palette.text,
  onPress,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  iconColor?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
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
    paddingTop: 12,
    gap: 12,
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pickerTitle: {
    color: Palette.text,
    fontSize: 15,
    fontWeight: '700',
  },
  createRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    backgroundColor: Palette.surface,
    borderWidth: 1,
    borderColor: Palette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: Palette.text,
    fontSize: 14,
  },
  createBtn: {
    backgroundColor: Palette.primary,
    borderRadius: 12,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  createBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13.5,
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
