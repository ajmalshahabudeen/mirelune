import { expect, test } from 'bun:test';

import {
  deviceDurationSeconds,
  deviceFolder,
  defaultSongFilters,
  indexDeviceTracks,
  isTrackVisible,
  passesSongFilters,
  visiblePlaylists,
} from '../src/services/device-library';

const tracks = [
  { id: 'dev:1', uri: 'file:///storage/emulated/0/My%20Music/Drive/first.mp3' },
  { id: 'dev:2', uri: 'file:///storage/emulated/0/My Music/Drive/second.mp3' },
  { id: 'dev:3', uri: 'file:///storage/SD/Drive/third.mp3' },
  { id: 'dev:4', uri: 'content://media/external/audio/media/42' },
];

test('scanner converts milliseconds once for short clips, songs and long recordings', () => {
  expect(deviceDurationSeconds(1250)).toBe(1.25);
  expect(deviceDurationSeconds(191234)).toBe(191.234);
  expect(deviceDurationSeconds(36000000)).toBe(36000);
  for (const value of [null, 0, -1, NaN, Infinity]) expect(deviceDurationSeconds(value)).toBeNull();
});

test('folder identity uses the decoded full directory, never the MediaStore asset identifier', () => {
  const { deviceFolders } = indexDeviceTracks(tracks, []);
  expect(deviceFolders).toHaveLength(3);
  expect(deviceFolders.find((folder) => folder.count === 2)?.path).toBe(
    '/storage/emulated/0/My Music/Drive',
  );
  expect(deviceFolder(tracks[3].uri)).toBe('other');
  expect(deviceFolder('content://provider/document/primary%3AMusic%2FRock%2Ftest.mp3')).toBe(
    'primary:Music/Rock',
  );
});

test('disabled folders survive a rescan, while membership is restored when re-enabled', () => {
  const disabled = [deviceFolder(tracks[0].uri)];
  const updated = [
    ...tracks,
    { id: 'dev:5', uri: 'file:///storage/emulated/0/My Music/Drive/new.mp3' },
  ];
  const hidden = { ...indexDeviceTracks(updated, disabled), serverUrl: 'http://server' };
  expect(hidden.deviceFolders.find((folder) => !folder.enabled)?.count).toBe(3);
  expect(hidden.localTracks).toEqual(tracks.slice(2));
  const playlists = [{ trackIds: ['dev:1', 'srv:1', 'dev:3', 'dev:2'] }];
  expect(visiblePlaylists(playlists, { ...hidden, hiddenServerIds: {} })[0].trackIds).toEqual([
    'srv:1',
    'dev:3',
  ]);
  const restored = { ...indexDeviceTracks(updated, []), serverUrl: 'http://server' };
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: {} })).toEqual(playlists);
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: { 'srv:1': true } })).toEqual([
    { trackIds: ['dev:1', 'dev:3', 'dev:2'] },
  ]);
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: {} })).toEqual(playlists);
});

test('WhatsApp, Opus and .nomedia filtering is reversible without rescanning', () => {
  const clips = [
    { uri: 'file:///Music/WhatsApp%20Audio/Received/clip.mp3' },
    { uri: 'file:///storage/Android/media/com.whatsapp.w4b/Media/test.ogg' },
    { fileName: 'AUD-20261201-WA0012.mp3' },
    { extension: '.OPUS' },
    { fileName: 'Voice.opus' },
    { hasNoMedia: true },
  ].map((item, i) => ({ ...tracks[0], id: 'dev:' + i, ...item }));
  const hidden = indexDeviceTracks(clips, []);
  expect(hidden.localTracks).toEqual([]);
  expect(indexDeviceTracks(hidden.deviceTracks, [], {
    ...defaultSongFilters, hideWhatsAppAudio: false,
  }).localTracks).toEqual(clips);
});

test('minimum duration excludes shorter known songs, independently of the other filter', () => {
  const song = (durationSeconds) => ({ ...tracks[0], durationSeconds });
  expect(passesSongFilters(song(19.99), defaultSongFilters)).toBe(false);
  for (const length of [20, 21, null, 0, NaN]) {
    expect(passesSongFilters(song(length), defaultSongFilters)).toBe(true);
  }
  expect(passesSongFilters(song(45), { ...defaultSongFilters, minimumSeconds: 46 })).toBe(false);
  expect(passesSongFilters(song(1), { ...defaultSongFilters, hideShortSongs: false })).toBe(true);
});

test('a saved song survives rescans and replaces playlist membership even offline', () => {
  const server = {
    id: 'srv:8', source: 'server', title: 'Waves', durationSeconds: 60,
    fileName: 'Waves.mp3', uri: 'http://server/api/tracks/8/stream',
  };
  const copy = {
    ...server, source: 'device', id: 'dev:offline:8', uri: 'content://media/downloads/8',
    scanUri: 'file:///storage/Download/Waves.mp3',
  };
  const scanned = { ...copy, uri: copy.scanUri, id: 'dev:42', assetId: '42' };
  const playlists = [{ trackIds: [server.id, 'srv:9', copy.id] }];
  const state = {
    ...indexDeviceTracks([scanned], [], defaultSongFilters, { [server.id]: copy }),
    hiddenServerIds: {}, serverUrl: 'http://server',
  };
  expect(state.localTracks).toHaveLength(1);
  expect(state.localTracks[0].id).toBe(copy.id);
  expect(isTrackVisible(server, state)).toBe(false);
  expect(isTrackVisible({ ...server, durationSeconds: null }, state)).toBe(false);
  expect(isTrackVisible({ ...server, id: 'srv:7', durationSeconds: 60.49 }, state)).toBe(false);
  expect(isTrackVisible({ ...server, id: 'srv:7', durationSeconds: 61 }, state)).toBe(true);
  expect(visiblePlaylists(playlists, state)).toEqual([{ trackIds: [copy.id, 'srv:9'] }]);
  state.serverUrl = null;
  expect(visiblePlaylists(playlists, state)).toEqual([{ trackIds: [copy.id] }]);
  expect(isTrackVisible({ ...server, id: 'srv:7', durationSeconds: 61 }, state)).toBe(false);
  expect(playlists[0].trackIds).toEqual(['srv:8', 'srv:9', copy.id]);
});
