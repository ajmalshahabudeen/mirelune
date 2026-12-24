import { beforeEach, expect, mock, test } from 'bun:test';
import { indexDeviceTracks } from '../src/services/device-library';
import { adjustBand, presets } from '../src/services/sound-modes';

// Drive the real audio engine and player store with native-style track transitions.
let native;
let visibleDeviceIds = new Set();
let hiddenServerIds = {};
let serverUrl;
let offlineCopies;
let platformOs = 'web';
let inExpoGo = true;
let createCount = 0;
let destroyCount = 0;
let releaseCount = 0;
let lockScreenActiveCalls = 0;
let lockScreenMetadataCalls = 0;
let lockScreenClearedCalls = 0;
let cleanupEvents = [];
const base = indexDeviceTracks([], []);
const visibility = () => ({ ...base, visibleDeviceIds, hiddenServerIds, serverUrl, offlineCopies });
const writes = [];
const effects = {
  setEqualizer: mock(async () => true),
  setSleepTimer: mock(async () => {}),
  detach: mock(async () => {}),
};
mock.module('expo', () => ({
  isRunningInExpoGo: () => inExpoGo,
  requireOptionalNativeModule: () => effects,
}));
mock.module('expo-haptics', () => ({}));
mock.module('react-native', () => ({
  Platform: {
    get OS() {
      return platformOs;
    },
  },
}));
mock.module('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async (key, value) => writes.push([key, value]) },
}));
mock.module('../src/store/useLibraryStore', () => ({
  useLibraryStore: { getState: () => ({ ...visibility(), recordPlay() {} }) },
}));
mock.module('../src/store/useSystemStore', () => ({
  useSystemStore: { getState: () => ({ lowPowerMode: false }) },
}));
mock.module('../src/store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ streamTimeoutSeconds: 20 }) },
}));
mock.module('expo-audio', () => ({
  setAudioModeAsync: async () => {},
  createAudioPlaylist: ({ sources, loop }) => {
    createCount += 1;
    const listeners = {};
    native = {
      sources,
      loop,
      currentIndex: 0,
      playing: false,
      currentTime: 0,
      playbackRate: 1,
      addListener(event, fn) {
        listeners[event] = fn;
        return { remove: () => delete listeners[event] };
      },
      play() {
        this.playing = true;
      },
      pause() {
        this.playing = false;
        cleanupEvents.push('pause');
      },
      clear() {
        sources.length = 0;
        this.currentIndex = 0;
        this.playing = false;
        cleanupEvents.push('clear');
      },
      destroy() {
        destroyCount += 1;
        cleanupEvents.push('destroy');
      },
      release() {
        releaseCount += 1;
        cleanupEvents.push('release');
      },
      setActiveForLockScreen() {
        lockScreenActiveCalls += 1;
      },
      updateLockScreenMetadata() {
        lockScreenMetadataCalls += 1;
      },
      clearLockScreenControls() {
        lockScreenClearedCalls += 1;
        cleanupEvents.push('clearLockScreen');
      },
      async seekTo(time) {
        this.currentTime = time;
      },
      skipTo(currentIndex) {
        const previousIndex = this.currentIndex;
        this.currentIndex = currentIndex;
        this.emitTrackChanged(previousIndex, currentIndex);
      },
      emitTrackChanged(previousIndex, currentIndex) {
        listeners.trackChanged?.({ previousIndex, currentIndex });
      },
      emitStatus(status) {
        listeners.playlistStatusUpdate?.(status);
      },
      fail() {
        listeners.playlistStatusUpdate?.({ error: { message: 'Network failed', code: 2001 } });
      },
      next() {
        if (this.currentIndex + 1 < sources.length) this.skipTo(this.currentIndex + 1);
        else if (this.loop === 'all') this.skipTo(0);
      },
      previous() {
        if (this.currentIndex > 0) this.skipTo(this.currentIndex - 1);
        else if (this.loop === 'all') this.skipTo(sources.length - 1);
      },
      tick(currentTime, currentIndex = this.currentIndex) {
        listeners.playlistStatusUpdate?.({
          currentIndex,
          trackCount: sources.length,
          currentTime,
          duration: 210,
          playing: this.playing,
          isLoaded: true,
          isBuffering: false,
        });
      },
      add(source) {
        sources.push(source);
      },
      insert(source, index) {
        sources.splice(index, 0, source);
      },
      remove(index) {
        sources.splice(index, 1);
        if (index < this.currentIndex) this.currentIndex--;
      },
    };
    return native;
  },
}));

