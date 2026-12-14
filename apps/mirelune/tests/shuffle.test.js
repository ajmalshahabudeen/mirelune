import { beforeEach, expect, mock, test } from 'bun:test';

// Drive the real audio engine and player store with native-style track transitions.
let native;
mock.module('expo', () => ({ isRunningInExpoGo: () => true }));
mock.module('expo-haptics', () => ({}));
mock.module('react-native', () => ({ Platform: { OS: 'web' } }));
mock.module('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
mock.module('../src/store/useLibraryStore', () => ({
  useLibraryStore: { getState: () => ({ recordPlay() {} }) },
}));
mock.module('../src/store/useSystemStore', () => ({
  useSystemStore: { getState: () => ({ lowPowerMode: false }) },
}));
mock.module('../src/store/useSettingsStore', () => ({ useSettingsStore: {} }));
mock.module('expo-audio', () => ({
  preload: async () => {},
  setAudioModeAsync: async () => {},
  createAudioPlaylist: ({ sources, loop }) => {
    const listeners = {};
    native = {
      sources,
      loop,
      currentIndex: 0,
      playing: false,
      currentTime: 0,
      addListener(event, fn) {
        listeners[event] = fn;
        return { remove: () => delete listeners[event] };
      },
      play() {
        this.playing = true;
      },
      pause() {
        this.playing = false;
      },
      clear() {
        sources.length = 0;
      },
      destroy() {},
      release() {},
      async seekTo(time) {
        this.currentTime = time;
      },
      skipTo(currentIndex) {
        const previousIndex = this.currentIndex;
        this.currentIndex = currentIndex;
        listeners.trackChanged?.({ previousIndex, currentIndex });
      },
      next() {
        if (this.currentIndex + 1 < sources.length) this.skipTo(this.currentIndex + 1);
        else if (this.loop === 'all') this.skipTo(0);
      },
      add(source) {
        sources.push(source);
      },
      insert(source, index) {
        sources.splice(index, 0, source);
      },
      remove(index) {
        sources.splice(index, 1);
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
