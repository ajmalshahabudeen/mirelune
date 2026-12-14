import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { Palette, getArtworkGradient } from '@/constants/theme';
import type { TrackSource } from '@/types/music';

interface ArtworkTileProps {
  seed: string;
  artworkUrl?: string | null;
  size?: number;
  borderRadius?: number;
  source?: TrackSource;
  isActive?: boolean;
  isPlaying?: boolean;
}

const equalizerPulse = {
  from: { transform: [{ scaleY: 0.35 }] },
  to: { transform: [{ scaleY: 1 }] },
};

function PlayingEqualizer() {
  const reduceMotion = useReducedMotion();
  return (
    <View style={styles.eqOverlay}>
      {[0, 1, 2].map((bar) => (
        <Animated.View
          key={bar}
          style={[
            styles.eqBar,
            !reduceMotion && {
              animationName: equalizerPulse,
              animationDuration: 380 + bar * 110,
              animationDirection: 'alternate',
              animationIterationCount: 'infinite',
              animationTimingFunction: 'ease-in-out',
            },
          ]}
        />
      ))}
    </View>
  );
}

export function ArtworkTile({
  seed,
  artworkUrl,
  size = 50,
  borderRadius = 10,
  source,
  isActive = false,
  isPlaying = false,
}: ArtworkTileProps) {
  const gradient = getArtworkGradient(seed);

  return (
    <View style={[styles.container, { width: size, height: size, borderRadius }]}>
      {artworkUrl ? (
        <Image
          source={{ uri: artworkUrl }}
          style={{ width: size, height: size, borderRadius }}
          contentFit="cover"
        />
      ) : (
        <LinearGradient
          colors={[gradient[0], gradient[1], gradient[2]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.gradient, { borderRadius }]}
        >
          <View
            style={[
              styles.innerRing,
              {
                width: size * 0.62,
                height: size * 0.62,
                borderRadius: size * 0.31,
              },
            ]}
          >
            <Ionicons
              name={source === 'device' ? 'musical-note' : 'disc'}
              size={Math.max(16, Math.round(size * 0.34))}
              color="rgba(255,255,255,0.92)"
            />
          </View>
        </LinearGradient>
      )}

      {isActive ? (
        <View style={[styles.activeOverlay, { borderRadius }]}>
          {isPlaying ? (
            <PlayingEqualizer />
          ) : (
            <Ionicons name="pause" size={Math.max(16, size * 0.34)} color={Palette.text} />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    backgroundColor: Palette.card,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.09)',
  },
  gradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  innerRing: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.28)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  activeOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(7,7,9,0.56)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  eqOverlay: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 3,
    height: 16,
  },
  eqBar: {
    width: 3,
    height: 14,
    borderRadius: 2,
    backgroundColor: Palette.primary,
  },
});
