import React, { useMemo } from 'react';
import { StyleSheet, type TextStyle, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { useHighlightTransition } from '@/components/Motion';
import { Palette } from '@/constants/theme';
import type { Track } from '@/types/music';

export function usePlayingIndex(tracks: Track[], currentTrack: Track | null) {
  const id = currentTrack?.id;
  return useMemo(() => (id ? tracks.findIndex((track) => track.id === id) : -1), [id, tracks]);
}

export function PlaybackHighlight({ offset }: { offset: number }) {
  const transition = useHighlightTransition();

  // Clip each half of the slide to its own row. Skipped songs stay transparent.
  return (
    <View pointerEvents="none" style={styles.clip}>
      <Animated.View
        style={[
          styles.highlight,
          transition,
          {
            opacity: offset === 0 ? 1 : 0,
            transform: [{ translateY: `${Math.sign(offset) * 100}%` }],
            transitionProperty: ['opacity', 'transform'],
          },
        ]}
      />
    </View>
  );
}

interface PlaybackTitleProps {
  active: boolean;
  style: TextStyle;
  children: string;
}

export function PlaybackTitle({ active, style, children }: PlaybackTitleProps) {
  const transition = useHighlightTransition();
  return (
    <Animated.Text
      numberOfLines={1}
      style={[
        style,
        transition,
        { color: active ? Palette.primary : Palette.text, transitionProperty: 'color' },
      ]}
    >
      {children}
    </Animated.Text>
  );
}

const styles = StyleSheet.create({
  clip: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  highlight: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(249, 78, 38, 0.09)',
  },
});