const { audioEngine: engine } = await import('../src/services/audioEngine');
const { usePlayerStore } = await import('../src/store/usePlayerStore');
const state = usePlayerStore.getState;
const songs = Array.from({ length: 12 }, (_, i) => ({ id: String(i), uri: 'file:///' + i }));
const ids = (list) => list.map((t) => t.id);

beforeEach(() => {
  engine.clearQueue();
  usePlayerStore.setState(usePlayerStore.getInitialState(), true);
  visibleDeviceIds = new Set();
  hiddenServerIds = {};
  serverUrl = 'http://server';
  offlineCopies = new Map();
  platformOs = 'web';
  inExpoGo = true;
  createCount = 0;
  destroyCount = 0;
  releaseCount = 0;
  lockScreenActiveCalls = 0;
  lockScreenMetadataCalls = 0;
  lockScreenClearedCalls = 0;
  cleanupEvents = [];
  writes.length = 0;
});

test('sleep timer survives track changes, replaces stale timers and pauses without clearing the queue', async () => {
  await engine.playInOrder(songs);
  const schedule = globalThis.setTimeout;
  const timers = [];
  try {
    globalThis.setTimeout = (fn, ms, ...args) => {
      if (ms < 59000) return schedule(fn, ms, ...args);
      timers.push(fn);
      return schedule(() => {}, 0);
    };
    engine.setSleepTimer(5);
    engine.setSleepTimer(null);
    expect(effects.setSleepTimer).toHaveBeenLastCalledWith(native, 0);
    engine.setSleepTimer(1);
    const deadline = state().sleepUntil;
    expect(effects.setSleepTimer).toHaveBeenLastCalledWith(native, deadline);
    engine.next();
    timers[0]();
    expect(native.playing).toBe(true);
    timers[1]();
    expect(native.playing).toBe(false);
    expect(state().sleepUntil).toBeNull();
    expect(state().currentTrack).toBe(songs[1]);
    engine.togglePlayPause();
    expect(native.playing).toBe(true);
    engine.setSleepTimer(10);
    engine.stopForDismiss();
    expect(state().sleepUntil).toBeNull();
  } finally {
    globalThis.setTimeout = schedule;
  }
});

test('sound presets and the custom curve apply to the active and replacement player', async () => {
  await engine.playInOrder(songs);
  const bands = adjustBand(presets.Rock, 0, 100);
  expect(bands[0]).toBe(9);
  expect(presets.Rock[0]).toBe(4);
  engine.setSoundMode('Custom', bands);
  engine.setSoundMode('Warm');
  expect(effects.setEqualizer).toHaveBeenLastCalledWith(native, presets.Warm);
  engine.setSoundMode('Custom');
  expect(effects.setEqualizer).toHaveBeenLastCalledWith(native, bands);
  expect(JSON.parse(writes.at(-1)[1]).state).toMatchObject({ soundMode: 'Custom', customBands: bands });
  const first = native;
  engine.clearQueue();
  await engine.playInOrder(songs);
  expect(native).not.toBe(first);
  expect(effects.setEqualizer).toHaveBeenLastCalledWith(native, bands);
  engine.setSoundMode('Balanced');
  expect(effects.setEqualizer).toHaveBeenLastCalledWith(native, [0, 0, 0, 0, 0]);
  expect(state().customBands).toEqual(bands);
});

