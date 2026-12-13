import {
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistLoopMode,
  type AudioSource,
  createAudioPlaylist,
  preload,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { RepeatMode, Track } from '@/types/music';

type EventSub = { remove: () => void };

function toLoopMode(repeat: RepeatMode): AudioPlaylistLoopMode {
  if (repeat === 'one') return 'single';
  if (repeat === 'all') return 'all';
  return 'none';
}

function toAudioSource(track: Track): AudioSource {
  return {
    uri: track.uri,
    name: `${track.title} — ${track.artist}`,
  };
}

function toLockScreenMetadata(track: Track): AudioMetadata {
  const metadata: AudioMetadata = {
    title: track.title,
    artist: track.artist,
    albumTitle: track.album || (track.source === 'device' ? 'On Device' : 'Mirelune'),
  };
  if (
    track.artworkUrl &&
    (track.artworkUrl.startsWith('http://') ||
      track.artworkUrl.startsWith('https://') ||
      track.artworkUrl.startsWith('file://'))
  ) {
    metadata.artworkUrl = track.artworkUrl;
  }
  return metadata;
}

function shuffleWithAnchor(tracks: Track[], anchorIndex: number): Track[] {
  const anchor = tracks[anchorIndex];
  if (!anchor) return [...tracks];
  const rest = tracks.filter((_, idx) => idx !== anchorIndex);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [anchor, ...rest];
}

class MireluneAudioEngine {
  private playlist: AudioPlaylist | null = null;
  private subs: EventSub[] = [];
  private audioInitialized = false;

  async init(): Promise<void> {
    if (this.audioInitialized) return;
    this.audioInitialized = true;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
        shouldRouteThroughEarpiece: false,
      });
    } catch {
      // Web or unsupported platform fallback
    }

    if (Platform.OS === 'android') {
      try {
        const res = await requestNotificationPermissionsAsync();
        if (res.granted) {
          useSystemStore.getState().setNotificationPermissionGranted(true);
        }
      } catch {
        // Handled cleanly via Settings/Notifications
      }
    }
  }

  private triggerHaptic(kind: 'light' | 'medium' = 'light'): void {
    if (Platform.OS === 'web') return;
    if (!useSettingsStore.getState().hapticsEnabled) return;
    void Haptics.impactAsync(
      kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
    ).catch(() => {});
  }

  private teardownPlaylist(): void {
    this.subs.forEach((sub) => {
      try {
        sub.remove();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.subs = [];

    if (this.playlist) {
      try {
        this.playlist.clearLockScreenControls();
      } catch {
        // Ignore
      }
      try {
        this.playlist.destroy();
      } catch {
        // Ignore
      }
      this.playlist = null;
    }
  }

  private preloadUpcomingTrack(queue: Track[], activeIndex: number): void {
    if (Platform.OS === 'web') return;
    if (useSystemStore.getState().lowPowerMode) return;
    const nextTrack = queue[activeIndex + 1];
    if (!nextTrack || nextTrack.source !== 'server') return;
    const forwardBuffer = useSettingsStore.getState().forwardBufferSeconds;
    void preload(toAudioSource(nextTrack), {
      preferredForwardBufferDuration: Math.max(5, forwardBuffer),
    }).catch(() => {});
  }

  private attachListeners(playlist: AudioPlaylist): void {
    const statusSub = playlist.addListener('playlistStatusUpdate', (status) => {
      const store = usePlayerStore.getState();
      const clampedIndex =
        store.queue.length > 0
          ? Math.max(0, Math.min(status.currentIndex, store.queue.length - 1))
          : 0;

      const trackChangedByStatus = clampedIndex !== store.currentIndex;
      const activeTrack = store.queue[clampedIndex] ?? store.currentTrack;

      store.setPlaybackStatus({
        currentIndex: clampedIndex,
        isPlaying: status.playing,
        isBuffering: status.isBuffering,
        isLoaded: status.isLoaded,
        positionSeconds: Number.isFinite(status.currentTime) ? status.currentTime : 0,
        durationSeconds:
          Number.isFinite(status.duration) && status.duration > 0
            ? status.duration
            : (activeTrack?.durationSeconds ?? 0),
      });

      if (trackChangedByStatus && activeTrack) {
        useLibraryStore.getState().recordPlay(activeTrack.id);
        this.preloadUpcomingTrack(store.queue, clampedIndex);
        try {
          playlist.updateLockScreenMetadata(toLockScreenMetadata(activeTrack));
        } catch {
          // Ignore if lock screen not yet bound
        }
      }
    });

    const trackSub = playlist.addListener('trackChanged', ({ currentIndex }) => {
      const store = usePlayerStore.getState();
      const clampedIndex =
        store.queue.length > 0
          ? Math.max(0, Math.min(currentIndex, store.queue.length - 1))
          : 0;
      const nextTrack = store.queue[clampedIndex];
      if (!nextTrack) return;

      store.setPlaybackStatus({
        currentIndex: clampedIndex,
        positionSeconds: 0,
        durationSeconds: nextTrack.durationSeconds ?? 0,
        error: null,
      });
      useLibraryStore.getState().recordPlay(nextTrack.id);
      this.preloadUpcomingTrack(store.queue, clampedIndex);
      try {
        playlist.updateLockScreenMetadata(toLockScreenMetadata(nextTrack));
      } catch {
        // Ignore
      }
    });

    this.subs = [statusSub, trackSub];
  }

  async playQueue(tracks: Track[], startIndex = 0): Promise<void> {
    await this.init();

    const validTracks = tracks.filter((t) => Boolean(t.uri));
    if (validTracks.length === 0) return;

    const safeStart = Math.max(0, Math.min(startIndex, validTracks.length - 1));
    const playerStore = usePlayerStore.getState();
    const { shuffle, repeatMode, playbackRate } = playerStore;
    const lowPowerMode = useSystemStore.getState().lowPowerMode;

    const activeQueue = shuffle ? shuffleWithAnchor(validTracks, safeStart) : [...validTracks];
    const targetIndex = shuffle ? 0 : safeStart;
    const startTrack = activeQueue[targetIndex];
    if (!startTrack) return;

    this.triggerHaptic('medium');
    this.teardownPlaylist();

    playerStore.setQueueState({
      queue: activeQueue,
      originalQueue: [...validTracks],
      currentIndex: targetIndex,
    });
    playerStore.setPlaybackStatus({
      currentIndex: targetIndex,
      isPlaying: true,
      isBuffering: true,
      isLoaded: false,
      positionSeconds: 0,
      durationSeconds: startTrack.durationSeconds ?? 0,
      error: null,
    });
    useLibraryStore.getState().recordPlay(startTrack.id);

    const playlist = createAudioPlaylist({
      sources: activeQueue.map(toAudioSource),
      updateInterval: lowPowerMode ? 500 : 250,
      loop: toLoopMode(repeatMode),
    });

    this.playlist = playlist;
    this.attachListeners(playlist);

    if (targetIndex > 0) {
      playlist.skipTo(targetIndex);
    }
    if (playbackRate !== 1) {
      playlist.playbackRate = playbackRate;
    }

    try {
      playlist.setActiveForLockScreen(true, toLockScreenMetadata(startTrack), {
        showNextTrack: true,
        showPreviousTrack: true,
        showSeekForward: false,
        showSeekBackward: false,
      });
    } catch {
      // Safe fallback on unsupported platforms
    }

    playlist.play();
    this.preloadUpcomingTrack(activeQueue, targetIndex);
  }

  async playTrack(track: Track, contextTracks?: Track[]): Promise<void> {
    const list = contextTracks && contextTracks.length > 0 ? contextTracks : [track];
    const idx = list.findIndex((item) => item.id === track.id);
    await this.playQueue(list, idx >= 0 ? idx : 0);
  }

  togglePlayPause(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist) {
      if (store.queue.length > 0) {
        void this.playQueue(store.queue, store.currentIndex);
      }
      return;
    }

    this.triggerHaptic('light');
    if (this.playlist.playing || store.isPlaying) {
      this.playlist.pause();
      store.setPlaybackStatus({ isPlaying: false });
    } else {
      if (store.currentTrack) {
        try {
          this.playlist.setActiveForLockScreen(true, toLockScreenMetadata(store.currentTrack), {
            showNextTrack: true,
            showPreviousTrack: true,
            showSeekForward: false,
            showSeekBackward: false,
          });
        } catch {
          // Ignore
        }
      }
      this.playlist.play();
      store.setPlaybackStatus({ isPlaying: true });
    }
  }

  next(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || store.queue.length === 0) return;
    this.triggerHaptic('light');
    this.playlist.next();
  }

  previous(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || store.queue.length === 0) return;
    this.triggerHaptic('light');
    if (store.positionSeconds > 4) {
      void this.seekTo(0);
      return;
    }
    this.playlist.previous();
  }

  skipTo(index: number): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || index < 0 || index >= store.queue.length) return;
    this.triggerHaptic('light');
    this.playlist.skipTo(index);
    const target = store.queue[index];
    if (target) {
      store.setPlaybackStatus({
        currentIndex: index,
        positionSeconds: 0,
        durationSeconds: target.durationSeconds ?? 0,
      });
      useLibraryStore.getState().recordPlay(target.id);
      try {
        this.playlist.updateLockScreenMetadata(toLockScreenMetadata(target));
      } catch {
        // Ignore
      }
    }
    if (!this.playlist.playing) {
      this.playlist.play();
    }
  }

  async seekTo(seconds: number): Promise<void> {
    if (!this.playlist) return;
    const clamped = Math.max(0, seconds);
    usePlayerStore.getState().setPlaybackStatus({ positionSeconds: clamped });
    await this.playlist.seekTo(clamped);
  }

  addNext(track: Track): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || store.queue.length === 0) {
      void this.playQueue([track], 0);
      return;
    }
    const insertIdx = Math.min(store.currentIndex + 1, store.queue.length);
    const nextQueue = [...store.queue];
    nextQueue.splice(insertIdx, 0, track);
    const nextOriginal = [...store.originalQueue, track];

    this.playlist.insert(toAudioSource(track), insertIdx);
    store.setQueueState({
      queue: nextQueue,
      originalQueue: nextOriginal,
      currentIndex: store.currentIndex,
    });
    this.triggerHaptic('light');
  }

  appendToQueue(track: Track): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || store.queue.length === 0) {
      void this.playQueue([track], 0);
      return;
    }
    this.playlist.add(toAudioSource(track));
    store.setQueueState({
      queue: [...store.queue, track],
      originalQueue: [...store.originalQueue, track],
      currentIndex: store.currentIndex,
    });
    this.triggerHaptic('light');
  }

  removeFromQueue(index: number): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || index < 0 || index >= store.queue.length) return;
    if (store.queue.length === 1) {
      this.clearQueue();
      return;
    }
    const removed = store.queue[index];
    const nextQueue = store.queue.filter((_, idx) => idx !== index);
    const nextOriginal = removed
      ? store.originalQueue.filter((item) => item.id !== removed.id)
      : store.originalQueue;

    let nextIndex = store.currentIndex;
    if (index < store.currentIndex) {
      nextIndex = Math.max(0, store.currentIndex - 1);
    } else if (index === store.currentIndex) {
      nextIndex = Math.min(store.currentIndex, nextQueue.length - 1);
    }

    this.playlist.remove(index);
    store.setQueueState({
      queue: nextQueue,
      originalQueue: nextOriginal,
      currentIndex: nextIndex,
    });
    const nextTrack = nextQueue[nextIndex];
    if (index === store.currentIndex && nextTrack) {
      try {
        this.playlist.updateLockScreenMetadata(toLockScreenMetadata(nextTrack));
      } catch {
        // Ignore
      }
    }
  }

  moveQueueItem(fromIndex: number, toIndex: number): void {
    const store = usePlayerStore.getState();
    if (
      !this.playlist ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= store.queue.length ||
      toIndex >= store.queue.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    // Keep currently playing index fixed while reordering upcoming items cleanly
    if (fromIndex === store.currentIndex || toIndex === store.currentIndex) {
      return;
    }

    const moving = store.queue[fromIndex];
    if (!moving) return;

    const nextQueue = [...store.queue];
    nextQueue.splice(fromIndex, 1);
    nextQueue.splice(toIndex, 0, moving);

    let nextCurrentIndex = store.currentIndex;
    if (fromIndex < store.currentIndex && toIndex >= store.currentIndex) {
      nextCurrentIndex -= 1;
    } else if (fromIndex > store.currentIndex && toIndex <= store.currentIndex) {
      nextCurrentIndex += 1;
    }

    this.playlist.remove(fromIndex);
    this.playlist.insert(toAudioSource(moving), toIndex);
    store.setQueueState({
      queue: nextQueue,
      originalQueue: store.originalQueue,
      currentIndex: nextCurrentIndex,
    });
  }

  toggleShuffle(): void {
    const store = usePlayerStore.getState();
    const nextShuffle = !store.shuffle;
    store.setShuffle(nextShuffle);
    this.triggerHaptic('light');

    if (!this.playlist || store.queue.length <= 1) return;
    const current = store.currentTrack;
    if (!current) return;

    // Shuffle or restore everything after currentIndex seamlessly without interrupting audio
    for (let i = store.queue.length - 1; i > store.currentIndex; i -= 1) {
      this.playlist.remove(i);
    }

    const remainingIds = new Set(store.queue.slice(store.currentIndex + 1).map((t) => t.id));
    let tail: Track[];
    if (nextShuffle) {
      tail = store.queue.slice(store.currentIndex + 1);
      for (let i = tail.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [tail[i], tail[j]] = [tail[j], tail[i]];
      }
    } else {
      tail = store.originalQueue.filter((t) => remainingIds.has(t.id));
    }

    tail.forEach((track) => {
      this.playlist?.add(toAudioSource(track));
    });

    const nextQueue = [...store.queue.slice(0, store.currentIndex + 1), ...tail];
    store.setQueueState({
      queue: nextQueue,
      originalQueue: store.originalQueue,
      currentIndex: store.currentIndex,
    });
  }

  cycleRepeatMode(): void {
    const store = usePlayerStore.getState();
    const order: RepeatMode[] = ['none', 'all', 'one'];
    const nextMode = order[(order.indexOf(store.repeatMode) + 1) % order.length] ?? 'none';
    store.setRepeatMode(nextMode);
    this.triggerHaptic('light');

    if (this.playlist) {
      this.playlist.loop = toLoopMode(nextMode);
    }
  }

  setPlaybackRate(rate: number): void {
    const bounded = Math.max(0.5, Math.min(2.0, rate));
    usePlayerStore.getState().setPlaybackRate(bounded);
    if (this.playlist) {
      this.playlist.playbackRate = bounded;
    }
  }

  clearQueue(): void {
    this.teardownPlaylist();
    usePlayerStore.getState().clearQueueState();
  }
}

export const audioEngine = new MireluneAudioEngine();
