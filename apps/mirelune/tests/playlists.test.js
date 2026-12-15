import { beforeEach, expect, mock, test } from 'bun:test';

const db = new Map();
let failWrite;
mock.module('expo-sqlite/kv-store', () => ({
  default: {
    getItem: async (key) => db.get(key) ?? null,
    setItem: async (key, value) => {
      if (failWrite) throw new Error('Disk full');
      db.set(key, value);
    },
  },
}));

const { usePlaylistStore } = await import('../src/store/playlist-store');
const state = usePlaylistStore.getState;
const song = { id: 'srv:4', title: 'Waves', source: 'server', uri: 'https://example.org/4' };
const legacy = [{ id: 'old', name: 'Archive', trackIds: ['dev:1'] }];

beforeEach(() => {
  db.clear();
  failWrite = false;
  usePlaylistStore.setState(usePlaylistStore.getInitialState(), true);
});

test('bulk add deduplicates offline aliases and deletion cleans all saved lists', async () => {
  const local = { id: 'dev:1', source: 'device', uri: 'file:///Waves.mp3' };
  const other = { ...song, id: 'srv:9', title: 'Sunrise' };
  await state().load();
  await state().createPlaylist('One', [song, song]);
  const id = state().playlists[0].id;
  await state().addTracksToPlaylist(id, [local, other, other], new Map([[song.id, local]]));
  expect(state().playlists[0].trackIds).toEqual([song.id, other.id]);
  await state().createPlaylist('Two', [other, local]);
  await state().removeDeletedTracks(new Set([other.id]));
  usePlaylistStore.setState(usePlaylistStore.getInitialState(), true);
  await state().load();
  expect(state().playlists.map((pl) => pl.trackIds)).toEqual([[local.id], [song.id]]);
  expect(state().tracks[other.id]).toBeUndefined();
});

test('imports old playlists once, including when the user later deletes them all', async () => {
  await state().load(legacy);
  expect(state().playlists).toEqual(legacy);
  await state().deletePlaylist('old');
  await state().load(legacy);
  expect(state().playlists).toEqual([]);
});

test('multiple playlists survive reloads and share a single song without duplicates', async () => {
  await state().load();
  expect(await state().createPlaylist('   ')).toBe(false);
  await state().createPlaylist(' Ambient ', song);
  await state().createPlaylist('Travel');
  const [travel, ambient] = state().playlists;
  expect(ambient.name).toBe('Ambient');
  await state().addTrackToPlaylist(travel.id, song);
  await state().addTrackToPlaylist(travel.id, song);
  expect(await state().renamePlaylist(travel.id, '   ')).toBe(false);
  await state().renamePlaylist(travel.id, ' Drive ');
  await state().removeTrackFromPlaylist(ambient.id, song.id);
  usePlaylistStore.setState(usePlaylistStore.getInitialState(), true);
  await state().load();
  expect(state().playlists.map(({ name, trackIds }) => [name, trackIds])).toEqual([
    ['Drive', [song.id]],
    ['Ambient', []],
  ]);
  expect(state().tracks[song.id]).toEqual(song);
  await state().deletePlaylist(travel.id);
  expect(state().tracks).toEqual({});
  expect(state().playlists[0].id).toBe(ambient.id);
});

test('failed migration and saves preserve the previous state for retry', async () => {
  failWrite = true;
  await state().load(legacy);
  expect(state().status).toBe('error');
  failWrite = false;
  await state().load();
  expect(state().playlists).toEqual(legacy);
  failWrite = true;
  expect(await state().renamePlaylist('old', 'Renamed')).toBe(false);
  expect(state().error).toBeTruthy();
  expect(state().playlists[0].name).toBe('Archive');
  failWrite = false;
  expect(await state().renamePlaylist('old', 'Renamed')).toBe(true);
  expect(state().error).toBeNull();
  await state().load(legacy);
  expect(state().playlists[0].name).toBe('Renamed');
});