test('shuffle plays every unique, playable song once per pass, including repeat all', async () => {
  await engine.playShuffled([...songs, songs[0], { id: 'broken', uri: '' }]);
  expect(state().shuffle).toBe(true);
  expect(state().originalQueue).toEqual(songs);
  engine.cycleRepeatMode();
  let previous;
  for (let round = 0; round < 20; round++) {
    const heard = [];
    for (let i = 0; i < songs.length; i++) {
      expect(state().currentTrack.uri).toBe(native.sources[native.currentIndex].uri);
      if (i === 0) expect(state().currentTrack.id).not.toBe(previous);
      previous = state().currentTrack.id;
      heard.push(previous);
      native.next();
    }
    expect(heard.sort()).toEqual(ids(songs).sort());
  }
  await engine.playInOrder(songs);
  expect(state().shuffle).toBe(false);
  expect(state().queue).toEqual(songs);
});

test('switching midway includes unheard earlier songs and preserves pause and position', async () => {
  await engine.playTrack(songs[6], songs);
  engine.next();
  await engine.seekTo(42);
  engine.togglePlayPause();
  engine.toggleShuffle();
  expect(native.currentTime).toBe(42);
  expect(native.playing).toBe(false);
  expect(state().queue.slice(0, 2)).toEqual(songs.slice(6, 8));
  expect(ids(state().queue).sort()).toEqual(ids(songs).sort());
  engine.toggleShuffle();
  expect(state().queue.slice(2)).toEqual([...songs.slice(0, 6), ...songs.slice(8)]);
});

test('selecting a song, Play Next and queue edits do not duplicate or lose songs', async () => {
  state().setShuffle(true);
  await engine.playTrack(songs[4], songs);
  expect(state().currentTrack).toEqual(songs[4]);
  const last = state().queue.at(-1);
  engine.addNext(last);
  engine.appendToQueue(last);
  engine.next();
  expect(state().currentTrack).toEqual(last);
  engine.addNext(songs[4]);
  const requested = state().queue.at(-1);
  await engine.playTrack(requested, songs);
  expect(state().currentTrack).toEqual(requested);
  expect(state().currentIndex).toBe(2);
  expect(ids(state().queue).sort()).toEqual(ids(songs).sort());
  expect(native.sources.map((s) => s.uri)).toEqual(state().queue.map((t) => t.uri));
});

test('single-song lists and repeat-one do not trap a new shuffle session', async () => {
  state().setRepeatMode('one');
  await engine.playShuffled([songs[0]]);
  expect(native.loop).toBe('none');
  engine.next();
  expect(state().queue).toEqual([songs[0]]);
  await engine.playShuffled([]);
  expect(state().currentTrack).toEqual(songs[0]);
});

test('a deliberate replay does not replay the rest of the history', async () => {
  await engine.playShuffled(songs);
  engine.next();
  engine.next();
  const first = state().queue[0];
  const remaining = state().queue.slice(3);
  await engine.playTrack(first, songs);
  expect(state().currentTrack).toEqual(first);
  engine.next();
  expect(state().queue.slice(state().currentIndex)).toEqual(remaining);
});

const large = Array.from({ length: 2500 }, (_, i) => ({
  id: 'dev:' + i,
  source: 'device',
  uri: `file:///Music/${i}.mp3`,
}));

const stream = { id: 'srv:17', source: 'server', uri: 'http://server/api/tracks/17/stream' };

test('an Android stream error releases the player and a device tap starts at the selected file', async () => {
  visibleDeviceIds.add(large[0].id);
  const queue = [stream, large[0]];
  await engine.playInOrder(queue);
  const failed = native;
  failed.fail();
  expect(state().isBuffering).toBe(false);
  expect(state().isPlaying).toBe(false);
  expect(state().error).toContain('retry');
  expect(state().queue).toEqual(queue);
  await engine.playTrack(large[0], queue);
  expect(native).not.toBe(failed);
  expect(native.sources[0].uri).toBe(large[0].uri);
  native.tick(3);
  failed.fail();
  expect(state().isPlaying).toBe(true);
  expect(state().positionSeconds).toBe(3);
  expect(state().currentTrack).toEqual(large[0]);
  expect(state().error).toBeNull();
});

