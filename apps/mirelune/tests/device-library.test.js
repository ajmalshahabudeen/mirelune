import { expect, test } from 'bun:test';

import {
  deviceDurationSeconds,
  deviceFolder,
  indexDeviceTracks,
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
  const hidden = indexDeviceTracks(updated, disabled);
  expect(hidden.deviceFolders.find((folder) => !folder.enabled)?.count).toBe(3);
  expect(hidden.localTracks).toEqual(tracks.slice(2));
  const playlists = [{ trackIds: ['dev:1', 'srv:1', 'dev:3', 'dev:2'] }];
  expect(visiblePlaylists(playlists, { ...hidden, hiddenServerIds: {} })[0].trackIds).toEqual([
    'srv:1',
    'dev:3',
  ]);
  const restored = indexDeviceTracks(updated, []);
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: {} })).toEqual(playlists);
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: { 'srv:1': true } })).toEqual([
    { trackIds: ['dev:1', 'dev:3', 'dev:2'] },
  ]);
  expect(visiblePlaylists(playlists, { ...restored, hiddenServerIds: {} })).toEqual(playlists);
});
