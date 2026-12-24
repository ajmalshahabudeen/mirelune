import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, withSpring } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ArtworkTile } from '@/components/ArtworkTile';
import { BlurOverlayProvider } from '@/components/BlurOverlayHost';
import { ContentTransition } from '@/components/Motion';
import { QueueSheet } from '@/components/QueueSheet';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { Palette, formatDuration, getArtworkGradient } from '@/constants/theme';
import { usePlayerDismiss } from '@/hooks/use-player-dismiss';
import { audioEngine } from '@/services/audioEngine';
import { triggerHaptic } from '@/services/haptics';
import { useIsFavorite, useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

function PlayerScrubber() {
  const [seekingValue, setSeekingValue] = useState<number | null>(null);
  const positionSeconds = usePlayerStore((s) => s.positionSeconds);
  const durationSeconds = usePlayerStore((s) => s.durationSeconds);
  const isLoaded = usePlayerStore((s) => s.isLoaded);
  const effectiveDuration = Math.max(durationSeconds, 1);
  const sliderVal = seekingValue ?? Math.min(positionSeconds, effectiveDuration);

  return (
    <View style={styles.scrubberSection}>
      <Slider
        accessibilityLabel="Playback position"
        disabled={!isLoaded || durationSeconds <= 0}
        style={styles.slider}
        minimumValue={0}
        maximumValue={effectiveDuration}
        value={sliderVal}
        minimumTrackTintColor={Palette.text}
        maximumTrackTintColor="rgba(255,255,255,0.22)"
        thumbTintColor={Palette.text}
        onValueChange={(val) => setSeekingValue(val)}
        onSlidingComplete={(val) => {
          setSeekingValue(null);
          if (usePlayerStore.getState().isLoaded) void audioEngine.seekTo(val);
        }}
      />
      <View style={styles.timeRow}>
        <Text style={styles.timeText}>{formatDuration(sliderVal)}</Text>
        <Text style={styles.timeText}>{formatDuration(durationSeconds)}</Text>
      </View>
    </View>
  );
}

export default function PlayerScreen() {
  const { width } = useWindowDimensions();
  const [artHeight, setArtHeight] = useState(310);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const queue = usePlayerStore((s) => s.queue);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const playbackError = usePlayerStore((s) => s.error);
  const shuffle = usePlayerStore((s) => s.shuffle);
  const repeatMode = usePlayerStore((s) => s.repeatMode);
  const playbackRate = usePlayerStore((s) => s.playbackRate);

  const isFavorite = useIsFavorite(currentTrack);
  const toggleFavorite = useLibraryStore((s) => s.toggleFavorite);

  const [queueVisible, setQueueVisible] = useState(false);
  const [options, setOptions] = useState<{ track: Track; playlistOnly: boolean } | null>(null);
  const { close, gesture, style: dragStyle } = usePlayerDismiss(!queueVisible && !options);
  const reduceMotion = useReducedMotion();
  const artworkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: reduceMotion ? 1 : withSpring(isPlaying ? 1 : 0.92, { damping: 16, stiffness: 150 }) }],
  }));

  if (!currentTrack) {
    return (
      <SafeAreaView style={styles.emptyContainer}>
        <Pressable onPress={close} style={styles.emptyBack}>
          <Ionicons name="chevron-down" size={26} color={Palette.text} />
        </Pressable>
        <Ionicons name="musical-notes-outline" size={56} color={Palette.textMuted} />
        <Text style={styles.emptyTitle}>Nothing playing right now</Text>
        <Text style={styles.emptySub}>Pick any local or server track to start listening.</Text>
      </SafeAreaView>
    );
  }

  const gradient = getArtworkGradient(`${currentTrack.id}-${currentTrack.album}`);
  const artSize = Math.min(310, Math.round(width * 0.76), artHeight);
  const extBadge = (currentTrack.extension ?? '').replace('.', '').toUpperCase();

  const sourceBanner =
    currentTrack.source === 'device'
      ? 'PLAYING FROM DEVICE STORAGE'
      : currentTrack.storageBackend === 's3' || currentTrack.driveKey === 's3'
        ? 'PLAYING FROM S3 CLOUD'
        : currentTrack.driveKey
          ? `PLAYING FROM ${currentTrack.driveKey.toUpperCase()}`
          : 'PLAYING FROM SERVER';

  const nextSpeed = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const target = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length] ?? 1;
    audioEngine.setPlaybackRate(target);
  };

  return (
    <Animated.View style={[styles.container, dragStyle]}>
      <BlurOverlayProvider>
        <ContentTransition contentKey={currentTrack.id} variant="fade" style={StyleSheet.absoluteFill}>
          <LinearGradient
            colors={[gradient[0], gradient[1], Palette.bg, Palette.bg]}
            locations={[0, 0.34, 0.72, 1]}
            style={StyleSheet.absoluteFill}
          />
        </ContentTransition>
        <View style={styles.darkScrim} />

        <SafeAreaView style={styles.safeArea}>
          <GestureDetector gesture={gesture}>
            <View style={styles.dragArea}>
              <View style={styles.handle} />
              <View style={styles.topBar}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close player"
                  accessibilityHint="Return to the mini-player without stopping playback"
                  hitSlop={6}
                  onPress={close}
                  style={({ pressed }) => [styles.topBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="chevron-down" size={24} color={Palette.text} />
                </Pressable>

                <ContentTransition contentKey={currentTrack.id} style={styles.sourceCol}>
                  <Text numberOfLines={1} style={styles.sourceLabel}>
                    {sourceBanner}
                  </Text>
                  <Text numberOfLines={1} style={styles.albumTop}>
                    {currentTrack.album}
                  </Text>
                </ContentTransition>

                <Pressable
                  accessibilityLabel="Track options"
                  onPress={() => setOptions({ track: currentTrack, playlistOnly: false })}
                  style={({ pressed }) => [styles.topBtn, pressed && styles.pressed]}
                >
                  <Ionicons name="ellipsis-horizontal" size={22} color={Palette.text} />
                </Pressable>
              </View>

              <View
                style={styles.artStage}
                onLayout={({ nativeEvent }) => setArtHeight(Math.floor(nativeEvent.layout.height))}
              >
                <Animated.View style={[styles.artShadow, artworkStyle]}>
                  <ContentTransition contentKey={currentTrack.id}>
                    <ArtworkTile
                      seed={`${currentTrack.id}-${currentTrack.album}`}
                      artworkUrl={currentTrack.artworkUrl}
                      size={artSize}
                      borderRadius={22}
                      source={currentTrack.source}
                    />
                  </ContentTransition>
                </Animated.View>
              </View>

              <View style={styles.metaSection}>
                <View style={styles.titleRow}>
                  <ContentTransition contentKey={currentTrack.id} style={styles.titleWrap}>
                    <Text numberOfLines={1} style={styles.trackTitle}>
                      {currentTrack.title}
                    </Text>
                    <Text
                      numberOfLines={playbackError ? 3 : 1}
                      style={[styles.trackArtist, playbackError && { color: Palette.danger }]}
                    >
                      {playbackError ?? currentTrack.artist}
                    </Text>
                  </ContentTransition>

                  <Pressable
                    accessibilityLabel="Add to playlist"
                    onPress={() => setOptions({ track: currentTrack, playlistOnly: true })}
                    style={({ pressed }) => [styles.favBtn, pressed && styles.pressed]}
                  >
                    <Ionicons name="add-circle-outline" size={27} color={Palette.text} />
                  </Pressable>
                  <Pressable
                    accessibilityLabel="Toggle favorite"
                    onPress={() => {
                      triggerHaptic('light');
                      toggleFavorite(currentTrack);
                    }}
                    style={({ pressed }) => [styles.favBtn, pressed && styles.pressed]}
                  >
                    <Ionicons
                      name={isFavorite ? 'heart' : 'heart-outline'}
                      size={26}
                      color={isFavorite ? Palette.primary : Palette.text}
                    />
                  </Pressable>
                </View>

                <View style={styles.specRow}>
                  {extBadge ? (
                    <View style={styles.specPill}>
                      <Text style={styles.specText}>{extBadge}</Text>
                    </View>
                  ) : null}
                  {currentTrack.bitrate ? (
                    <View style={styles.specPill}>
                      <Text style={styles.specText}>
                        {Math.round(currentTrack.bitrate / 1000)} kbps
                      </Text>
                    </View>
                  ) : null}
                  {currentTrack.sampleRate ? (
                    <View style={styles.specPill}>
                      <Text style={styles.specText}>
                        {(currentTrack.sampleRate / 1000).toFixed(1)} kHz
                      </Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </View>
          </GestureDetector>

          <PlayerScrubber key={currentTrack.id} />

          <View style={styles.transportRow}>
            <Pressable
              accessibilityLabel="Shuffle without repeats"
              accessibilityRole="switch"
              aria-checked={shuffle}
              onPress={() => audioEngine.toggleShuffle()}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <Ionicons
                name="shuffle"
                size={24}
                color={shuffle ? Palette.primary : Palette.textSecondary}
              />
              {shuffle ? <View style={styles.activeDot} /> : null}
            </Pressable>

            <Pressable
              accessibilityLabel="Previous track"
              onPress={() => audioEngine.previous()}
              style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
            >
              <Ionicons name="play-skip-back" size={30} color={Palette.text} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: isBuffering }}
              accessibilityLabel={playbackError ? 'Retry playback' : isPlaying ? 'Pause' : 'Play'}
              onPress={() => audioEngine.togglePlayPause()}
              style={({ pressed }) => [styles.playCircle, pressed && styles.playCirclePressed]}
            >
              {isBuffering ? (
                <ActivityIndicator size="small" color={Palette.bg} />
              ) : (
                <Ionicons
                  name={isPlaying ? 'pause' : 'play'}
                  size={34}
                  color={Palette.bg}
                  style={!isPlaying ? { marginLeft: 3 } : undefined}
                />
              )}
            </Pressable>

            <Pressable
              accessibilityLabel="Next track"
              onPress={() => audioEngine.next()}
              style={({ pressed }) => [styles.skipBtn, pressed && styles.pressed]}
            >
              <Ionicons name="play-skip-forward" size={30} color={Palette.text} />
            </Pressable>

            <Pressable
              accessibilityLabel="Repeat mode"
              onPress={() => audioEngine.cycleRepeatMode()}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
            >
              <Ionicons
                name="repeat"
                size={24}
                color={repeatMode !== 'none' ? Palette.primary : Palette.textSecondary}
              />
              {repeatMode === 'one' ? (
                <Text style={styles.repeatOneTag}>1</Text>
              ) : repeatMode === 'all' ? (
                <View style={styles.activeDot} />
              ) : null}
            </Pressable>
          </View>

          <View style={styles.bottomActions}>
            <Pressable
              onPress={nextSpeed}
              style={({ pressed }) => [styles.utilityPill, pressed && styles.pressed]}
            >
              <Ionicons name="speedometer-outline" size={16} color={Palette.textSecondary} />
              <Text style={styles.utilityText}>{playbackRate}x</Text>
            </Pressable>

            <Pressable
              onPress={() => setQueueVisible(true)}
              style={({ pressed }) => [styles.utilityPill, pressed && styles.pressed]}
            >
              <Ionicons name="list" size={16} color={Palette.textSecondary} />
              <Text style={styles.utilityText}>Up Next ({queue.length})</Text>
            </Pressable>
          </View>
        </SafeAreaView>

        <QueueSheet visible={queueVisible} onClose={() => setQueueVisible(false)} />
        <TrackOptionsSheet
          playerOptions
          track={options?.track ?? null}
          visible={!!options}
          playlistOnly={options?.playlistOnly}
          onClose={() => setOptions(null)}
          contextTracks={queue}
        />
      </BlurOverlayProvider>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  darkScrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  safeArea: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 22,
    paddingBottom: 16,
  },
  dragArea: {
    flex: 1,
    paddingBottom: 16,
  },
  handle: {
    height: 4,
    width: 40,
    borderRadius: 2,
    marginTop: 8,
    alignSelf: 'center',
    backgroundColor: Palette.borderStrong,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 6,
  },
  topBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sourceCol: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  sourceLabel: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 1.1,
  },
  albumTop: {
    color: Palette.text,
    fontSize: 13,
    fontWeight: '700',
    marginTop: 2,
  },
  artStage: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 12,
  },
  artShadow: {
    shadowColor: '#000000',
    shadowOpacity: 0.5,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 14 },
    elevation: 16,
  },
  metaSection: {
    gap: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  titleWrap: {
    flex: 1,
    gap: 3,
  },
  trackTitle: {
    color: Palette.text,
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.4,
  },
  trackArtist: {
    color: Palette.textSecondary,
    fontSize: 15.5,
    fontWeight: '600',
  },
  favBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  specRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  specPill: {
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.46)',
    borderWidth: 1,
    borderColor: Palette.border,
  },
  specText: {
    color: Palette.textSecondary,
    fontSize: 11,
    fontWeight: '700',
  },
  scrubberSection: {
    marginVertical: 8,
  },
  slider: {
    width: '100%',
    height: 36,
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: -4,
  },
  timeText: {
    color: Palette.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  secondaryBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBtn: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: Palette.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playCirclePressed: {
    transform: [{ scale: 0.95 }],
    opacity: 0.9,
  },
  activeDot: {
    position: 'absolute',
    bottom: 4,
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: Palette.primary,
  },
  repeatOneTag: {
    position: 'absolute',
    top: 6,
    right: 6,
    color: Palette.primary,
    fontSize: 10,
    fontWeight: '900',
  },
  bottomActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 4,
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  utilityText: {
    color: Palette.text,
    fontSize: 12.5,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
  emptyContainer: {
    flex: 1,
    backgroundColor: Palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  emptyBack: {
    position: 'absolute',
    top: 56,
    left: 20,
    padding: 8,
  },
  emptyTitle: {
    color: Palette.text,
    fontSize: 18,
    fontWeight: '700',
  },
  emptySub: {
    color: Palette.textSecondary,
    fontSize: 13.5,
    textAlign: 'center',
  },
});