test('retry and next still work when native playback fails twice', async () => {
  visibleDeviceIds.add(large[1].id);
  await engine.playInOrder([stream, large[1]]);
  const first = native;
  native.fail();
  engine.togglePlayPause();
  expect(native).not.toBe(first);
  expect(native.playing).toBe(true);
  expect(state().error).toBeNull();
  native.fail();
  engine.next();
  expect(state().currentTrack).toEqual(large[1]);
  expect(native.playing).toBe(true);
  expect(state().error).toBeNull();
});

test('a failed player still allows queue changes before switching to device playback', async () => {
  visibleDeviceIds.add(large[0].id);
  await engine.playInOrder([stream]);
  native.fail();
  engine.appendToQueue(large[0]);
  engine.removeFromQueue(0);
  expect(state().queue).toEqual([large[0]]);
  engine.togglePlayPause();
  expect(native.sources[0].uri).toBe(large[0].uri);
  expect(native.playing).toBe(true);
  expect(state().error).toBeNull();
});

test('a rejected seek from a stuck stream cannot stop a new device player', async () => {
  visibleDeviceIds.add(large[0].id);
  await engine.playInOrder([stream, large[0]]);
  let reject;
  native.seekTo = () => new Promise((_, fail) => { reject = fail; });
  const pending = engine.seekTo(5);
  engine.next();
  reject(new Error('Released'));
  await pending;
  expect(state().currentTrack).toEqual(large[0]);
  expect(state().error).toBeNull();
  expect(native.playing).toBe(true);
});

test('a stalled stream times out and leaves the queue playable', async () => {
  visibleDeviceIds.add(large[0].id);
  const schedule = globalThis.setTimeout;
  let timeout;
  try {
    globalThis.setTimeout = (fn, ms, ...args) => {
      if (ms !== 20000) return schedule(fn, ms, ...args);
      timeout = fn;
      return 123;
    };
    await engine.playInOrder([stream, large[0]]);
    timeout();
  } finally {
    globalThis.setTimeout = schedule;
  }
  expect(state().error).toContain('retry');
  engine.skipTo(1);
  expect(native.playing).toBe(true);
  expect(state().currentTrack).toEqual(large[0]);
});

test('large lists start with bounded native work, reuse nearby songs and jump directly to distant ones', async () => {
  visibleDeviceIds = new Set(ids(large));
  await engine.playTrack(large[1350], large);
  const initial = native;
  expect(native.sources.length).toBeLessThanOrEqual(20);
  expect(native.sources[native.currentIndex].uri).toBe(large[1350].uri);
  expect(state().queue.length).toBe(2500);
  await engine.playTrack(large[1352], large);
  expect(native).toBe(initial);
  expect(state().currentTrack).toEqual(large[1352]);
  for (let i = 0; i < 40; i++) native.tick(i);
  expect(state().positionSeconds).toBe(39);
  expect(writes).toHaveLength(0);
  await engine.playTrack(large[2400], large);
  expect(native.sources.length).toBeLessThanOrEqual(20);
  for (let i = 2400; i < large.length; i++) {
    expect(native.sources[native.currentIndex].uri).toBe(large[i].uri);
    expect(state().currentIndex).toBe(i);
    engine.next();
  }
  expect(state().currentIndex).toBe(2499);
});

test('repeat all crosses the actual list boundary and previous can leave the initial window', async () => {
  const list = large.slice(0, 68);
  visibleDeviceIds = new Set(ids(list));
  await engine.playTrack(list[62], list);
  engine.cycleRepeatMode();
  for (let i = 62; i < 209; i++) {
    expect(native.sources[native.currentIndex].uri).toBe(list[i % list.length].uri);
    engine.next();
  }
  engine.cycleRepeatMode();
  engine.cycleRepeatMode();
  await engine.playTrack(list[40], list);
  for (let i = 39; i >= 0; i--) {
    engine.previous();
    expect(state().currentIndex).toBe(i);
  }
});

