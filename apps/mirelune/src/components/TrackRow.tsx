import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ArtworkTile } from '@/components/ArtworkTile';
import type { SongSelection } from '@/components/SongSelection';
import { PlaybackHighlight, PlaybackTitle } from '@/components/playback-highlight';
import { Palette, formatDuration } from '@/constants/theme';
import { triggerHaptic } from '@/services/haptics';
import { useIsFavorite, useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

interface TrackRowProps {
  selection: SongSelection;
  track: Track;
  playingOffset: number;
  isPlaying?: boolean;
  onPress: () => void;
  onOptions: () => void;
}

export function TrackRow({
  selection,
  track,
  playingOffset,
  isPlaying = false,
  onPress,
  onOptions,
}: TrackRowProps) {
  const isActive = playingOffset === 0;
  const checked = selection.ids.has(track.id);
  const toggle = () => selection.toggle(track);
  const isFavorite = useIsFavorite(track);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const extLabel = (track.extension ?? '').replace('.', '').toUpperCase();
  const sourceLabel =
    track.source === 'device'
      ? 'Device'
      : track.storageBackend === 's3' || track.driveKey === 's3'
        ? 'S3 Cloud'
        : track.driveKey
          ? `${track.driveKey.toUpperCase()}:`
          : 'Server';

  return (
    <Pressable
      accessibilityRole={selection.active ? 'checkbox' : 'button'}
      accessibilityState={selection.active ? { checked } : undefined}
      onPress={selection.active ? toggle : onPress}
      onLongPress={selection.active ? toggle : onOptions}
      style={({ pressed }) => [styles.row, (checked || pressed) && styles.pressedRow]}
    >
      <PlaybackHighlight key={track.id} offset={playingOffset} />
      <ArtworkTile
        seed={`${track.id}-${track.album}`}
        artworkUrl={track.artworkUrl}
        size={50}
        borderRadius={10}
        source={track.source}
        isActive={isActive}
        isPlaying={isActive && isPlaying}
      />

      <View style={styles.meta}>
        <PlaybackTitle key={track.id} style={styles.title} active={isActive}>
          {track.title}
        </PlaybackTitle>
        <Text numberOfLines={1} style={styles.artistLine}>
          {track.artist}
          {track.album ? ` · ${track.album}` : ''}
        </Text>
        <View style={styles.badgeRow}>
          <View
            style={[
              styles.sourceChip,
              track.source === 'device' ? styles.deviceChip : styles.serverChip,
            ]}
          >
            <Ionicons
              name={track.source === 'device' ? 'phone-portrait-outline' : 'cloud-outline'}
              size={10}
              color={track.source === 'device' ? Palette.sky : Palette.emerald}
            />
            <Text
              style={[
                styles.sourceChipText,
                { color: track.source === 'device' ? Palette.sky : Palette.emerald },
              ]}
            >
              {sourceLabel}
            </Text>
          </View>

          {extLabel ? <Text style={styles.metaText}>{extLabel}</Text> : null}
          <Text style={styles.metaText}>{formatDuration(track.durationSeconds)}</Text>
        </View>
      </View>

      {selection.active ? (
        <Ionicons name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={24}
          color={checked ? Palette.primary : Palette.textSecondary} />
      ) : <View style={styles.actions}>
        <Pressable
          accessibilityLabel={isFavorite ? 'Remove favorite' : 'Add favorite'}
          onPress={() => {
            triggerHaptic('light');
            toggleFavorite(track);
          }}
          hitSlop={8}
          style={styles.iconAction}
        >
          <Ionicons
            name={isFavorite ? 'heart' : 'heart-outline'}
            size={18}
            color={isFavorite ? Palette.primary : Palette.textMuted}
          />
        </Pressable>

        <Pressable
          accessibilityLabel="Track options"
          onPress={onOptions}
          hitSlop={8}
          style={styles.iconAction}
        >
          <Ionicons name="ellipsis-vertical" size={18} color={Palette.textSecondary} />
        </Pressable>
      </View>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 12,
  },
  pressedRow: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  meta: {
    flex: 1,
    gap: 3,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  artistLine: {
    color: Palette.textSecondary,
    fontSize: 12.5,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 1,
  },
  sourceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
  },
  deviceChip: {
    backgroundColor: Palette.skySoft,
  },
  serverChip: {
    backgroundColor: Palette.emeraldSoft,
  },
  sourceChipText: {
    fontSize: 10,
    fontWeight: '700',
  },
  metaText: {
    color: Palette.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconAction: {
    padding: 6,
  },
});
