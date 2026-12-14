import { isRunningInExpoGo } from 'expo';
import {
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistLoopMode,
  type AudioSource,
  createAudioPlaylist,
  preload,
  setAudioModeAsync,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { shuffledTracks, uniqueTracks } from '@/services/shuffle';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { RepeatMode, Track } from '@/types/music';

type EventSub = { remove: () => void };

const globalAudioHost = globalThis as unknown as {
  __mireluneActivePlaylist?: AudioPlaylist | null;
};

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

class MireluneAudioEngine {
  private playlist: AudioPlaylist | null = null;
  private subs: EventSub[] = [];
  private initPromise: Promise<void> | null = null;
  private playSeq = 0;
  private playedIds = new Set<string>();
  private activeTrackId: string | null = null;
  private pendingInitialIndex: number | null = null;
  private pendingInitialUntil = 0;
  private lockScreenReadyAt = 0;
  private metadataSyncTimer: ReturnType<typeof setTimeout> | null = null;

  private canUseLockScreen(): boolean {
    if (Platform.OS === 'web') return false;
    // Expo Go's Android APK does not declare AudioControlsService in AndroidManifest.
    if (Platform.OS === 'android' && isRunningInExpoGo()) return false;
    return true;
  }

  async init(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.performInit();
    }
    return this.initPromise;
  }

  private async performInit(): Promise<void> {
    // setupNotificationSystem owns Android's shared POST_NOTIFICATIONS prompt.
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
  }

  private triggerHaptic(kind: 'light' | 'medium' = 'light'): void {
    if (Platform.OS === 'web') return;
    if (!useSettingsStore.getState().hapticsEnabled) return;
    void Haptics.impactAsync(
      kind === 'medium' ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light,
    ).catch(() => {});
  }

  private clearMetadataTimer(): void {
    if (this.metadataSyncTimer) {
      clearTimeout(this.metadataSyncTimer);
      this.metadataSyncTimer = null;
    }
  }

  private scheduleLockScreenMetadata(playlist: AudioPlaylist, track: Track): void {
    if (!this.canUseLockScreen() || this.playlist !== playlist) return;
    this.clearMetadataTimer();

    const applyUpdate = () => {
      if (this.playlist !== playlist) return;
      try {
        playlist.updateLockScreenMetadata(toLockScreenMetadata(track));
      } catch {
        // Ignore if playlist was torn down before metadata applied
      }
    };

    const delayMs = this.lockScreenReadyAt - Date.now();
    if (delayMs <= 0) {
      applyUpdate();
    } else {
      this.metadataSyncTimer = setTimeout(() => {
        this.metadataSyncTimer = null;
        applyUpdate();
      }, delayMs);
    }
  }

  private stopPlaylistInstance(target: AudioPlaylist | null | undefined): void {
    if (!target) return;
    // Silence and pause ExoPlayer/AVQueuePlayer synchronously before destroy/release
    // because expo-audio's destroy() alone waits for JS GC before stopping playback.
    try {
      target.muted = true;
    } catch {
      // Ignore
    }
    try {
      target.pause();
    } catch {
      // Ignore
    }
    try {
      target.clear();
    } catch {
      // Ignore
    }
    if (this.canUseLockScreen()) {
      try {
        target.clearLockScreenControls();
      } catch {
        // Ignore
      }
    }
    try {
      target.destroy();
    } catch {
      // Ignore
    }
    try {
      target.release();
    } catch {
      // Ignore
    }
  }

  private teardownPlaylist(): void {
    this.clearMetadataTimer();
    this.subs.forEach((sub) => {
      try {
        sub.remove();
      } catch {
        // Ignore cleanup errors
      }
    });
    this.subs = [];

    const current = this.playlist;
    const globalPrev = globalAudioHost.__mireluneActivePlaylist;
    this.playlist = null;
    globalAudioHost.__mireluneActivePlaylist = null;
    this.activeTrackId = null;
    this.pendingInitialIndex = null;
    this.pendingInitialUntil = 0;
    this.lockScreenReadyAt = 0;

    this.stopPlaylistInstance(current);
    if (globalPrev && globalPrev !== current) {
      this.stopPlaylistInstance(globalPrev);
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
      if (this.playlist !== playlist) return;
      const store = usePlayerStore.getState();
      // Native add/remove operations emit intermediate snapshots during queue edits.
      if (status.trackCount !== store.queue.length) return;

      if (this.pendingInitialIndex !== null) {
        if (status.currentIndex === this.pendingInitialIndex) {
          this.pendingInitialIndex = null;
        } else if (Date.now() < this.pendingInitialUntil) {
          const anchored = store.queue[this.pendingInitialIndex] ?? store.currentTrack;
          store.setPlaybackStatus({
            currentIndex: this.pendingInitialIndex,
            isPlaying: status.playing,
            isBuffering: status.isBuffering,
            isLoaded: status.isLoaded,
            positionSeconds: 0,
            durationSeconds: anchored?.durationSeconds ?? 0,
          });
          return;
        } else {
          this.pendingInitialIndex = null;
        }
      }

      const clampedIndex =
        store.queue.length > 0
          ? Math.max(0, Math.min(status.currentIndex, store.queue.length - 1))
          : 0;

      const activeTrack = store.queue[clampedIndex] ?? store.currentTrack;
      const trackChanged = Boolean(activeTrack && activeTrack.id !== this.activeTrackId);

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

      if (trackChanged && activeTrack) {
        this.activeTrackId = activeTrack.id;
        this.playedIds.add(activeTrack.id);
        useLibraryStore.getState().recordPlay(activeTrack.id);
        this.preloadUpcomingTrack(store.queue, clampedIndex);
        this.scheduleLockScreenMetadata(playlist, activeTrack);
      }
    });

    const trackSub = playlist.addListener('trackChanged', ({ previousIndex, currentIndex }) => {
      if (this.playlist !== playlist) return;
      if (
        this.pendingInitialIndex !== null &&
        currentIndex !== this.pendingInitialIndex &&
        Date.now() < this.pendingInitialUntil
      ) {
        return;
      }
      if (currentIndex === this.pendingInitialIndex) {
        this.pendingInitialIndex = null;
      }

      const store = usePlayerStore.getState();
      const clampedIndex =
        store.queue.length > 0 ? Math.max(0, Math.min(currentIndex, store.queue.length - 1)) : 0;
      const nextTrack = store.queue[clampedIndex];
      if (!nextTrack) return;

      store.setPlaybackStatus({
        currentIndex: clampedIndex,
        positionSeconds: 0,
        durationSeconds: nextTrack.durationSeconds ?? 0,
        error: null,
      });

      // Let native playback wrap gaplessly, then randomize the rest of the new pass.
      if (
        store.repeatMode === 'all' &&
        currentIndex === 0 &&
        previousIndex > 0 &&
        previousIndex === store.queue.length - 1
      ) {
        this.playedIds.clear();
        if (store.shuffle) {
          this.replaceUpcoming(shuffledTracks(store.queue, nextTrack).slice(1));
        }
      }
      this.playedIds.add(nextTrack.id);
      if (nextTrack.id !== this.activeTrackId) {
        this.activeTrackId = nextTrack.id;
        useLibraryStore.getState().recordPlay(nextTrack.id);
        this.preloadUpcomingTrack(usePlayerStore.getState().queue, clampedIndex);
        this.scheduleLockScreenMetadata(playlist, nextTrack);
      }
    });

    this.subs = [statusSub, trackSub];
  }

  playInOrder(tracks: Track[]): Promise<void> {
    return this.playQueue(tracks, 0, 'ordered');
  }

  playShuffled(tracks: Track[]): Promise<void> {
    return this.playQueue(tracks, 0, 'shuffle');
  }

  async playQueue(
    tracks: Track[],
    startIndex = 0,
    mode: 'ordered' | 'shuffle' | 'auto' = 'auto',
  ): Promise<void> {
    const validTracks = tracks.filter((track) => track.uri);
    if (!validTracks.length) return;

    const seq = ++this.playSeq;
    this.triggerHaptic('medium');
    this.teardownPlaylist();
    await this.init();
    if (seq !== this.playSeq) return;

    const store = usePlayerStore.getState();
    const shuffle = mode === 'auto' ? store.shuffle : mode === 'shuffle';
    if (shuffle !== store.shuffle) store.setShuffle(shuffle);
    if (shuffle && store.repeatMode === 'one') store.setRepeatMode('none');

    const selected = tracks[startIndex];
    const safeStart = selected?.uri ? validTracks.indexOf(selected) : 0;
    const original = shuffle ? uniqueTracks(validTracks) : validTracks;
    const queue = shuffle
      ? shuffledTracks(original, mode === 'shuffle' ? undefined : validTracks[safeStart])
      : original;
    const index = shuffle ? 0 : safeStart;
    this.playedIds.clear();
    this.playedIds.add(queue[index].id);
    useLibraryStore.getState().recordPlay(queue[index].id);
    this.startPlaylist(queue, original, index);
  }

  private startPlaylist(
    activeQueue: Track[],
    originalQueue: Track[],
    targetIndex: number,
    positionSeconds = 0,
    playing = true,
  ): void {
    const playerStore = usePlayerStore.getState();
    const { repeatMode, playbackRate } = playerStore;
    const lowPowerMode = useSystemStore.getState().lowPowerMode;
    const startTrack = activeQueue[targetIndex];

    this.teardownPlaylist();
    playerStore.setQueueState({ queue: activeQueue, originalQueue, currentIndex: targetIndex });
    playerStore.setPlaybackStatus({
      currentIndex: targetIndex,
      isPlaying: playing,
      isBuffering: playing,
      isLoaded: false,
      positionSeconds,
      durationSeconds: startTrack.durationSeconds ?? 0,
      error: null,
    });

    const playlist = createAudioPlaylist({
      sources: activeQueue.map(toAudioSource),
      updateInterval: lowPowerMode ? 500 : 250,
      loop: toLoopMode(repeatMode),
    });

    this.playlist = playlist;
    globalAudioHost.__mireluneActivePlaylist = playlist;
    this.activeTrackId = startTrack.id;
    this.pendingInitialIndex = targetIndex > 0 ? targetIndex : null;
    this.pendingInitialUntil = targetIndex > 0 ? Date.now() + 1200 : 0;

    if (targetIndex > 0) {
      playlist.skipTo(targetIndex);
    }
    if (playbackRate !== 1) {
      playlist.playbackRate = playbackRate;
    }

    this.attachListeners(playlist);

    if (this.canUseLockScreen()) {
      try {
        playlist.setActiveForLockScreen(true, toLockScreenMetadata(startTrack), {
          showNextTrack: true,
          showPreviousTrack: true,
          showSeekForward: false,
          showSeekBackward: false,
        });
        this.lockScreenReadyAt = Date.now() + 800;
      } catch {
        // Safe fallback on unsupported platforms
      }
    }

    if (positionSeconds > 0) void playlist.seekTo(positionSeconds).catch(() => {});
    if (playing) playlist.play();
    this.preloadUpcomingTrack(activeQueue, targetIndex);
  }

  async playTrack(track: Track, contextTracks?: Track[]): Promise<void> {
    const list = contextTracks && contextTracks.length > 0 ? contextTracks : [track];
    const idx = list.findIndex((item) => item.id === track.id);
    if (idx < 0) return this.playQueue([track]);
    const store = usePlayerStore.getState();
    if (
      store.shuffle &&
      this.playlist &&
      list.length === store.queue.length &&
      (list === store.queue || list.every((item, i) => item.id === store.originalQueue[i]?.id))
    ) {
      const queued = store.queue.findIndex((item) => item.id === track.id);
      if (queued >= 0) return this.skipTo(queued);
    }
    await this.playQueue(list, idx);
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
      if (this.canUseLockScreen() && store.currentTrack) {
        try {
          this.playlist.setActiveForLockScreen(true, toLockScreenMetadata(store.currentTrack), {
            showNextTrack: true,
            showPreviousTrack: true,
            showSeekForward: false,
            showSeekBackward: false,
          });
          this.lockScreenReadyAt = Date.now() + 800;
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
    this.pendingInitialIndex = null;
    this.playlist.next();
  }

  previous(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || store.queue.length === 0) return;
    this.triggerHaptic('light');
    if (store.positionSeconds > 4 || (store.shuffle && store.currentIndex === 0)) {
      void this.seekTo(0);
      return;
    }
    this.pendingInitialIndex = null;
    this.playlist.previous();
  }

  skipTo(index: number): void {
    const store = usePlayerStore.getState();
    if (!this.playlist || index < 0 || index >= store.queue.length) return;
    this.triggerHaptic('light');
    this.pendingInitialIndex = null;
    if (store.shuffle && index < store.currentIndex) {
      // An explicit replay shouldn't put the rest of the played history back in Up Next.
      const reordered = [...store.queue];
      const [replay] = reordered.splice(index, 1);
      reordered.splice(store.currentIndex, 0, replay);
      useLibraryStore.getState().recordPlay(replay.id);
      this.startPlaylist(reordered, store.originalQueue, store.currentIndex);
      return;
    }
    if (store.shuffle && index > store.currentIndex + 1) {
      // Promote the chosen song so jumping ahead doesn't discard unplayed songs.
      this.moveQueueItem(index, store.currentIndex + 1);
      index = store.currentIndex + 1;
    }
    this.playlist.skipTo(index);
    const target = usePlayerStore.getState().queue[index];
    if (target) {
      this.activeTrackId = target.id;
      this.playedIds.add(target.id);
      store.setPlaybackStatus({
        currentIndex: index,
        positionSeconds: 0,
        durationSeconds: target.durationSeconds ?? 0,
      });
      useLibraryStore.getState().recordPlay(target.id);
      this.scheduleLockScreenMetadata(this.playlist, target);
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
    if (store.shuffle) {
      const existing = store.queue.findIndex((item) => item.id === track.id);
      if (existing >= insertIdx) this.moveQueueItem(existing, insertIdx);
      if (existing >= 0 || this.playedIds.has(track.id)) return;
    }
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
    if (
      store.shuffle &&
      (this.playedIds.has(track.id) || store.queue.some((item) => item.id === track.id))
    )
      return;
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
      this.activeTrackId = nextTrack.id;
      this.playedIds.add(nextTrack.id);
      this.scheduleLockScreenMetadata(this.playlist, nextTrack);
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

  private replaceUpcoming(
    tail: Track[],
    originalQueue = usePlayerStore.getState().originalQueue,
  ): void {
    if (!this.playlist) return;
    const { queue, currentIndex, setQueueState } = usePlayerStore.getState();
    for (let i = queue.length - 1; i > currentIndex; i -= 1) {
      this.playlist.remove(i);
    }
    for (const track of tail) this.playlist.add(toAudioSource(track));
    setQueueState({
      queue: [...queue.slice(0, currentIndex + 1), ...tail],
      originalQueue,
      currentIndex,
    });
  }

  toggleShuffle(): void {
    const store = usePlayerStore.getState();
    const shuffle = !store.shuffle;
    store.setShuffle(shuffle);
    if (shuffle && store.repeatMode === 'one') {
      store.setRepeatMode('none');
      if (this.playlist) this.playlist.loop = 'none';
    }
    this.triggerHaptic('light');

    const { currentTrack, queue, currentIndex } = store;
    if (!this.playlist || !currentTrack || queue.length <= 1) return;

    const original = uniqueTracks(store.originalQueue);
    const heard = uniqueTracks(queue).filter(
      (track) => track.id !== currentTrack.id && this.playedIds.has(track.id),
    );
    const upcoming = original.filter((track) => !this.playedIds.has(track.id));
    const tail = shuffle ? shuffledTracks(upcoming) : upcoming;
    if (heard.length === currentIndex && heard.every((t, i) => t.id === queue[i].id)) {
      this.replaceUpcoming(tail, original);
    } else {
      // Starting midway through an album leaves unheard songs before the current one.
      // Only rebuild the native player when those songs need to move into Up Next.
      this.startPlaylist(
        [...heard, currentTrack, ...tail],
        original,
        heard.length,
        store.positionSeconds,
        store.isPlaying,
      );
    }
  }

  cycleRepeatMode(): void {
    const store = usePlayerStore.getState();
    const order: RepeatMode[] = ['none', 'all', 'one'];
    const nextMode = order[(order.indexOf(store.repeatMode) + 1) % order.length] ?? 'none';
    if (nextMode === 'one' && store.shuffle) this.toggleShuffle();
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
    this.playSeq += 1;
    this.playedIds.clear();
    this.teardownPlaylist();
    usePlayerStore.getState().clearQueueState();
  }
}

export const audioEngine = new MireluneAudioEngine();