test('folder filters prune both queues, keep the current position and skip hidden songs', async () => {
  const list = large.slice(0, 60);
  visibleDeviceIds = new Set(ids(list));
  await engine.playTrack(list[28], list);
  await engine.seekTo(32);
  visibleDeviceIds = new Set(ids(list.filter((_, i) => i % 2 === 0)));
  engine.filterQueue(visibility());
  expect(state().positionSeconds).toBe(32);
  expect(state().currentTrack).toEqual(list[28]);
  expect(state().queue.length).toBe(30);
  expect(state().originalQueue).toEqual(state().queue);
  visibleDeviceIds.delete(list[28].id);
  engine.filterQueue(visibility());
  expect(state().currentTrack).toEqual(list[30]);
  expect(state().positionSeconds).toBe(0);
  engine.appendToQueue(list[29]);
  await engine.playTrack(list[29], list);
  expect(state().queue).toHaveLength(29);
  expect(native.sources[native.currentIndex].uri).toBe(list[30].uri);
  engine.filterQueue({ ...visibility(), visibleDeviceIds: new Set() });
  expect(state().queue).toEqual([]);
  expect(native.playing).toBe(false);
});

test('disabled server folders also leave mixed queues and cannot play from stale shortcuts', async () => {
  const remote = { id: 'srv:7', source: 'server', uri: 'http://server/api/tracks/7/stream' };
  visibleDeviceIds.add(large[0].id);
  const list = [remote, large[0]];
  await engine.playInOrder(list);
  hiddenServerIds = { [remote.id]: true };
  engine.filterQueue(visibility());
  expect(state().currentTrack).toEqual(large[0]);
  await engine.playTrack(remote, list);
  engine.addNext(remote);
  expect(state().originalQueue).toEqual([large[0]]);
  expect(native.sources.map((item) => item.uri)).toEqual([large[0].uri]);
  hiddenServerIds = {};
  await engine.playTrack(remote, list);
  expect(state().currentTrack).toEqual(remote);
});

test('a save replaces the stream at the same position and disconnect removes remaining streams', async () => {
  const remote = { id: 'srv:1', source: 'server', uri: 'http://server/api/tracks/1/stream' };
  const next = { ...remote, id: 'srv:2', uri: 'http://server/api/tracks/2/stream' };
  const copy = { id: 'dev:offline:1', source: 'device', uri: 'content://media/downloads/1' };
  visibleDeviceIds.add(large[0].id);
  await engine.playInOrder([remote, next, large[0]]);
  await engine.seekTo(33);
  visibleDeviceIds.add(copy.id);
  offlineCopies.set(remote.id, copy);
  engine.filterQueue(visibility());
  expect(state().currentTrack).toEqual(copy);
  expect(native.currentTime).toBe(33);
  serverUrl = null;
  engine.filterQueue(visibility());
  await engine.playTrack(next);
  engine.addNext(next);
  expect(state().queue).toEqual([copy, large[0]]);
  expect(state().originalQueue).toEqual(state().queue);
  expect(native.sources.map((s) => s.uri)).toEqual([copy.uri, large[0].uri]);
});

test('rapid taps leave only the last selected song active', async () => {
  visibleDeviceIds = new Set(ids(large));
  await Promise.all([12, 1560, 98, 2417].map((index) => engine.playTrack(large[index], large)));
  expect(native.sources[native.currentIndex].uri).toBe(large[2417].uri);
  expect(state().currentTrack).toEqual(large[2417]);
  await Promise.all([engine.playTrack(songs[0], songs), engine.playTrack(large[2418], large)]);
  expect(state().currentTrack).toEqual(large[2418]);
});

