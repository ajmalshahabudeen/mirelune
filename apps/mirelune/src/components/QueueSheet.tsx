import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ArtworkTile } from '@/components/ArtworkTile';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
import { queueEntrance } from '@/components/Motion';
import { PlaybackHighlight, PlaybackTitle } from '@/components/playback-highlight';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { Palette, formatDuration } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

interface QueueSheetProps {
  visible: boolean;
  onClose: () => void;
}

export function QueueSheet({ visible, onClose }: QueueSheetProps) {
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const selection = useSongSelection(queue);
  function close() {
    selection.close();
    setSelectedTrack(null);
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} />
        <Animated.View entering={queueEntrance} style={styles.sheet}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Up Next Queue</Text>
              <Text style={styles.subtitle}>
                {queue.length} track{queue.length === 1 ? '' : 's'} · Hold for options
              </Text>
            </View>
            <View style={styles.headerActions}>
              {queue.length > 0 && !selection.active ? (
                <Pressable
                  onPress={() => {
                    audioEngine.clearQueue();
                    close();
                  }}
                  style={styles.clearBtn}
                >
                  <Text style={styles.clearText}>Clear</Text>
                </Pressable>
              ) : null}
              <Pressable onPress={close} style={styles.closeBtn}>
                <Ionicons name="close" size={20} color={Palette.text} />
              </Pressable>
            </View>
          </View>

          <SelectionBar selection={selection} />
          <FlatList
            extraData={selection.ids}
            data={queue}
            keyExtractor={(item, idx) => `${item.id}-${idx}`}
            contentContainerStyle={styles.listContent}
            renderItem={({ item, index }) => {
              const isCurrent = index === currentIndex;
              const canMoveUp = index > 0 && index !== currentIndex && index - 1 !== currentIndex;
              const canMoveDown =
                index < queue.length - 1 && index !== currentIndex && index + 1 !== currentIndex;

              return (
                <Pressable
                  accessibilityRole={selection.active ? 'checkbox' : 'button'}
                  accessibilityState={selection.active ? { checked: selection.ids.has(item.id) } : undefined}
                  onPress={() => selection.active ? selection.toggle(item) : audioEngine.skipTo(index)}
                  onLongPress={() => selection.active ? selection.toggle(item) : setSelectedTrack(item)}
                  style={({ pressed }) => [styles.itemRow, pressed && styles.pressed]}
                >
                  <PlaybackHighlight offset={currentIndex - index} />
                  <ArtworkTile
                    seed={`${item.id}-${item.album}`}
                    artworkUrl={item.artworkUrl}
                    size={42}
                    borderRadius={8}
                    source={item.source}
                    isActive={isCurrent}
                    isPlaying={isCurrent && isPlaying}
                  />
                  <View style={styles.itemMeta}>
                    <PlaybackTitle style={styles.itemTitle} active={isCurrent}>
                      {item.title}
                    </PlaybackTitle>
                    <Text numberOfLines={1} style={styles.itemSub}>
                      {item.artist} · {formatDuration(item.durationSeconds)}
                    </Text>
                  </View>

                  {selection.active ? (
                    <Ionicons name={selection.ids.has(item.id) ? 'checkmark-circle' : 'ellipse-outline'}
                      size={22} color={selection.ids.has(item.id) ? Palette.primary : Palette.textMuted} />
                  ) : <View style={styles.itemControls}>
                    {canMoveUp ? (
                      <Pressable
                        onPress={() => audioEngine.moveQueueItem(index, index - 1)}
                        hitSlop={6}
                        style={styles.smallBtn}
                      >
                        <Ionicons name="chevron-up" size={16} color={Palette.textSecondary} />
                      </Pressable>
                    ) : null}
                    {canMoveDown ? (
                      <Pressable
                        onPress={() => audioEngine.moveQueueItem(index, index + 1)}
                        hitSlop={6}
                        style={styles.smallBtn}
                      >
                        <Ionicons name="chevron-down" size={16} color={Palette.textSecondary} />
                      </Pressable>
                    ) : null}
                    <Pressable
                      onPress={() => audioEngine.removeFromQueue(index)}
                      hitSlop={6}
                      style={styles.smallBtn}
                    >
                      <Ionicons name="close-circle-outline" size={18} color={Palette.textMuted} />
                    </Pressable>
                  </View>}
                </Pressable>
              );
            }}
          />
        </Animated.View>
        <TrackOptionsSheet
          onSelect={selection.start}
          track={selectedTrack}
          visible={!!selectedTrack}
          onClose={() => setSelectedTrack(null)}
          contextTracks={queue}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.7)',
  },
  sheet: {
    height: '72%',
    backgroundColor: Palette.surfaceElevated,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 10,
    borderTopWidth: 1,
    borderColor: Palette.borderStrong,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.22)',
    marginBottom: 10,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderColor: Palette.border,
  },
  title: {
    color: Palette.text,
    fontSize: 17,
    fontWeight: '800',
  },
  subtitle: {
    color: Palette.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  clearBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Palette.card,
  },
  clearText: {
    color: Palette.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Palette.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingVertical: 8,
    paddingBottom: 32,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 9,
    gap: 10,
  },
  pressed: {
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  itemMeta: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  itemSub: {
    color: Palette.textSecondary,
    fontSize: 12,
  },
  itemControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  smallBtn: {
    padding: 4,
  },
});
