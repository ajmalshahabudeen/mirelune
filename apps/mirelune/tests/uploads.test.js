import { expect, test } from 'bun:test';
import { fetchAllServerTracks } from '../src/services/api';
import { mergeUnifiedTracks, preferDeviceTracks } from '../src/services/combined-tracks';
import {
  destinationPath,
  deviceSong,
  pickedSong,
  selectionSize,
  sendSelection,
  uploadDestinations,
} from '../src/services/song-uploads';

const device = {
  id: 'dev:1',
  uri: 'file:///Music/intro.wav',
  source: 'device',
  fileName: 'A - Intro.wav',
  title: 'Intro',
  artist: 'A',
  durationSeconds: 90.01,
};
const server = {
  id: 'srv:1',
  source: 'server',
  fileName: 'a - INTRO.wav',
  title: 'Intro (remastered)',
  durationSeconds: 89.98,
};

test('Server view includes uploads beyond the first 2,000 songs', async () => {
  const total = 2001;
  const api = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(request) {
      const query = new URL(request.url).searchParams;
      const offset = Number(query.get('offset'));
      const length = Math.min(Number(query.get('limit')), total - offset);
      const tracks = Array.from({ length }, (_, i) => ({
        id: offset + i + 1,
        file_name: `Song ${offset + i + 1}.wav`,
      }));
      return Response.json({ total, tracks });
    },
  });
  try {
    const result = await fetchAllServerTracks(api.url.origin);
    expect(result.tracks).toHaveLength(total);
    expect(result.tracks.at(-1).id).toBe('srv:2001');
  } finally {
    api.stop(true);
  }
});

test('combined lists prefer device files by name and duration without mutating server results', () => {
  const remote = [server, { ...server, id: 'srv:2', title: ' INTRO ', fileName: 'intro-new.mp3' }];
  expect(mergeUnifiedTracks([device], remote)).toEqual([device]);
  expect(preferDeviceTracks([...remote, device, server])).toEqual([device]);
  expect(mergeUnifiedTracks([], remote)).toEqual(remote);
  expect(preferDeviceTracks([device, { ...device, id: 'dev:2' }])).toHaveLength(2);
  expect(remote).toHaveLength(2);
});

test('different names or lengths and unknown durations keep their own rows', () => {
  for (const change of [
    { durationSeconds: 92 },
    { durationSeconds: null },
    { durationSeconds: 0 },
    { fileName: 'New.mp3', title: 'New' },
  ]) {
    expect(mergeUnifiedTracks([device], [{ ...server, ...change }])).toHaveLength(2);
  }
});

test('only usable destinations are offered and drive locations are readable', () => {
  const drive = {
    key: 'e',
    readable: true,
    writable: true,
    upload_path: '/drives/e/Mirelune Uploads',
  };
  const cloud = {
    key: 's3',
    readable: true,
    writable: true,
    kind: 's3_bucket',
    mount_path: 's3://music',
  };
  expect(
    uploadDestinations([
      drive,
      cloud,
      { ...drive, writable: false },
      { ...drive, upload_path: null },
    ]),
  ).toEqual([drive, cloud]);
  expect(destinationPath(drive)).toBe('E:/Mirelune Uploads');
  expect(destinationPath(cloud)).toBe('s3://music');
});

test('device and picker selections share a batch and only successful files leave the selection', async () => {
  const manual = pickedSong({ name: 'another.wav', uri: 'file:///another.wav', size: 120 });
  const selected = [
    deviceSong(device),
    manual,
    pickedSong({ name: 'last.wav', uri: 'file:///last.wav', size: 160 }),
  ];
  expect(selected[0].asset.name).toBe(device.fileName);
  expect(selectionSize(selected)).toBe(280);
  const calls = [];
  const { sent, errors } = await sendSelection(
    selected,
    async (song, report) => {
      calls.push(song.key);
      report(100);
      return song === manual ? 'Low space' : null;
    },
    () => {},
    new AbortController().signal,
  );
  expect(calls).toEqual(selected.map((s) => s.key));
  expect(selected.filter((s) => !sent.has(s.key))).toEqual([manual]);
  expect(errors).toHaveLength(1);
});

test('a network failure stops the batch and preserves unattempted files', async () => {
  const items = [deviceSong(device), pickedSong({ name: 'more.wav', uri: 'file:///more.wav' })];
  let calls = 0;
  const result = await sendSelection(
    items,
    async () => {
      calls++;
      throw new Error('Offline');
    },
    () => {},
    new AbortController().signal,
  );
  expect(calls).toBe(1);
  expect(result.sent.size).toBe(0);
  expect(result.errors).toEqual(['Offline']);
});
