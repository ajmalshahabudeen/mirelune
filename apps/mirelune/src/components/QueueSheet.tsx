import { Ionicons } from '@expo/vector-icons';
import { BlurTargetView } from 'expo-blur';
import React, { type ComponentRef, useCallback, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { GlassSheet, SheetFlatList } from '@/components/GlassSheet';
import { SelectionBar, useSongSelection } from '@/components/SongSelection';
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
  const insets = useSafeAreaInsets();
  const queue = usePlayerStore((s) => s.queue);
  const currentIndex = usePlayerStore((s) => s.currentIndex);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
  const [selectionHeight, setSelectionHeight] = useState(102);
  const listTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const selection = useSongSelection(queue);
  const selectionBottomOffset = Math.max(insets.bottom + 8, 12);
  const listBottomPad = selectionBottomOffset + (selection.active ? selectionHeight + 16 : 20);

  const close = useCallback(() => {
    selection.close();
    setSelectedTrack(null);
    onClose();
  }, [onClose, selection]);

  return (
    <>
      <GlassSheet visible={visible} onClose={close} height="72%">
        <View style={styles.sheetInner}>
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
                  style={({ pressed }) => [styles.clearBtn, pressed && styles.pressed]}
                >
                  <Text style={styles.clearText}>Clear</Text>
                </Pressable>
              ) : null}
              <Pressable
                onPress={close}
                style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
              >
                <Ionicons name="close" size={20} color={Palette.text} />
              </Pressable>
            </View>
          </View>

          <View style={styles.listStage}>
            <BlurTargetView ref={listTargetRef} style={styles.listStage}>
              <View style={[styles.listStage, selection.active && styles.selectionCanvasBg]}>
                <SheetFlatList
                  extraData={selection.ids}
                  data={queue}
                  keyExtractor={(item, idx) => `${item.id}-${idx}`}
                  contentContainerStyle={[
                    styles.listContent,
                    { paddingBottom: listBottomPad },
                  ]}
                renderItem={({ item, index }) => {
                  const isCurrent = index === currentIndex;
                  const canMoveUp = index > 0 && index !== currentIndex && index - 1 !== currentIndex;
                  const canMoveDown =
                    index < queue.length - 1 && index !== currentIndex && index + 1 !== currentIndex;

                  return (
                    <Pressable
                      accessibilityRole={selection.active ? 'checkbox' : 'button'}
                      accessibilityState={selection.active ? { checked: selection.ids.has(item.id) } : undefined}
                      onPress={() => (selection.active ? selection.toggle(item) : audioEngine.skipTo(index))}
                      onLongPress={() => (selection.active ? selection.toggle(item) : setSelectedTrack(item))}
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
                        <Ionicons
                          name={selection.ids.has(item.id) ? 'checkmark-circle' : 'ellipse-outline'}
                          size={22}
                          color={selection.ids.has(item.id) ? Palette.primary : Palette.textMuted}
                        />
                      ) : (
                        <View style={styles.itemControls}>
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
                        </View>
                      )}
                    </Pressable>
                  );
                }}
              />
              </View>
            </BlurTargetView>
            <SelectionBar
              selection={selection}
              blurTarget={listTargetRef}
              bottomOffset={selectionBottomOffset}
              onHeightChange={setSelectionHeight}
            />
          </View>
        </View>
      </GlassSheet>

      <TrackOptionsSheet
        onSelect={selection.start}
        track={selectedTrack}
        visible={!!selectedTrack}
        onClose={() => setSelectedTrack(null)}
        contextTracks={queue}
      />
    </>
  );
}

const styles = StyleSheet.create({
  sheetInner: {
    flex: 1,
    paddingTop: 10,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.24)',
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
    backgroundColor: 'rgba(255,255,255,0.08)',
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
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listStage: {
    flex: 1,
  },
  selectionCanvasBg: {
    backgroundColor: Palette.bg,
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
    backgroundColor: 'rgba(255,255,255,0.06)',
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
