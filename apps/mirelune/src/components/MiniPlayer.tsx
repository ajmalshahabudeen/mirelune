import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { ArtworkTile } from '@/components/ArtworkTile';
import { miniPlayerEntrance } from '@/components/Motion';
import { TrackOptionsSheet } from '@/components/TrackOptionsSheet';
import { Palette } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import { usePlayerStore } from '@/store/usePlayerStore';
import type { Track } from '@/types/music';

export function MiniPlayer() {
  const router = useRouter();
  const currentTrack = usePlayerStore((s) => s.currentTrack);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const isBuffering = usePlayerStore((s) => s.isBuffering);
  const playbackError = usePlayerStore((s) => s.error);
  const positionSeconds = usePlayerStore((s) => s.positionSeconds);
  const durationSeconds = usePlayerStore((s) => s.durationSeconds);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null);

  if (!currentTrack) {
    return null;
  }

  const progressPct =
    durationSeconds > 0 ? Math.min(100, Math.max(0, (positionSeconds / durationSeconds) * 100)) : 0;

  return (
    <Animated.View entering={miniPlayerEntrance} style={styles.wrapper}>
      <Pressable
        onPress={() => router.push('/player')}
        style={({ pressed }) => [styles.pressable, pressed && styles.pressed]}
      >
        {Platform.OS !== 'web' ? (
          <BlurView intensity={55} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={styles.bgTint} />

        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
        </View>

        <View style={styles.content}>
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

          <View style={styles.controls}>
            <Pressable
              accessibilityLabel="Add to playlist"
              onPress={(event) => {
                event.stopPropagation();
                setPlaylistTrack(currentTrack);
              }}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.controlPressed]}
            >
              <Ionicons name="add-circle-outline" size={22} color={Palette.text} />
            </Pressable>
            <Pressable
              accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
              onPress={(e) => {
                e.stopPropagation();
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
                audioEngine.next();
              }}
              style={({ pressed }) => [styles.controlBtn, pressed && styles.controlPressed]}
            >
              <Ionicons name="play-skip-forward" size={20} color={Palette.text} />
            </Pressable>
          </View>
        </View>
      </Pressable>
      <TrackOptionsSheet
        playlistOnly
        track={playlistTrack}
        visible={!!playlistTrack}
        onClose={() => setPlaylistTrack(null)}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginHorizontal: 10,
    marginBottom: 6,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Palette.borderStrong,
  },
  pressable: {
    minHeight: 62,
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.92,
  },
  bgTint: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(20, 21, 29, 0.88)',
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