test('late native updates cannot move the highlight back after rapid skips', async () => {
  await engine.playInOrder(songs);
  const selected = [];
  const unsubscribe = usePlayerStore.subscribe((next, previous) => {
    if (next.currentIndex !== previous.currentIndex) selected.push(next.currentIndex);
  });
  try {
    engine.skipTo(3);
    engine.skipTo(7);
    native.tick(2);
    // These events were queued before the latest tap on the same playlist.
    native.tick(85, 0);
    native.emitTrackChanged(0, 3);
    native.tick(1, 3);
    expect(selected).toEqual([3, 7]);
    expect(state().positionSeconds).toBe(2);
    native.next();
    native.previous();
    expect(selected).toEqual([3, 7, 8, 7]);
  } finally {
    unsubscribe();
  }
});

test('a new shuffle pass restarts with a small native playlist and all songs available', async () => {
  const list = large.slice(0, 100);
  visibleDeviceIds = new Set(ids(list));
  await engine.playShuffled(list);
  engine.cycleRepeatMode();
  for (let pass = 0; pass < 3; pass++) {
    expect(native.sources.length).toBeLessThanOrEqual(20);
    const heard = [];
    for (let i = 0; i < list.length; i++) {
      heard.push(native.sources[native.currentIndex].uri);
      engine.next();
    }
    expect(heard.sort()).toEqual(list.map((track) => track.uri).sort());
  }
});

test('rapid next presses across buffering server and mixed tracks reuse a single native playlist', async () => {
  const mixed = Array.from({ length: 30 }, (_, i) =>
    i % 4 === 0
      ? { id: 'dev:' + i, source: 'device', uri: `file:///Music/${i}.mp3` }
      : { id: 'srv:' + i, source: 'server', uri: `http://server/api/tracks/${i}/stream` },
  );
  visibleDeviceIds = new Set(ids(mixed.filter((track) => track.source === 'device')));
  await engine.playInOrder(mixed);
  const initialNative = native;
  expect(createCount).toBe(1);

  for (let step = 0; step < 25; step++) {
    engine.next();
  }

  expect(createCount).toBe(1);
  expect(destroyCount).toBe(0);
  expect(releaseCount).toBe(0);
  expect(native).toBe(initialNative);
  expect(cleanupEvents).not.toContain('clear');
  expect(native.sources.length).toBeLessThanOrEqual(20);
  expect(state().currentIndex).toBe(25);
  expect(state().currentTrack).toEqual(mixed[25]);
  expect(native.sources[native.currentIndex].uri).toBe(mixed[25].uri);
  expect(native.playing).toBe(true);

  native.fail();
  expect(destroyCount).toBe(1);
  expect(releaseCount).toBe(1);
  engine.next();
  expect(createCount).toBe(2);
  expect(state().currentIndex).toBe(26);
  expect(state().error).toBeNull();
});

test('Next updates the loader immediately, even with delayed Android events and errors', async () => {
  platformOs = 'android';
  inExpoGo = false;
  await engine.playInOrder(songs);
  native.tick(45);
  const pending = [];
  const notify = native.emitTrackChanged;
  native.emitTrackChanged = (...args) => pending.push(() => notify(...args));
  engine.next();
  engine.next();
  expect(state().currentIndex).toBe(2);
  expect(state().isBuffering).toBe(true);
  expect(state().isLoaded).toBe(false);
  expect(state().positionSeconds).toBe(0);
  native.emitStatus({ currentIndex: 1, trackCount: songs.length, error: { code: 2001 } });
  native.tick(1);
  pending.forEach((event) => event());
  expect(state().currentIndex).toBe(2);
  expect(state().isBuffering).toBe(false);
  expect(state().positionSeconds).toBe(1);
  expect(state().error).toBeNull();
  engine.togglePlayPause();
  engine.next();
  expect(state().isPlaying).toBe(false);
  expect(state().isBuffering).toBe(false);
  engine.togglePlayPause();
  expect(state().isBuffering).toBe(true);
  expect(lockScreenActiveCalls).toBe(1);
});

