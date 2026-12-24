import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import { presets, type SoundMode } from '@/services/sound-modes';
import { changedStorage } from '@/store/changed-storage';
import type { RepeatMode, Track } from '@/types/music';

export interface PlayerState {
  queue: Track[];
  originalQueue: Track[];
  currentIndex: number;
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  isLoaded: boolean;
  positionSeconds: number;
  durationSeconds: number;
  shuffle: boolean;
  repeatMode: RepeatMode;
  playbackRate: number;
  sleepUntil: number | null;
  soundMode: SoundMode;
  customBands: number[];
  soundError: boolean;
  error: string | null;

  setQueueState: (payload: {
    queue: Track[];
    originalQueue: Track[];
    currentIndex: number;
    start?: { playing: boolean; positionSeconds: number };
  }) => void;
  setPlaybackStatus: (payload: {
    currentIndex?: number;
    isPlaying?: boolean;
    isBuffering?: boolean;
    isLoaded?: boolean;
    positionSeconds?: number;
    durationSeconds?: number;
    error?: string | null;
  }) => void;
  setShuffle: (shuffle: boolean) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setPlaybackRate: (rate: number) => void;
  clearQueueState: () => void;
}

export const usePlayerStore = create<PlayerState>()(
  persist(
    (set) => ({
      queue: [],
      originalQueue: [],
      currentIndex: 0,
      currentTrack: null,
      isPlaying: false,
      isBuffering: false,
      isLoaded: false,
      positionSeconds: 0,
      durationSeconds: 0,
      shuffle: false,
      repeatMode: 'none',
      playbackRate: 1,
      sleepUntil: null,
      soundMode: 'Balanced',
      customBands: presets.Balanced,
      soundError: false,
      error: null,

      setQueueState: ({ queue, originalQueue, currentIndex, start }) => {
        const clampedIndex = Math.max(0, Math.min(currentIndex, Math.max(0, queue.length - 1)));
        const currentTrack = queue[clampedIndex] ?? null;
        set({
          queue,
          originalQueue,
          currentIndex: clampedIndex,
          currentTrack,
          // Publish the new track and its loading state together, including when
          // the new song has no known duration or occupies the same queue index.
          ...(start && {
            isPlaying: start.playing,
            isBuffering: start.playing,
            isLoaded: false,
            positionSeconds: start.positionSeconds,
            durationSeconds: currentTrack?.durationSeconds ?? 0,
            error: null,
          }),
        });
      },

      setPlaybackStatus: (payload) =>
        set((state) => {
          const nextIndex =
            payload.currentIndex !== undefined ? payload.currentIndex : state.currentIndex;
          const nextTrack = state.queue[nextIndex] ?? state.currentTrack;
          const fallbackDuration = nextTrack?.durationSeconds ?? 0;
          const nextDuration =
            payload.durationSeconds !== undefined && payload.durationSeconds > 0
              ? payload.durationSeconds
              : state.durationSeconds > 0 && nextIndex === state.currentIndex
                ? state.durationSeconds
                : fallbackDuration;

          return {
            currentIndex: nextIndex,
            currentTrack: nextTrack,
            isPlaying: payload.isPlaying ?? state.isPlaying,
            isBuffering: payload.isBuffering ?? state.isBuffering,
            isLoaded: payload.isLoaded ?? state.isLoaded,
            positionSeconds:
              payload.positionSeconds !== undefined
                ? payload.positionSeconds
                : state.positionSeconds,
            durationSeconds: nextDuration,
            error: payload.error !== undefined ? payload.error : state.error,
          };
        }),

      setShuffle: (shuffle) => set({ shuffle }),
      setRepeatMode: (repeatMode) => set({ repeatMode }),
      setPlaybackRate: (playbackRate) => set({ playbackRate }),

      clearQueueState: () =>
        set({
          queue: [],
          originalQueue: [],
          currentIndex: 0,
          currentTrack: null,
          isPlaying: false,
          isBuffering: false,
          isLoaded: false,
          positionSeconds: 0,
          durationSeconds: 0,
          error: null,
        }),
    }),
    {
      name: 'mirelune-player-prefs-v1',
      storage: changedStorage<
        Pick<PlayerState, 'shuffle' | 'repeatMode' | 'playbackRate' | 'soundMode' | 'customBands'>
      >(),
      partialize: (state) => ({
        shuffle: state.shuffle,
        repeatMode: state.repeatMode,
        playbackRate: state.playbackRate,
        soundMode: state.soundMode,
        customBands: state.customBands,
      }),
    },
  ),
);
