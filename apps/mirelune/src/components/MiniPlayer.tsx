import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, {
  type ComponentRef,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  type LayoutChangeEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { ArtworkTile } from '@/components/ArtworkTile';
import { BlurSurface } from '@/components/BlurOverlayHost';
import { ContentTransition, playerEntrance } from '@/components/Motion';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { MiniPlayerHeight, Palette } from '@/constants/theme';
import { PlayerExpansionContext } from '@/hooks/use-player-dismiss';
import { audioEngine } from '@/services/audioEngine';
import { triggerHaptic } from '@/services/haptics';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

const DISMISS_EXTRA_TRAVEL = 14;
const SNAP_BACK_DURATION_MS = 210;
const DISMISS_MIN_DURATION_MS = 105;
const DISMISS_MAX_DURATION_MS = 195;
const EASE_OUT = Easing.out(Easing.cubic);
const EASE_IN = Easing.in(Easing.cubic);
const MINI_FAIL_OFFSET_X: [number, number] = [-18, 18];

interface MiniPlayerProps {
  blurTarget?: RefObject<ComponentRef<typeof View> | null> | null;
}

function MiniProgress() {
  const position = usePlayerStore((s) => s.positionSeconds);
  const duration = usePlayerStore((s) => s.durationSeconds);
  const progress = duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${progress}%` }]} />
    </View>
  );
}

export function MiniPlayer({ blurTarget }: MiniPlayerProps) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const expansion = useContext(PlayerExpansionContext);
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const playbackError = usePlayerStore((s) => s.error);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);

  const translateY = useSharedValue(0);
  const dragOpacity = useSharedValue(1);
  const heightSV = useSharedValue(MiniPlayerHeight);
  const dragBaseYSV = useSharedValue(0);
  const dragEngagedSV = useSharedValue(false);
  const lastVelocityYSV = useSharedValue(0);
  const dismissingSV = useSharedValue(false);
  const reduceMotionSV = useSharedValue(reduceMotion);

  const currentTrackId = currentTrack?.id ?? null;
  const currentTrackIdRef = useRef<string | null>(currentTrackId);
  const dismissingTrackIdRef = useRef<string | null>(null);
  const suppressPressRef = useRef(false);
  const pressResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    reduceMotionSV.set(reduceMotion);
  }, [reduceMotion, reduceMotionSV]);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
    if (currentTrackId && currentTrackId !== dismissingTrackIdRef.current) {
      dismissingTrackIdRef.current = null;
      dismissingSV.set(false);
      cancelAnimation(translateY);
      cancelAnimation(dragOpacity);
      translateY.set(0);
      dragOpacity.set(1);
    }
  }, [currentTrackId, dismissingSV, dragOpacity, translateY]);

  useEffect(() => {
    return () => {
      if (pressResetTimerRef.current) {
        clearTimeout(pressResetTimerRef.current);
      }
    };
  }, []);

  const markDragStarted = useCallback(() => {
    if (pressResetTimerRef.current) {
      clearTimeout(pressResetTimerRef.current);
      pressResetTimerRef.current = null;
    }
    suppressPressRef.current = true;
  }, []);

  const schedulePressUnlock = useCallback(() => {
    if (pressResetTimerRef.current) {
      clearTimeout(pressResetTimerRef.current);
    }
    pressResetTimerRef.current = setTimeout(() => {
      pressResetTimerRef.current = null;
      suppressPressRef.current = false;
    }, 220);
  }, []);

  const notifyDismissStarted = useCallback(() => {
    dismissingTrackIdRef.current = currentTrackIdRef.current;
    suppressPressRef.current = true;
    setPlaylistTrack(null);
    triggerHaptic('light');
    audioEngine.stopForDismiss();
  }, []);

  const completeDismiss = useCallback(() => {
    const dismissedId = dismissingTrackIdRef.current;
    dismissingTrackIdRef.current = null;
    const liveTrackId = usePlayerStore.getState().currentTrack?.id ?? null;
    if (!dismissedId || liveTrackId === dismissedId) {
      audioEngine.clearQueue();
    }
  }, []);

  const handleAccessibilityDismiss = useCallback(() => {
    if (dismissingSV.get()) return;
    dismissingSV.set(true);
    notifyDismissStarted();
    const miniH = heightSV.get() > 0 ? heightSV.get() : MiniPlayerHeight;
    const dismissTravel = miniH + DISMISS_EXTRA_TRAVEL;

    if (reduceMotionSV.get()) {
      translateY.set(dismissTravel);
      dragOpacity.set(0);
      completeDismiss();
      return;
    }

    dragOpacity.set(withTiming(0, { duration: DISMISS_MAX_DURATION_MS, easing: EASE_IN }));
    translateY.set(
      withTiming(dismissTravel, { duration: DISMISS_MAX_DURATION_MS, easing: EASE_OUT }, (finished) => {
        if (finished) {
          scheduleOnRN(completeDismiss);
        }
      }),
    );
  }, [
    completeDismiss,
    dismissingSV,
    dragOpacity,
    heightSV,
    notifyDismissStarted,
    reduceMotionSV,
    translateY,
  ]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight > 0) {
        heightSV.set(nextHeight);
      }
    },
    [heightSV],
  );

  const panConfig = useMemo(
    () => ({
      activeOffsetY: 8,
      failOffsetX: MINI_FAIL_OFFSET_X,
      onBegin: () => {
        'worklet';
        if (dismissingSV.get()) return;
        dragEngagedSV.set(false);
        lastVelocityYSV.set(0);
      },
      onUpdate: (event: { translationY: number; velocityY: number }) => {
        'worklet';
        if (dismissingSV.get()) return;
        lastVelocityYSV.set(event.velocityY);

        if (!dragEngagedSV.get()) {
          cancelAnimation(translateY);
          cancelAnimation(dragOpacity);
          dragEngagedSV.set(true);
          // Preserve in-flight snap-back offset so catching the bar mid-return never jumps.
          dragBaseYSV.set(event.translationY - translateY.get());
          scheduleOnRN(markDragStarted);
        }

        const miniH = heightSV.get() > 0 ? heightSV.get() : MiniPlayerHeight;
        const dismissTravel = miniH + DISMISS_EXTRA_TRAVEL;
        const rawDelta = event.translationY - dragBaseYSV.get();

        let nextY: number;
        if (rawDelta < 0) {
          nextY = Math.max(-8, rawDelta * 0.18);
        } else if (rawDelta <= dismissTravel) {
          nextY = rawDelta;
        } else {
          nextY = dismissTravel + (rawDelta - dismissTravel) * 0.18;
        }

        translateY.set(nextY);
        const progress = Math.max(0, Math.min(1, nextY / dismissTravel));
        dragOpacity.set(1 - progress * 0.72);
      },
      onDeactivate: (event: { velocityY: number }) => {
        'worklet';
        lastVelocityYSV.set(event.velocityY);
      },
      onFinalize: () => {
        'worklet';
        const wasEngaged = dragEngagedSV.get();
        dragEngagedSV.set(false);
        if (!wasEngaged) return;

        scheduleOnRN(schedulePressUnlock);
        if (dismissingSV.get()) return;

        const miniH = heightSV.get() > 0 ? heightSV.get() : MiniPlayerHeight;
        const dismissTravel = miniH + DISMISS_EXTRA_TRAVEL;
        const currentY = translateY.get();
        const velocityY = lastVelocityYSV.get();
        const projectedY = currentY + velocityY * 0.14;

        const flickDown = velocityY > 450 && currentY > 8;
        const pulledPastHalf = currentY > miniH * 0.42 && velocityY >= -250;
        const momentumPast = projectedY > miniH * 0.58 && velocityY > 120;
        const shouldDismiss = flickDown || pulledPastHalf || momentumPast;

        if (shouldDismiss) {
          dismissingSV.set(true);
          scheduleOnRN(notifyDismissStarted);

          const remaining = Math.max(0, dismissTravel - currentY);
          const speed = Math.max(velocityY, 680);
          const duration = reduceMotionSV.get()
            ? 0
            : Math.max(
                DISMISS_MIN_DURATION_MS,
                Math.min(DISMISS_MAX_DURATION_MS, Math.round((remaining / speed) * 1000)),
              );

          if (duration === 0) {
            translateY.set(dismissTravel);
            dragOpacity.set(0);
            scheduleOnRN(completeDismiss);
            return;
          }

          dragOpacity.set(withTiming(0, { duration, easing: EASE_IN }));
          translateY.set(
            withTiming(dismissTravel, { duration, easing: EASE_OUT }, (finished) => {
              if (finished) {
                scheduleOnRN(completeDismiss);
              }
            }),
          );
        } else {
          const duration = reduceMotionSV.get() ? 0 : SNAP_BACK_DURATION_MS;
          dragOpacity.set(withTiming(1, { duration, easing: EASE_OUT }));
          translateY.set(withTiming(0, { duration, easing: EASE_OUT }));
        }
      },
    }),
    [
      completeDismiss,
      dismissingSV,
      dragBaseYSV,
      dragEngagedSV,
      dragOpacity,
      heightSV,
      lastVelocityYSV,
      markDragStarted,
      notifyDismissStarted,
      reduceMotionSV,
      schedulePressUnlock,
      translateY,
    ],
  );

  const panGesture = usePanGesture(panConfig);

  const animatedDragStyle = useAnimatedStyle(() => {
    const y = translateY.get();
    const expanded = expansion?.get() ?? 0;
    const miniH = heightSV.get() > 0 ? heightSV.get() : MiniPlayerHeight;
    const progress = Math.max(0, Math.min(1, y / (miniH + DISMISS_EXTRA_TRAVEL)));
    const scale = interpolate(progress, [0, 1], [1, 0.965]);
    return {
      opacity: dragOpacity.get() * (1 - expanded),
      transform: reduceMotion ? [] : [{ translateY: y - expanded * 12 }, { scale }],
    };
  });

  if (!currentTrack) {
    return null;
  }

  return (
    <>
      <Animated.View entering={playerEntrance(reduceMotion)}>
        <GestureDetector gesture={panGesture}>
          <Animated.View onLayout={handleLayout} style={[styles.wrapper, animatedDragStyle]}>
            <BlurSurface
              blurTarget={blurTarget}
              intensity={22}
              tintColor="rgba(0, 0, 0, 0.82)"
              borderRadius={16}
            />
            <Pressable
              accessibilityHint="Tap to open full player, or drag down to stop playback and close"
              accessibilityActions={[{ name: 'dismiss', label: 'Close player and stop playback' }]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'dismiss') {
                  handleAccessibilityDismiss();
                }
              }}
              onPress={() => {
                if (suppressPressRef.current) return;
                router.push('/player');
              }}
              style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
            >
              <MiniProgress />

              <View style={styles.content}>
                <ContentTransition contentKey={currentTrack.id} style={styles.track}>
                  <ArtworkTile
                    seed={`${currentTrack.id}-${currentTrack.album}`}
                    artworkUrl={currentTrack.artworkUrl}
                    size={44}
                    borderRadius={9}
                    source={currentTrack.source}
                    isActive
                    isPlaying={isPlaying}
                  />

                  <View style={styles.meta}>
                    <Text numberOfLines={1} style={styles.title}>
                      {currentTrack.title}
                    </Text>
                    <View style={styles.subtitleRow}>
                      <Ionicons
                        name={currentTrack.source === 'device' ? 'phone-portrait-outline' : 'wifi-outline'}
                        size={11}
                        color={currentTrack.source === 'device' ? Palette.sky : Palette.emerald}
                      />
                      <Text numberOfLines={1} style={styles.artist}>
                        {playbackError ? 'Playback failed · Tap play to retry' : currentTrack.artist}
                      </Text>
                    </View>
                  </View>
                </ContentTransition>

                <View style={styles.controls}>
                  <Pressable
                    accessibilityLabel="Add to playlist"
                    onPress={(event) => {
                      event.stopPropagation();
                      if (suppressPressRef.current) return;
                      setPlaylistTrack(currentTrack);
                    }}
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.controlPressed]}
                  >
                    <Ionicons name="add-circle-outline" size={22} color={Palette.text} />
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ busy: isBuffering }}
                    accessibilityLabel={playbackError ? 'Retry playback' : isPlaying ? 'Pause' : 'Play'}
                    onPress={(e) => {
                      e.stopPropagation();
                      if (suppressPressRef.current) return;
                      audioEngine.togglePlayPause();
                    }}
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.controlPressed]}
                  >
                    {isBuffering ? (
                      <ActivityIndicator size="small" color={Palette.text} />
                    ) : (
                      <Ionicons
                        name={isPlaying ? 'pause' : 'play'}
                        size={22}
                        color={Palette.text}
                      />
                    )}
                  </Pressable>

                  <Pressable
                    accessibilityLabel="Next track"
                    onPress={(e) => {
                      e.stopPropagation();
                      if (suppressPressRef.current) return;
                      audioEngine.next();
                    }}
                    style={({ pressed }) => [styles.controlBtn, pressed && styles.controlPressed]}
                  >
                    <Ionicons name="play-skip-forward" size={20} color={Palette.text} />
                  </Pressable>
                </View>
              </View>
            </Pressable>
            <View pointerEvents="none" style={styles.borderOverlay} />
          </Animated.View>
        </GestureDetector>
      </Animated.View>

      <TrackOptionsSheet
        playlistOnly
        track={playlistTrack}
        visible={!!playlistTrack}
        onClose={() => setPlaylistTrack(null)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: 10,
    marginBottom: 6,
    borderRadius: 16,
    overflow: 'hidden',
  },
  borderOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  pressable: {
    zIndex: 1,
    minHeight: 62,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.92,
  },
  progressTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2.5,
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  progressFill: {
    height: '100%',
    backgroundColor: Palette.primary,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 9,
    gap: 11,
  },
  track: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
  },
  meta: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: Palette.text,
    fontSize: 14,
    fontWeight: '700',
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  artist: {
    color: Palette.textSecondary,
    fontSize: 12,
    flexShrink: 1,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  controlBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlPressed: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
});