test('a stuck local file times out, but cancelled loads cannot interrupt the next song', async () => {
  visibleDeviceIds = new Set(ids(large));
  const schedule = globalThis.setTimeout;
  const timers = [];
  try {
    globalThis.setTimeout = (fn, ms, ...args) => {
      if (ms !== 15000) return schedule(fn, ms, ...args);
      timers.push(fn);
      return timers.length;
    };
    await engine.playInOrder(large);
    engine.next();
    native.emitStatus({
      currentIndex: 1, trackCount: native.sources.length, currentTime: 0,
      playing: false, isBuffering: false, isLoaded: false,
    });
    timers[0]();
    expect(state().isBuffering).toBe(true);
    engine.togglePlayPause();
    timers[1]();
    expect(state().error).toBeNull();
    engine.togglePlayPause();
    timers[2]();
    expect(state().error).toContain('timed out');
    expect(state().isBuffering).toBe(false);
    engine.next();
    native.tick(2);
    expect(state().currentTrack).toEqual(large[2]);
    expect(state().error).toBeNull();
  } finally {
    globalThis.setTimeout = schedule;
  }
});

test('a throwing native status read or skip preserves the queue for retry', async () => {
  await engine.playInOrder(songs);
  Object.defineProperty(native, 'currentIndex', {
    get() { throw new Error('Player released'); },
  });
  native.emitTrackChanged(0, 1);
  expect(state().error).toContain('retry');
  engine.togglePlayPause();
  native.next = () => { throw new Error('Native skip failed'); };
  engine.next();
  expect(state().queue).toEqual(songs);
  expect(state().isBuffering).toBe(false);
  expect(state().error).toContain('retry');
  engine.next();
  expect(state().currentIndex).toBe(1);
  expect(state().error).toBeNull();
});

test('web preloads that missed loadeddata clear the loader when audio advances', async () => {
  await engine.playInOrder(songs);
  engine.next();
  const status = {
    currentIndex: 1, trackCount: songs.length, currentTime: 0, duration: 120,
    playing: true, isLoaded: false, isBuffering: true,
  };
  native.emitStatus(status);
  expect(state().isBuffering).toBe(true);
  native.emitStatus({ ...status, currentTime: 1 });
  expect(state().isLoaded).toBe(true);
  expect(state().isBuffering).toBe(false);
  native.emitStatus({ ...status, currentTime: 2 });
  expect(state().positionSeconds).toBe(2);
  expect(state().isBuffering).toBe(false);
  native.emitStatus({ ...status, currentTime: 120, playing: false, didJustFinish: true });
  expect(state().isPlaying).toBe(false);
  expect(state().isBuffering).toBe(false);
});

test('long Android queues stay bounded and stale errors cannot follow a sliding window', async () => {
  platformOs = 'android';
  visibleDeviceIds = new Set(ids(large));
  await engine.playInOrder(large);
  for (let i = 1; i < large.length; i++) {
    const stale = { currentIndex: native.currentIndex, trackCount: native.sources.length };
    engine.next();
    native.emitStatus({ ...stale, error: { code: 2001 } });
    expect(state().error).toBeNull();
    expect(native.sources.length).toBeLessThanOrEqual(20);
    expect(native.sources[native.currentIndex].uri).toBe(large[i].uri);
  }
  expect(createCount).toBe(1);
  expect(cleanupEvents).toEqual([]);
});

test('changing queues publishes the song and its loader without leaking the previous duration', async () => {
  await engine.playInOrder(songs);
  native.tick(42);
  const updates = [];
  const unsubscribe = usePlayerStore.subscribe((next) => updates.push(next));
  try {
    await engine.playInOrder([stream]);
    expect(updates).toHaveLength(1);
    expect(updates[0]).toMatchObject({
      currentTrack: stream, positionSeconds: 0, durationSeconds: 0,
      isBuffering: true, isLoaded: false, error: null,
    });
  } finally {
    unsubscribe();
  }
});

