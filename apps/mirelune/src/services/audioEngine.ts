import { isRunningInExpoGo } from 'expo';
import {
  type AudioMetadata,
  type AudioPlaylist,
  type AudioSource,
  createAudioPlaylist,
  setAudioModeAsync,
} from 'expo-audio';
import { Platform } from 'react-native';

import { isTrackVisible, playableTrack, type TrackVisibility } from '@/services/device-library';
import { triggerHaptic } from '@/services/haptics';
import { PlaybackWindow } from '@/services/playback-window';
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
  private window!: PlaybackWindow;
  private editingQueue = false;
  private subs: EventSub[] = [];
  private initPromise: Promise<void> | null = null;
  private playSeq = 0;
  private playedIds = new Set<string>();
  private activeTrackId: string | null = null;
  private pendingInitialIndex: number | null = null;
  private pendingInitialUntil = 0;
  private reconfiguredIndex: number | null = null;
  private awaitingNativeReset = false;
  private reconfigureGuardUntil = 0;
  private expectedSeekSeconds = 0;
  private seekSeq = 0;
  private lockScreenReadyAt = 0;
  private lastMetadataSentAt = 0;
  private appliedPlaybackRate = 1;
  private metadataSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;

  private cancelLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  private watchStream(playlist: AudioPlaylist, track: Track): void {
    if (track.source !== 'server' || this.loadTimer) return;
    const timeout = useSettingsStore.getState().streamTimeoutSeconds;
    this.loadTimer = setTimeout(() => {
      if (this.playlist === playlist && this.activeTrackId === track.id) this.failPlayback();
    }, timeout * 1000);
  }

  private failPlayback(): void {
    // A failed ExoPlayer can stay idle even after skipTo. Keep the logical
    // queue, but require a fresh player on retry, next or another selection.
    this.teardownPlaylist();
    usePlayerStore.getState().setPlaybackStatus({
      isPlaying: false, isBuffering: false, isLoaded: false,
      error: 'Playback failed. Tap play to retry or choose another song.',
    });
  }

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
    triggerHaptic(kind);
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
      this.lastMetadataSentAt = Date.now();
      try {
        playlist.updateLockScreenMetadata(toLockScreenMetadata(track));
      } catch {
        // Ignore if playlist was torn down before metadata applied
      }
    };

    const now = Date.now();
    const readyDelay = this.lockScreenReadyAt - now;
    const throttleDelay = 120 - (now - this.lastMetadataSentAt);
    const delayMs = Math.max(readyDelay, throttleDelay);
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
    // Silence and clear lock-screen controls before pausing/clearing ExoPlayer
    // so AudioControlsService drops the media notification without trailing events.
    try {
      target.muted = true;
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
      target.pause();
    } catch {
      // Ignore
    }
    try {
      target.clear();
    } catch {
      // Ignore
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
    this.cancelLoadTimer();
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
    this.reconfiguredIndex = null;
    this.awaitingNativeReset = false;
    this.reconfigureGuardUntil = 0;
    this.expectedSeekSeconds = 0;
    this.seekSeq += 1;
    this.lockScreenReadyAt = 0;
    this.lastMetadataSentAt = 0;
    this.appliedPlaybackRate = 1;

    this.stopPlaylistInstance(current);
    if (globalPrev && globalPrev !== current) {
      this.stopPlaylistInstance(globalPrev);
    }
  }

  // Let the native playlist buffer its own items. SDK 58 preload() keeps
  // whole files in memory on Android and AudioPlaylist never uses that cache.
  private extendWindow(index: number): void {
    const playlist = this.playlist;
    if (!playlist) return;
    const { queue, repeatMode } = usePlayerStore.getState();
    const desired = this.window.desiredCount(queue, index, repeatMode);
    if (desired <= this.window.count) return;
    this.editingQueue = true;
    try {
      while (this.window.count < desired) {
        const next = this.window.queueIndex(this.window.count, queue);
        playlist.add(toAudioSource(queue[next]));
        this.window.count++;
      }
      if (this.window.count === queue.length && repeatMode === 'all') playlist.loop = 'all';
    } catch {
      if (this.playlist === playlist) this.failPlayback();
    } finally {
      this.editingQueue = false;
    }
  }

  private attachListeners(playlist: AudioPlaylist): void {
    const statusSub = playlist.addListener('playlistStatusUpdate', (status) => {
      if (this.playlist !== playlist) return;
      if (status.trackCount === 0) {
        this.awaitingNativeReset = false;
      }
      // SDK 58 Android sends an error object here even though the playlist
      // status type only describes regular progress events.
      if ('error' in status && status.error) {
        this.failPlayback();
        return;
      }
      const store = usePlayerStore.getState();
      // Native add/remove operations emit intermediate snapshots during queue edits.
      if (this.editingQueue || status.trackCount !== this.window.count) return;
      if (status.currentIndex < 0 || status.currentIndex >= this.window.count) return;
      const index = this.window.queueIndex(status.currentIndex, store.queue);
      // A snapshot queued before a skip can arrive after the new selection.
      // Only consult the native player when the snapshot would switch tracks.
      if (index !== store.currentIndex && status.currentIndex !== playlist.currentIndex) return;

      const candidateTrack = store.queue[index] ?? store.currentTrack;
      if (this.awaitingNativeReset) {
        if (
          Date.now() < this.reconfigureGuardUntil &&
          this.expectedSeekSeconds === 0 &&
          (status.currentTime > 1.5 ||
            (candidateTrack?.source === 'server' && status.isLoaded && !status.isBuffering))
        ) {
          return;
        }
        this.awaitingNativeReset = false;
      }

      if (this.pendingInitialIndex !== null) {
        if (index === this.pendingInitialIndex) {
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

      const activeTrack = store.queue[index] ?? store.currentTrack;
      const trackChanged = Boolean(activeTrack && activeTrack.id !== this.activeTrackId);
      if (trackChanged || (status.isLoaded && !status.isBuffering)) this.cancelLoadTimer();
      if (activeTrack && (!status.isLoaded || status.isBuffering) && (status.playing || store.isPlaying)) {
        this.watchStream(playlist, activeTrack);
      }

      store.setPlaybackStatus({
        currentIndex: index,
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
        this.extendWindow(index);
        this.scheduleLockScreenMetadata(playlist, activeTrack);
      }
    });

    const trackSub = playlist.addListener('trackChanged', (event) => {
      if (this.playlist !== playlist || this.editingQueue) return;
      if (event.currentIndex < 0 || event.currentIndex >= this.window.count) return;
      if (event.currentIndex !== playlist.currentIndex) return;
      const store = usePlayerStore.getState();
      const currentIndex = this.window.queueIndex(event.currentIndex, store.queue);
      const previousIndex = this.window.queueIndex(event.previousIndex, store.queue);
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

      const nextTrack = store.queue[currentIndex];
      if (!nextTrack) return;
      if (this.reconfiguredIndex === currentIndex) {
        this.reconfiguredIndex = null;
        return;
      }
      this.reconfiguredIndex = null;
      this.cancelLoadTimer();
      if (store.isPlaying) this.watchStream(playlist, nextTrack);
      // A lock-screen Previous can reach the beginning of the loaded segment.
      // Recenter there so another Previous still has a native item to play.
      if (
        event.currentIndex === 0 &&
        event.previousIndex === 1 &&
        this.window.start > 0 &&
        this.window.count < store.queue.length
      ) {
        this.jumpTo(currentIndex, store.isPlaying);
        return;
      }

      store.setPlaybackStatus({
        currentIndex,
        positionSeconds: 0,
        durationSeconds: nextTrack.durationSeconds ?? 0,
        error: null,
      });

      this.extendWindow(currentIndex);
      if (this.playlist !== playlist) return;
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
    if (!tracks.length) return;
    const seq = ++this.playSeq;
    await this.init();
    if (seq !== this.playSeq) return;

    const visibility = useLibraryStore.getState();
    const validTracks = tracks.filter((track) => track.uri && isTrackVisible(track, visibility));
    if (!validTracks.length) return;
    this.triggerHaptic('medium');

    const store = usePlayerStore.getState();
    const shuffle = mode === 'auto' ? store.shuffle : mode === 'shuffle';
    if (shuffle !== store.shuffle) store.setShuffle(shuffle);
    if (shuffle && store.repeatMode === 'one') store.setRepeatMode('none');

    const selected = tracks[startIndex];
    const safeStart = Math.max(0, validTracks.indexOf(selected));
    const original = shuffle ? uniqueTracks(validTracks) : validTracks;
    const queue = shuffle
      ? shuffledTracks(original, mode === 'shuffle' ? undefined : validTracks[safeStart])
      : original;
    const index = shuffle ? 0 : safeStart;
    this.playedIds.clear();
    this.playedIds.add(queue[index].id);
    this.startPlaylist(queue, original, index);
    useLibraryStore.getState().recordPlay(queue[index].id);
  }

  private startPlaylist(
    activeQueue: Track[],
    originalQueue: Track[],
    targetIndex: number,
    positionSeconds = 0,
    playing = true,
  ): void {
    const existing = this.playlist;
    if (existing) {
      try {
        this.reconfigurePlaylist(
          existing,
          activeQueue,
          originalQueue,
          targetIndex,
          positionSeconds,
          playing,
        );
        return;
      } catch {
        // Fall through to full native replacement only if in-place reuse throws
      }
    }
    try {
      this.createPlaylist(activeQueue, originalQueue, targetIndex, positionSeconds, playing);
    } catch {
      this.failPlayback();
    }
  }

  private preparePlaylistWindow(
    activeQueue: Track[],
    originalQueue: Track[],
    targetIndex: number,
    positionSeconds: number,
    playing: boolean,
  ): {
    startTrack: Track;
    slot: number;
    sources: AudioSource[];
    loop: AudioPlaylist['loop'];
    playbackRate: number;
  } | null {
    const startTrack = activeQueue[targetIndex];
    if (!startTrack) return null;
    const playerStore = usePlayerStore.getState();
    const { repeatMode, playbackRate } = playerStore;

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

    this.window = new PlaybackWindow(activeQueue, targetIndex, repeatMode);
    const slot = this.window.nativeIndex(targetIndex, activeQueue);
    const sources = this.window.initialTracks(activeQueue).map(toAudioSource);
    const loop = this.window.loop(activeQueue, repeatMode);

    this.activeTrackId = startTrack.id;
    this.pendingInitialIndex = slot > 0 ? targetIndex : null;
    this.pendingInitialUntil = slot > 0 ? Date.now() + 1200 : 0;
    this.seekSeq += 1;
    return { startTrack, slot, sources, loop, playbackRate };
  }

  private activatePlayback(
    playlist: AudioPlaylist,
    startTrack: Track,
    positionSeconds: number,
    playing: boolean,
  ): void {
    if (positionSeconds > 0) void playlist.seekTo(positionSeconds).catch(() => {});
    if (playing) {
      this.watchStream(playlist, startTrack);
      playlist.play();
    }
  }

  private reconfigurePlaylist(
    playlist: AudioPlaylist,
    activeQueue: Track[],
    originalQueue: Track[],
    targetIndex: number,
    positionSeconds: number,
    playing: boolean,
  ): void {
    this.cancelLoadTimer();
    this.clearMetadataTimer();
    const prepared = this.preparePlaylistWindow(
      activeQueue,
      originalQueue,
      targetIndex,
      positionSeconds,
      playing,
    );
    if (!prepared) return;

    const { startTrack, slot, sources, loop, playbackRate } = prepared;
    this.reconfiguredIndex = targetIndex;
    this.awaitingNativeReset = true;
    this.reconfigureGuardUntil = Date.now() + 350;
    this.expectedSeekSeconds = positionSeconds;

    this.editingQueue = true;
    try {
      playlist.pause();
      playlist.clear();
      for (const source of sources) playlist.add(source);
      playlist.loop = loop;
      if (slot > 0) playlist.skipTo(slot);
      if (this.appliedPlaybackRate !== playbackRate) {
        playlist.playbackRate = playbackRate;
        this.appliedPlaybackRate = playbackRate;
      }
    } finally {
      this.editingQueue = false;
    }

    this.activatePlayback(playlist, startTrack, positionSeconds, playing);
    this.scheduleLockScreenMetadata(playlist, startTrack);
  }

  private createPlaylist(
    activeQueue: Track[], originalQueue: Track[], targetIndex: number,
    positionSeconds: number, playing: boolean,
  ): void {
    this.teardownPlaylist();
    const prepared = this.preparePlaylistWindow(
      activeQueue,
      originalQueue,
      targetIndex,
      positionSeconds,
      playing,
    );
    if (!prepared) return;

    const lowPowerMode = useSystemStore.getState().lowPowerMode;
    const { startTrack, slot, sources, loop, playbackRate } = prepared;
    const playlist = createAudioPlaylist({
      sources,
      updateInterval: lowPowerMode ? 500 : 250,
      loop,
    });

    this.playlist = playlist;
    globalAudioHost.__mireluneActivePlaylist = playlist;
    this.appliedPlaybackRate = playbackRate;
    if (slot > 0) playlist.skipTo(slot);
    if (playbackRate !== 1) playlist.playbackRate = playbackRate;

    this.attachListeners(playlist);
    this.activatePlayback(playlist, startTrack, positionSeconds, playing);

    if (this.canUseLockScreen()) {
      try {
        playlist.setActiveForLockScreen(true, toLockScreenMetadata(startTrack), {
          showNextTrack: true,
          showPreviousTrack: true,
          showSeekForward: false,
          showSeekBackward: false,
        });
        const now = Date.now();
        this.lockScreenReadyAt = now + 800;
        this.lastMetadataSentAt = now;
      } catch {
        // Safe fallback on unsupported platforms
      }
    }
  }

  private isVisible(track: Track): boolean {
    return isTrackVisible(track, useLibraryStore.getState());
  }

  async playTrack(track: Track, contextTracks?: Track[]): Promise<void> {
    if (!this.isVisible(track)) return;
    const list = contextTracks && contextTracks.length > 0 ? contextTracks : [track];
    const idx = list.findIndex((item) => item.id === track.id);
    if (idx < 0) return this.playQueue([track]);
    const store = usePlayerStore.getState();
    if (
      this.playlist &&
      list.length === store.queue.length &&
      (list === store.queue ||
        list.every(
          (item, i) =>
            item.id === store.originalQueue[i]?.id && item.uri === store.originalQueue[i]?.uri,
        ))
    ) {
      const queued = store.queue.findIndex((item) => item.id === track.id);
      if (queued >= 0) return this.skipTo(queued);
    }
    await this.playQueue(list, idx);
  }

  togglePlayPause(): void {
    try {
      this.togglePlayback();
    } catch {
      this.failPlayback();
    }
  }

  private togglePlayback(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist) {
      if (store.queue.length > 0) {
        this.startPlaylist(store.queue, store.originalQueue, store.currentIndex, store.positionSeconds);
      }
      return;
    }

    this.triggerHaptic('light');
    if (this.playlist.playing || store.isPlaying) {
      this.cancelLoadTimer();
      this.playlist.pause();
      store.setPlaybackStatus({ isPlaying: false, isBuffering: false });
    } else {
      if (this.canUseLockScreen() && store.currentTrack) {
        try {
          this.playlist.setActiveForLockScreen(true, toLockScreenMetadata(store.currentTrack), {
            showNextTrack: true,
            showPreviousTrack: true,
            showSeekForward: false,
            showSeekBackward: false,
          });
          const now = Date.now();
          this.lockScreenReadyAt = now + 800;
          this.lastMetadataSentAt = now;
        } catch {
          // Ignore
        }
      }
      if (store.currentTrack && !store.isLoaded) this.watchStream(this.playlist, store.currentTrack);
      this.playlist.play();
      store.setPlaybackStatus({ isPlaying: true });
    }
  }

  next(): void {
    const store = usePlayerStore.getState();
    if (store.queue.length === 0) return;
    if (!this.playlist || (store.currentTrack?.source === 'server' && (!store.isLoaded || store.isBuffering))) {
      if (store.currentIndex + 1 < store.queue.length || store.repeatMode === 'all') {
        this.skipTo((store.currentIndex + 1) % store.queue.length);
      }
      return;
    }
    this.triggerHaptic('light');
    this.pendingInitialIndex = null;
    this.reconfiguredIndex = null;
    this.seekSeq += 1;
    if (this.window.nativeIndex(store.currentIndex, store.queue) >= 0) {
      this.extendWindow(store.currentIndex);
    }
    try {
      this.playlist.next();
    } catch {
      this.failPlayback();
    }
  }

  previous(): void {
    const store = usePlayerStore.getState();
    if (store.queue.length === 0) return;
    if (!this.playlist || (store.currentTrack?.source === 'server' && (!store.isLoaded || store.isBuffering))) {
      return this.skipTo(Math.max(0, store.currentIndex - 1));
    }
    this.triggerHaptic('light');
    if (store.positionSeconds > 4 || (store.shuffle && store.currentIndex === 0)) {
      void this.seekTo(0);
      return;
    }
    this.pendingInitialIndex = null;
    this.reconfiguredIndex = null;
    this.seekSeq += 1;
    const slot = this.window.nativeIndex(store.currentIndex, store.queue);
    if (slot === 0 && this.window.count < store.queue.length) {
      if (store.currentIndex > 0 || store.repeatMode === 'all') {
        this.jumpTo(
          (store.currentIndex + store.queue.length - 1) % store.queue.length,
          store.isPlaying,
        );
      }
      return;
    }
    try {
      this.playlist.previous();
    } catch {
      this.failPlayback();
    }
  }

  private jumpTo(index: number, playing: boolean): void {
    const { queue, originalQueue } = usePlayerStore.getState();
    this.playedIds.add(queue[index].id);
    this.startPlaylist(queue, originalQueue, index, 0, playing);
    useLibraryStore.getState().recordPlay(queue[index].id);
  }

  skipTo(index: number): void {
    try {
      this.selectIndex(index);
    } catch {
      this.failPlayback();
    }
  }

  private selectIndex(index: number): void {
    const store = usePlayerStore.getState();
    if (index < 0 || index >= store.queue.length) return;
    // A tap in the current list supersedes any other list still awaiting init().
    this.playSeq++;
    this.cancelLoadTimer();
    this.triggerHaptic('light');
    this.pendingInitialIndex = null;
    this.reconfiguredIndex = null;
    this.seekSeq += 1;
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
    const { queue } = usePlayerStore.getState();
    if (!this.playlist || (store.currentTrack?.source === 'server' &&
        (!store.isLoaded || store.isBuffering || queue[index].source === 'device'))) {
      return this.jumpTo(index, true);
    }
    const slot = this.window.nativeIndex(index, queue);
    if (slot < 0 || this.window.hasLargeTail(slot)) return this.jumpTo(index, true);
    if (store.currentIndex === index) void this.seekTo(0);
    else this.playlist.skipTo(slot);
    const target = queue[index];
    this.watchStream(this.playlist, target);
    if (target && this.activeTrackId !== target.id) {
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
    this.extendWindow(index);
    if (this.playlist && !this.playlist.playing) {
      this.playlist.play();
    }
  }

  async seekTo(seconds: number): Promise<void> {
    if (!this.playlist) return;
    const clamped = Math.max(0, seconds);
    usePlayerStore.getState().setPlaybackStatus({ positionSeconds: clamped });
    const playlist = this.playlist;
    const seq = ++this.seekSeq;
    const trackId = this.activeTrackId;
    try {
      await playlist.seekTo(clamped);
    } catch {
      if (this.playlist === playlist && this.seekSeq === seq && this.activeTrackId === trackId) {
        this.failPlayback();
      }
    }
  }

  addNext(track: Track): void {
    if (!this.isVisible(track)) return;
    const store = usePlayerStore.getState();
    if (store.queue.length === 0) {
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

    this.updateQueue(nextQueue, nextOriginal, store.currentIndex);
    this.triggerHaptic('light');
  }

  appendToQueue(track: Track): void {
    if (!this.isVisible(track)) return;
    const store = usePlayerStore.getState();
    if (store.queue.length === 0) {
      void this.playQueue([track], 0);
      return;
    }
    if (
      store.shuffle &&
      (this.playedIds.has(track.id) || store.queue.some((item) => item.id === track.id))
    )
      return;
    this.updateQueue([...store.queue, track], [...store.originalQueue, track], store.currentIndex);
    this.triggerHaptic('light');
  }

  removeFromQueue(index: number): void {
    const store = usePlayerStore.getState();
    if (index < 0 || index >= store.queue.length) return;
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

    this.updateQueue(nextQueue, nextOriginal, nextIndex);
  }

  moveQueueItem(fromIndex: number, toIndex: number): void {
    const store = usePlayerStore.getState();
    if (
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

    this.updateQueue(nextQueue, store.originalQueue, nextCurrentIndex);
  }

  filterQueue(visibility: TrackVisibility): void {
    const store = usePlayerStore.getState();
    const resolve = (track: Track) => playableTrack(track, visibility) ?? [];
    const queue = store.queue.flatMap(resolve);
    if (queue.length === store.queue.length && queue.every((t, i) => t === store.queue[i])) return;
    if (!queue.length) return this.clearQueue();

    const index = store.queue.slice(0, store.currentIndex).flatMap(resolve).length;
    const original = store.originalQueue.flatMap(resolve);
    for (const [id, copy] of visibility.offlineCopies) {
      if (this.playedIds.delete(id)) this.playedIds.add(copy.id);
    }
    if (store.currentTrack && visibility.offlineCopies.has(store.currentTrack.id)) {
      this.startPlaylist(queue, original, index, store.positionSeconds, store.isPlaying);
      return;
    }
    const hasNext = index < queue.length || store.repeatMode === 'all';
    this.updateQueue(
      queue,
      original,
      hasNext ? index % queue.length : queue.length - 1,
      hasNext && store.isPlaying,
    );
  }

  private updateQueue(
    queue: Track[],
    originalQueue: Track[],
    currentIndex: number,
    playing?: boolean,
  ): void {
    const store = usePlayerStore.getState();
    const playlist = this.playlist;
    if (!playlist) {
      const sameTrack = store.currentTrack === queue[currentIndex];
      store.setQueueState({ queue, originalQueue, currentIndex });
      if (!sameTrack) {
        store.setPlaybackStatus({ positionSeconds: 0, durationSeconds: queue[currentIndex]?.durationSeconds ?? 0, error: null });
      }
      return;
    }
    const sameTrack = store.currentTrack === queue[currentIndex];
    const slot = this.window.nativeIndex(store.currentIndex, store.queue);
    // Native history can wrap across the end of the logical queue in repeat-all.
    const sameHistory = this.window.hasSameHistory(store.queue, queue, slot);
    if (
      !sameTrack ||
      currentIndex !== store.currentIndex ||
      slot < 0 ||
      this.window.start >= queue.length ||
      this.window.nativeIndex(currentIndex, queue) !== slot ||
      (this.window.start > currentIndex && store.repeatMode !== 'all') ||
      (queue !== store.queue && this.window.hasLargeTail(slot)) ||
      !sameHistory
    ) {
      this.startPlaylist(
        queue,
        originalQueue,
        currentIndex,
        sameTrack ? store.positionSeconds : 0,
        playing ?? store.isPlaying,
      );
      if (!sameTrack) {
        this.playedIds.add(queue[currentIndex].id);
        if (playing ?? store.isPlaying)
          useLibraryStore.getState().recordPlay(queue[currentIndex].id);
      }
      return;
    }

    const desired = this.window.desiredCount(queue, currentIndex, store.repeatMode);
    let keep = slot + 1;
    while (
      keep < Math.min(this.window.count, desired) &&
      queue[this.window.queueIndex(keep, queue)] ===
        store.queue[this.window.queueIndex(keep, store.queue)]
    ) {
      keep++;
    }
    this.editingQueue = true;
    try {
      for (let i = this.window.count - 1; i >= keep; i--) playlist.remove(i);
      for (let i = keep; i < desired; i++) {
        playlist.add(toAudioSource(queue[this.window.queueIndex(i, queue)]));
      }
      this.window.count = desired;
      store.setQueueState({ queue, originalQueue, currentIndex });
      playlist.loop = this.window.loop(queue, store.repeatMode);
    } catch {
      this.startPlaylist(queue, originalQueue, currentIndex, store.positionSeconds, playing ?? store.isPlaying);
    } finally {
      this.editingQueue = false;
    }
  }

  private replaceUpcoming(
    tail: Track[],
    originalQueue = usePlayerStore.getState().originalQueue,
  ): void {
    const { queue, currentIndex } = usePlayerStore.getState();
    this.updateQueue([...queue.slice(0, currentIndex + 1), ...tail], originalQueue, currentIndex);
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
      const { queue, originalQueue, currentIndex } = usePlayerStore.getState();
      this.updateQueue(queue, originalQueue, currentIndex);
    }
  }

  setPlaybackRate(rate: number): void {
    const bounded = Math.max(0.5, Math.min(2.0, rate));
    usePlayerStore.getState().setPlaybackRate(bounded);
    if (this.playlist) {
      this.playlist.playbackRate = bounded;
      this.appliedPlaybackRate = bounded;
    }
  }

  /**
   * Immediately halts playback and removes lock-screen/notification controls
   * while preserving store state until the MiniPlayer dismiss animation finishes.
   */
  stopForDismiss(): void {
    this.playSeq += 1;
    this.playedIds.clear();
    this.teardownPlaylist();
  }

  clearQueue(): void {
    this.playSeq += 1;
    this.playedIds.clear();
    this.teardownPlaylist();
    usePlayerStore.getState().clearQueueState();
  }
}

export const audioEngine = new MireluneAudioEngine();
