import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import {
  type AudioMetadata,
  type AudioPlaylist,
  type AudioPlaylistStatus,
  type AudioSource,
  createAudioPlaylist,
  setAudioModeAsync,
} from 'expo-audio';
import { Platform } from 'react-native';

import { isTrackVisible, playableTrack, type TrackVisibility } from '@/services/device-library';
import { triggerHaptic } from '@/services/haptics';
import { PlaybackWindow } from '@/services/playback-window';
import { shuffledTracks, uniqueTracks } from '@/services/shuffle';
import { presets, type SoundMode } from '@/services/sound-modes';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlayerStore } from '@/store/usePlayerStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { RepeatMode, Track } from '@/types/music';

type EventSub = { remove: () => void };

const effects = requireOptionalNativeModule<{
  setEqualizer: (playlist: AudioPlaylist, levels: number[]) => Promise<boolean>;
  setSleepTimer: (playlist: AudioPlaylist, deadline: number) => Promise<void>;
  detach: () => Promise<void>;
}>('MirelunePlayback');

export const supportsEqualizer = !!effects;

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
  private awaitingNativeReset = false;
  private reconfigureGuardUntil = 0;
  private expectedSeekSeconds = 0;
  private seekSeq = 0;
  private lockScreenReadyAt = 0;
  private lastMetadataSentAt = 0;
  private appliedPlaybackRate = 1;
  private metadataSyncTimer: ReturnType<typeof setTimeout> | null = null;
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;
  private soundRevision = 0;

  private cancelLoadTimer(): void {
    if (this.loadTimer) clearTimeout(this.loadTimer);
    this.loadTimer = null;
  }

  private watchLoad(playlist: AudioPlaylist, track: Track): void {
    if (this.loadTimer || this.playlist !== playlist) return;
    const timeout =
      track.source === 'server' ? useSettingsStore.getState().streamTimeoutSeconds : 15;
    const timer = setTimeout(() => {
      if (this.loadTimer !== timer || this.playlist !== playlist || this.activeTrackId !== track.id)
        return;
      this.failPlayback('load timeout');
    }, timeout * 1000);
    this.loadTimer = timer;
  }

  private failPlayback(operation: string, cause?: unknown): void {
    const message =
      operation === 'load timeout'
        ? 'Loading timed out. Tap play to retry or skip this song.'
        : 'Playback failed. Tap play to retry or choose another song.';
    if (typeof __DEV__ !== 'undefined' && __DEV__) {
      // Native messages may contain signed stream URLs or local file paths.
      const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : null;
      const { currentIndex, currentTrack } = usePlayerStore.getState();
      console.warn('[Playback]', operation, {
        currentIndex,
        source: currentTrack?.source,
        code: typeof code === 'number' ? code : cause instanceof Error ? cause.name : undefined,
      });
    }
    // A failed ExoPlayer can stay idle even after skipTo. Keep the logical
    // queue, but require a fresh player on retry, next or another selection.
    this.teardownPlaylist();
    usePlayerStore.getState().setPlaybackStatus({
      isPlaying: false,
      isBuffering: false,
      isLoaded: false,
      error: message,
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
    usePlayerStore.persist.onFinishHydration(() => this.applySoundMode());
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
    this.soundRevision++;
    if (this.playlist) void effects?.detach().catch(() => {});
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
      if (Platform.OS !== 'ios') this.window.trimHistory(queue, index, () => playlist.remove(0));
      if (this.window.count === queue.length && repeatMode === 'all') playlist.loop = 'all';
    } catch (error) {
      if (this.playlist === playlist) this.failPlayback('extend playlist', error);
    } finally {
      this.editingQueue = false;
    }
  }

  // ExoPlayer can deliver progress before trackChanged, or omit trackChanged
  // when removing a played item shifted the native indices. Commit each move once.
  private changeTrack(playlist: AudioPlaylist, index: number, playing: boolean): void {
    const store = usePlayerStore.getState();
    const track = store.queue[index];
    if (this.playlist !== playlist || !track || store.currentIndex === index) return;
    this.cancelLoadTimer();
    this.seekSeq++;
    this.activeTrackId = track.id;
    store.setPlaybackStatus({
      currentIndex: index,
      positionSeconds: 0,
      durationSeconds: track.durationSeconds ?? 0,
      isPlaying: playing,
      isBuffering: playing,
      isLoaded: false,
      error: null,
    });
    if (playing) this.watchLoad(playlist, track);
    if (
      store.repeatMode === 'all' &&
      index === 0 &&
      store.currentIndex === store.queue.length - 1
    ) {
      this.playedIds.clear();
      if (store.shuffle) this.replaceUpcoming(shuffledTracks(store.queue, track).slice(1));
    }
    this.playedIds.add(track.id);
    useLibraryStore.getState().recordPlay(track.id);
    if (this.playlist !== playlist) return;
    this.extendWindow(index);
    this.scheduleLockScreenMetadata(playlist, track);
  }

  private handleStatus(playlist: AudioPlaylist, status: AudioPlaylistStatus): void {
    const store = usePlayerStore.getState();
    const window = this.window;
    // Android also sends an undocumented error field. An error queued for a
    // skipped song must not release the healthy player now playing its successor.
    if ('error' in status && status.error) {
      if (status.currentIndex != null && status.currentIndex !== playlist.currentIndex) return;
      if (status.trackCount != null && status.trackCount !== window.count) return;
      this.failPlayback('native playback', status.error);
      return;
    }
    if (status.trackCount === 0) this.awaitingNativeReset = false;
    if (
      status.trackCount !== window.count ||
      status.currentIndex < 0 ||
      status.currentIndex >= window.count
    )
      return;
    const index = window.queueIndex(status.currentIndex, store.queue);
    const track = store.queue[index];
    if (!track || (index !== store.currentIndex && status.currentIndex !== playlist.currentIndex))
      return;
    if (this.awaitingNativeReset) {
      if (
        Date.now() < this.reconfigureGuardUntil &&
        this.expectedSeekSeconds === 0 &&
        (status.currentTime > 1.5 ||
          (track.source === 'server' && status.isLoaded && !status.isBuffering))
      )
        return;
      this.awaitingNativeReset = false;
    }
    if (this.pendingInitialIndex !== null) {
      if (index !== this.pendingInitialIndex && Date.now() < this.pendingInitialUntil) return;
      this.pendingInitialIndex = null;
    }

    // On web, a preloaded neighbour may have fired loadeddata before Expo
    // attached its handlers. Advancing playback proves it isn't stalled.
    const preloaded = Platform.OS === 'web' && !status.isLoaded && status.duration > 0;
    const sameTrack = index === store.currentIndex;
    const advancing =
      status.playing && status.currentTime > (sameTrack ? store.positionSeconds : 0);
    const loaded =
      status.isLoaded ||
      (preloaded &&
        (advancing || !store.isPlaying || (sameTrack && store.isLoaded) || status.didJustFinish));
    // Android can report playing=false during preparation. Keep the user's
    // play/pause choice and timeout until the item is ready.
    const loading =
      !status.didJustFinish && (!loaded || (status.isBuffering && !(preloaded && advancing)));
    const playing = loading ? store.isPlaying : status.playing;
    if (!sameTrack) {
      this.changeTrack(playlist, index, playing);
      if (this.playlist !== playlist || this.window !== window) return;
    }
    if (loading && playing) this.watchLoad(playlist, track);
    else this.cancelLoadTimer();

    store.setPlaybackStatus({
      isPlaying: playing,
      isBuffering: playing && loading,
      isLoaded: loaded,
      positionSeconds: Number.isFinite(status.currentTime) ? Math.max(0, status.currentTime) : 0,
      durationSeconds:
        Number.isFinite(status.duration) && status.duration > 0
          ? status.duration
          : (track.durationSeconds ?? 0),
    });
  }

  private attachListeners(playlist: AudioPlaylist): void {
    const statusSub = playlist.addListener('playlistStatusUpdate', (status) => {
      if (this.playlist !== playlist || this.editingQueue) return;
      try {
        this.handleStatus(playlist, status);
      } catch (error) {
        if (this.playlist === playlist) this.failPlayback('status update', error);
      }
    });

    const trackSub = playlist.addListener('trackChanged', (event) => {
      if (this.playlist !== playlist || this.editingQueue) return;
      try {
        if (event.currentIndex < 0 || event.currentIndex >= this.window.count) return;
        if (event.currentIndex !== playlist.currentIndex) return;
        const store = usePlayerStore.getState();
        const index = this.window.queueIndex(event.currentIndex, store.queue);
        if (this.pendingInitialIndex !== null) {
          if (index !== this.pendingInitialIndex && Date.now() < this.pendingInitialUntil) return;
          this.pendingInitialIndex = null;
        }
        // Recenter when lock-screen Previous reaches the start of a partial list.
        if (
          event.currentIndex === 0 &&
          event.previousIndex === 1 &&
          this.window.start > 0 &&
          this.window.count < store.queue.length &&
          index !== store.currentIndex
        ) {
          this.jumpTo(index, store.isPlaying);
          return;
        }
        this.changeTrack(playlist, index, store.isPlaying);
      } catch (error) {
        if (this.playlist === playlist) this.failPlayback('track change', error);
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
    } catch (error) {
      this.failPlayback('create playlist', error);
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

    playerStore.setQueueState({
      queue: activeQueue,
      originalQueue,
      currentIndex: targetIndex,
      start: { playing, positionSeconds },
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
    if (positionSeconds > 0) void this.seekTo(positionSeconds);
    if (this.playlist !== playlist) return;
    if (playing) {
      this.watchLoad(playlist, startTrack);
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
    activeQueue: Track[],
    originalQueue: Track[],
    targetIndex: number,
    positionSeconds: number,
    playing: boolean,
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
    this.applySoundMode();
    const deadline = usePlayerStore.getState().sleepUntil;
    if (deadline) void effects?.setSleepTimer(playlist, deadline).catch(() => {});
    this.activatePlayback(playlist, startTrack, positionSeconds, playing);

    if (this.playlist === playlist) this.activateLockScreen(playlist, startTrack);
  }

  private activateLockScreen(playlist: AudioPlaylist, track: Track): void {
    if (!this.canUseLockScreen() || this.lockScreenReadyAt) return;
    try {
      playlist.setActiveForLockScreen(true, toLockScreenMetadata(track), {
        showNextTrack: true,
        showPreviousTrack: true,
        showSeekForward: false,
        showSeekBackward: false,
      });
      const now = Date.now();
      this.lockScreenReadyAt = now + 800;
      this.lastMetadataSentAt = now;
    } catch {
      // Playback can continue without a media session. Retry on resume.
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
    } catch (error) {
      this.failPlayback('play or pause', error);
    }
  }

  private togglePlayback(): void {
    const store = usePlayerStore.getState();
    if (!this.playlist) {
      if (store.queue.length > 0) {
        this.startPlaylist(
          store.queue,
          store.originalQueue,
          store.currentIndex,
          store.positionSeconds,
        );
      }
      return;
    }

    this.triggerHaptic('light');
    if (this.playlist.playing || store.isPlaying) {
      this.cancelLoadTimer();
      this.playlist.pause();
      store.setPlaybackStatus({ isPlaying: false, isBuffering: false });
    } else {
      if (store.currentTrack) this.activateLockScreen(this.playlist, store.currentTrack);
      if (store.currentTrack && !store.isLoaded) this.watchLoad(this.playlist, store.currentTrack);
      store.setPlaybackStatus({ isPlaying: true, isBuffering: !store.isLoaded });
      this.playlist.play();
    }
  }

  next(): void {
    this.step(1);
  }

  previous(): void {
    const store = usePlayerStore.getState();
    if (
      this.playlist &&
      (store.positionSeconds > 4 || (store.shuffle && store.currentIndex === 0))
    ) {
      this.triggerHaptic();
      void this.seekTo(0);
      return;
    }
    this.step(-1);
  }

  private step(direction: 1 | -1): void {
    const store = usePlayerStore.getState();
    const { queue, currentIndex, repeatMode, isPlaying } = store;
    if (!queue.length) return;
    const next = currentIndex + direction;
    if ((next < 0 || next >= queue.length) && repeatMode !== 'all') return;
    const index = (next + queue.length) % queue.length;
    const playlist = this.playlist;
    if (!playlist) return this.skipTo(index);
    this.triggerHaptic();
    this.playSeq++;
    this.pendingInitialIndex = null;
    this.awaitingNativeReset = false;
    this.seekSeq++;
    try {
      // Reuse prepared neighbours even during buffering. Clearing and adding
      // the entire playlist for every Next floods Android's main thread.
      if (this.window.nativeIndex(index, queue) < 0) return this.jumpTo(index, isPlaying);
      if (direction === 1) playlist.next();
      else playlist.previous();
      // Native events may be delivered later than the next tap.
      this.changeTrack(playlist, index, isPlaying);
    } catch (error) {
      if (this.playlist === playlist)
        this.failPlayback(direction === 1 ? 'next' : 'previous', error);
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
    } catch (error) {
      this.failPlayback('select song', error);
    }
  }

  private selectIndex(index: number): void {
    const store = usePlayerStore.getState();
    if (!Number.isInteger(index) || index < 0 || index >= store.queue.length) return;
    // A tap in the current list supersedes any other list still awaiting init().
    this.playSeq++;
    this.cancelLoadTimer();
    this.triggerHaptic('light');
    this.pendingInitialIndex = null;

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
    const playlist = this.playlist;
    if (!playlist) return this.jumpTo(index, true);
    const slot = this.window.nativeIndex(index, queue);
    if (slot < 0 || this.window.hasLargeTail(slot)) return this.jumpTo(index, true);
    this.awaitingNativeReset = false;
    if (store.currentIndex === index) void this.seekTo(0);
    else playlist.skipTo(slot);
    this.changeTrack(playlist, index, true);
    if (this.playlist !== playlist) return;
    const current = usePlayerStore.getState();
    if (!current.isLoaded || current.isBuffering) this.watchLoad(playlist, queue[index]);
    if (!current.isPlaying) {
      current.setPlaybackStatus({ isPlaying: true, isBuffering: !current.isLoaded });
    }
    if (!playlist.playing) playlist.play();
  }

  async seekTo(seconds: number): Promise<void> {
    if (!this.playlist || !Number.isFinite(seconds)) return;
    const clamped = Math.max(0, seconds);
    usePlayerStore.getState().setPlaybackStatus({ positionSeconds: clamped });
    const playlist = this.playlist;
    const seq = ++this.seekSeq;
    const trackId = this.activeTrackId;
    try {
      await playlist.seekTo(clamped);
    } catch (error) {
      if (this.playlist === playlist && this.seekSeq === seq && this.activeTrackId === trackId) {
        this.failPlayback('seek', error);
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
      store.setQueueState({
        queue,
        originalQueue,
        currentIndex,
        start: sameTrack ? undefined : { playing: false, positionSeconds: 0 },
      });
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
      if (Platform.OS !== 'ios')
        this.window.trimHistory(queue, currentIndex, () => playlist.remove(0));
      store.setQueueState({ queue, originalQueue, currentIndex });
      playlist.loop = this.window.loop(queue, store.repeatMode);
    } catch {
      this.startPlaylist(
        queue,
        originalQueue,
        currentIndex,
        store.positionSeconds,
        playing ?? store.isPlaying,
      );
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
      if (this.playlist) {
        try {
          this.playlist.loop = 'none';
        } catch (error) {
          this.failPlayback('change repeat mode', error);
        }
      }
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

  setSoundMode(soundMode: SoundMode, customBands = usePlayerStore.getState().customBands): void {
    usePlayerStore.setState({ soundMode, customBands, soundError: false });
    this.applySoundMode();
  }

  private applySoundMode(): void {
    const playlist = this.playlist;
    if (!playlist || !effects) return;
    const revision = ++this.soundRevision;
    const { soundMode, customBands } = usePlayerStore.getState();
    const levels = soundMode === 'Custom' ? customBands : presets[soundMode];
    void effects
      .setEqualizer(playlist, levels)
      .catch(() => false)
      .then((applied) => {
        if (revision !== this.soundRevision) return;
        const soundError = !applied;
        if (usePlayerStore.getState().soundError !== soundError) {
          usePlayerStore.setState({ soundError });
        }
      });
  }

  setSleepTimer(minutes: number | null): void {
    if (minutes === null && !this.sleepTimer) return;
    if (minutes !== null && (!Number.isInteger(minutes) || minutes < 1 || minutes > 180)) return;
    if (this.sleepTimer) clearTimeout(this.sleepTimer);
    this.sleepTimer = null;
    const deadline = minutes === null ? null : Date.now() + minutes * 60000;
    usePlayerStore.setState({ sleepUntil: deadline });
    // The native player can keep playing while JS timers are suspended in the background.
    if (this.playlist) void effects?.setSleepTimer(this.playlist, deadline ?? 0).catch(() => {});
    if (!deadline) return;
    this.sleepTimer = setTimeout(() => {
      if (usePlayerStore.getState().sleepUntil !== deadline) return;
      this.sleepTimer = null;
      this.cancelLoadTimer();
      usePlayerStore.setState({ sleepUntil: null, isPlaying: false, isBuffering: false });
      try {
        this.playlist?.pause();
      } catch (error) {
        this.failPlayback('sleep timer', error);
      }
    }, Math.max(0, deadline - Date.now()));
  }

  setPlaybackRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    const bounded = Math.max(0.5, Math.min(2.0, rate));
    try {
      if (this.playlist) this.playlist.playbackRate = bounded;
      this.appliedPlaybackRate = bounded;
      usePlayerStore.getState().setPlaybackRate(bounded);
    } catch {
      // A rejected rate change doesn't invalidate the playing track.
    }
  }

  /**
   * Immediately halts playback and removes lock-screen/notification controls
   * while preserving store state until the MiniPlayer dismiss animation finishes.
   */
  stopForDismiss(): void {
    this.setSleepTimer(null);
    this.playSeq += 1;
    this.playedIds.clear();
    this.teardownPlaylist();
  }

  clearQueue(): void {
    this.setSleepTimer(null);
    this.playSeq += 1;
    this.playedIds.clear();
    this.teardownPlaylist();
    usePlayerStore.getState().clearQueueState();
  }
}

export const audioEngine = new MireluneAudioEngine();