test('rapid next presses keep lock screen binding singular and extend beyond the initial window', async () => {
  const list = large.slice(0, 60);
  visibleDeviceIds = new Set(ids(list));
  platformOs = 'android';
  inExpoGo = false;
  await engine.playShuffled(list);
  engine.cycleRepeatMode();
  expect(createCount).toBe(1);
  expect(lockScreenActiveCalls).toBe(1);

  for (let i = 0; i < 75; i++) {
    engine.next();
  }

  expect(createCount).toBe(1);
  expect(destroyCount).toBe(0);
  expect(releaseCount).toBe(0);
  expect(lockScreenActiveCalls).toBe(1);
  expect(lockScreenMetadataCalls).toBeGreaterThanOrEqual(0);
  expect(native.sources[native.currentIndex].uri).toBe(state().currentTrack.uri);
});

test('stale pre-clear status updates and spurious slot-0 transitions cannot corrupt a reused playlist', async () => {
  const servers = Array.from({ length: 25 }, (_, i) => ({
    id: 'srv:' + i,
    source: 'server',
    uri: `http://server/api/tracks/${i}/stream`,
  }));
  await engine.playInOrder(servers);
  engine.skipTo(24);
  native.emitStatus({
    currentIndex: 0,
    trackCount: 0,
    currentTime: 0,
    duration: 0,
    playing: false,
    isLoaded: false,
    isBuffering: false,
  });
  native.tick(85, 0);
  expect(state().positionSeconds).toBe(85);
  expect(state().isLoaded).toBe(true);

  engine.skipTo(0);
  expect(state().currentIndex).toBe(0);
  expect(state().isBuffering).toBe(true);
  expect(state().positionSeconds).toBe(0);

  // Simulate queued pre-clear native events from track 24 arriving right after in-place reuse.
  native.emitTrackChanged(24, 0);
  native.tick(85, 0);
  expect(state().currentIndex).toBe(0);
  expect(state().positionSeconds).toBe(0);
  expect(state().isBuffering).toBe(true);
  expect(state().isLoaded).toBe(false);

  // After a shuffle repeat-all wrap resets the native window, a spurious 0-slot transition cannot reshuffle the new pass.
  const loopList = large.slice(0, 50);
  visibleDeviceIds = new Set(ids(loopList));
  await engine.playShuffled(loopList);
  engine.cycleRepeatMode();
  for (let i = 0; i < loopList.length; i++) {
    engine.next();
  }
  const passOrder = state().queue.map((t) => t.id);
  native.emitTrackChanged(loopList.length - 1, 0);
  expect(state().currentIndex).toBe(0);
  expect(state().queue.map((t) => t.id)).toEqual(passOrder);
});

test('stopForDismiss halts audio and clears lock-screen notification before clearQueue unmounts MiniPlayer', async () => {
  const list = large.slice(0, 5);
  visibleDeviceIds = new Set(ids(list));
  platformOs = 'android';
  inExpoGo = false;

  await engine.playInOrder(list);
  const instance = native;
  expect(instance.playing).toBe(true);
  expect(state().currentTrack?.id).toBe(list[0].id);

  cleanupEvents = [];
  engine.stopForDismiss();

  expect(instance.muted).toBe(true);
  expect(instance.playing).toBe(false);
  expect(lockScreenClearedCalls).toBe(1);
  expect(destroyCount).toBe(1);
  expect(releaseCount).toBe(1);
  expect(cleanupEvents).toEqual(['clearLockScreen', 'pause', 'clear', 'destroy', 'release']);
  expect(state().currentTrack?.id).toBe(list[0].id);

  engine.clearQueue();
  expect(destroyCount).toBe(1);
  expect(releaseCount).toBe(1);
  expect(state().currentTrack).toBeNull();
  expect(state().queue).toEqual([]);
  expect(state().isPlaying).toBe(false);

  await engine.playInOrder(list.slice(1, 3));
  expect(createCount).toBe(2);
  expect(state().currentTrack?.id).toBe(list[1].id);
  expect(native.playing).toBe(true);
});
