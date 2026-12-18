import { expect, test } from 'bun:test';
import { deviceMatcher } from '../src/services/combined-tracks';
import { indexDeviceTracks } from '../src/services/device-library';
import {
  buildPlaylistDuplicateSummary,
  createDuplicateChecker,
  duplicateLocationLabel,
  resolveDownloadHistoryTrack,
} from '../src/services/download-duplicates';
import {
  analyzeMusic,
  applyDownloadProgress,
  downloadHistory,
  queueMusic,
} from '../src/services/music-downloads';

test('analysis does not enqueue, and confirmation only sends selected preview IDs', async () => {
  const requests = [];
  const api = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      requests.push([path, request.method === 'GET' ? null : await request.json()]);
      if (path.endsWith('analyze')) {
        return Response.json({ preview_id: 'example', songs: [{ id: 'one' }, { id: 'two' }] });
      }
      return Response.json({ jobs: [{ id: 'download' }], more: false });
    },
  });
  try {
    const server = api.url.origin;
    const { signal } = new AbortController();
    const link = 'https://music.youtube.com/playlist?list=PLexample';
    const preview = await analyzeMusic(server, '  ' + link, signal);
    expect(requests).toEqual([['/api/downloads/analyze', { url: link }]]);
    await queueMusic(server, preview, new Set(['two', 'unrelated']));
    expect(requests[1]).toEqual(['/api/downloads', { preview_id: 'example', video_ids: ['two'] }]);
    const data = await downloadHistory(server, 50, signal);
    expect(data.jobs[0].id).toBe('download');
  } finally {
    api.stop(true);
  }
});

test('late or malformed progress cannot replace a saved or more recent job', () => {
  const start = {
    jobs: [
      { id: 'a', progress: 0, status: 'queued' },
      { id: 'b', progress: 100, status: 'completed', finished_at: 'today' },
    ],
  };
  const progress = { id: 'a', status: 'downloading', progress: 40 };
  const next = applyDownloadProgress(start, progress);
  expect(start.jobs[0].progress).toBe(0);
  expect(next.jobs[0].progress).toBe(40);
  expect(applyDownloadProgress(next, { ...progress, progress: 5 })).toEqual(next);
  expect(applyDownloadProgress(next, { ...progress, id: 'b' })).toEqual(next);
  expect(applyDownloadProgress(next, { ...progress, progress: NaN })).toEqual(next);
});

test('duplicate checker matches title and duration across device, server, and both', () => {
  const deviceTracks = [
    {
      id: 'dev:1',
      source: 'device',
      title: 'Night Drive',
      artist: 'Lune',
      album: 'Device',
      durationSeconds: 200.8,
      extension: '.mp3',
      uri: 'file:///Music/Lune - Night Drive.mp3',
      fileName: 'Lune - Night Drive.mp3',
    },
    {
      id: 'dev:2',
      source: 'device',
      title: 'Shared Echo',
      artist: 'Echoes',
      album: 'Device',
      durationSeconds: 150.2,
      extension: '.m4a',
      uri: 'file:///Music/Shared Echo.m4a',
      fileName: 'Shared Echo.m4a',
    },
  ];
  const serverTracks = [
    {
      id: 'srv:10',
      serverTrackId: 10,
      source: 'server',
      title: 'Starlight',
      artist: 'Nova',
      album: 'Server',
      durationSeconds: 241.3,
      extension: '.m4a',
      uri: 'http://127.0.0.1:38468/api/tracks/10/stream',
      fileName: 'Starlight [dQw4w9WgXcQ].m4a',
    },
    {
      id: 'srv:11',
      serverTrackId: 11,
      source: 'server',
      title: 'Shared Echo (Official Audio)',
      artist: 'Echoes',
      album: 'Server',
      durationSeconds: 150.0,
      extension: '.m4a',
      uri: 'http://127.0.0.1:38468/api/tracks/11/stream',
      fileName: 'Shared Echo [12345678901].m4a',
    },
  ];

  const check = createDuplicateChecker(deviceTracks, serverTracks);

  // Device-only match with YouTube upload tag and small encoding difference
  const devMatch = check({
    id: 'vidDev12345',
    title: '  night   drive (Official Music Video) ',
    artist: 'Lune - Topic',
    duration: 200,
  });
  expect(devMatch?.location).toBe('device');
  expect(devMatch?.deviceTrack?.id).toBe('dev:1');
  expect(duplicateLocationLabel(devMatch.location)).toBe('On device');

  // Server-only match via Artist - Title and tolerance <= 1.5s
  const srvMatch = check({
    id: 'vidSrv12345',
    title: 'Nova - Starlight (Lyrics)',
    artist: 'Nova',
    duration: 240,
  });
  expect(srvMatch?.location).toBe('server');
  expect(srvMatch?.serverTrack?.id).toBe('srv:10');
  expect(duplicateLocationLabel(srvMatch.location)).toBe('On server');

  // Match on both device and server
  const bothMatch = check({
    id: 'vidBoth1234',
    title: 'Shared Echo',
    artist: 'Echoes',
    duration: 150,
  });
  expect(bothMatch?.location).toBe('both');
  expect(duplicateLocationLabel(bothMatch.location)).toBe('On device & server');

  // Duration outside tolerance must NOT match as duplicate
  expect(
    check({
      id: 'vidDiffLen1',
      title: 'Night Drive',
      artist: 'Lune',
      duration: 203,
    }),
  ).toBeNull();

  // Unknown duration falls back only to exact [videoId] in fileName, never title alone
  expect(
    check({
      id: 'vidUnknown1',
      title: 'Night Drive',
      artist: 'Lune',
      duration: null,
    }),
  ).toBeNull();
  expect(
    check({
      id: 'dQw4w9WgXcQ',
      title: 'Any Title',
      artist: null,
      duration: null,
    })?.location,
  ).toBe('server');

  const songs = [
    { id: 'vidDev12345', title: 'Night Drive', artist: 'Lune', duration: 200 },
    { id: 'vidBoth1234', title: 'Shared Echo', artist: 'Echoes', duration: 150 },
    { id: 'vidNew12345', title: 'Fresh Horizon', artist: 'Sky', duration: 190 },
  ];
  const byId = new Map(songs.flatMap((s) => {
    const match = check(s);
    return match ? [[s.id, match]] : [];
  }));
  const summary = buildPlaylistDuplicateSummary(songs, byId);
  expect(summary.duplicateSongs.map((s) => s.id)).toEqual(['vidDev12345', 'vidBoth1234']);
  expect(summary.newSongs.map((s) => s.id)).toEqual(['vidNew12345']);
  expect(summary.deviceCount).toBe(2);
  expect(summary.serverCount).toBe(1);
});

test('download history track resolution prefers device copy, handles provisional and deleted tracks', () => {
  const serverUrl = 'http://127.0.0.1:38468';
  const liveServer = {
    id: 'srv:20',
    serverTrackId: 20,
    source: 'server',
    title: 'Horizon',
    artist: 'Mirelune',
    album: 'Drive C',
    durationSeconds: 180,
    extension: '.m4a',
    uri: `${serverUrl}/api/tracks/20/stream`,
    fileName: 'Horizon.m4a',
  };
  const offlineServer = {
    id: 'srv:21',
    serverTrackId: 21,
    source: 'server',
    title: 'Offline Ready',
    artist: 'Artist',
    album: 'Drive C',
    durationSeconds: 210,
    extension: '.m4a',
    uri: `${serverUrl}/api/tracks/21/stream`,
    fileName: 'Offline Ready.m4a',
  };
  const deviceCopy = {
    ...offlineServer,
    id: 'dev:500',
    source: 'device',
    uri: 'file:///Music/Offline Ready.m4a',
  };
  const indexed = indexDeviceTracks([deviceCopy], []);
  const visibility = {
    ...indexed,
    serverUrl,
    hiddenServerIds: { 'srv:99': true },
  };
  const serverTracksById = new Map([
    [20, liveServer],
    [21, offlineServer],
  ]);
  const matchDeviceTrack = deviceMatcher(indexed.localTracks);

  // Non-completed jobs cannot be selected
  expect(
    resolveDownloadHistoryTrack(
      { id: 'j1', title: 'Downloading', artist: null, destination: 'c', status: 'downloading', progress: 50, error: null, finished_at: null, track_id: null },
      { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: true },
    ),
  ).toBeNull();

  // Live server track resolves directly
  expect(
    resolveDownloadHistoryTrack(
      { id: 'j2', title: 'Horizon', artist: 'Mirelune', destination: 'c', status: 'completed', progress: 100, error: null, finished_at: '2026-12-18T00:00:00Z', track_id: 20 },
      { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: true },
    ),
  ).toEqual(liveServer);

  // Matching device copy is preferred for liking & playlist saving
  expect(
    resolveDownloadHistoryTrack(
      { id: 'j3', title: 'Offline Ready', artist: 'Artist', destination: 'c', status: 'completed', progress: 100, error: null, finished_at: '2026-12-18T00:00:00Z', track_id: 21 },
      { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: true },
    ),
  ).toEqual(deviceCopy);

  // Hidden / deleted server track is excluded
  expect(
    resolveDownloadHistoryTrack(
      { id: 'j4', title: 'Deleted', artist: null, destination: 'c', status: 'completed', progress: 100, error: null, finished_at: '2026-12-18T00:00:00Z', track_id: 99 },
      { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: false },
    ),
  ).toBeNull();

  // Unsynced recent completion creates provisional track until sync finishes, then returns null if missing
  const provisional = resolveDownloadHistoryTrack(
    { id: 'j5', title: 'Just Finished', artist: 'YT', destination: 's3', status: 'completed', progress: 100, error: null, finished_at: '2026-12-18T00:00:00Z', track_id: 55 },
    { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: false },
  );
  expect(provisional?.id).toBe('srv:55');
  expect(provisional?.storageBackend).toBe('s3');
  expect(
    resolveDownloadHistoryTrack(
      { id: 'j5', title: 'Just Finished', artist: 'YT', destination: 's3', status: 'completed', progress: 100, error: null, finished_at: '2026-12-18T00:00:00Z', track_id: 55 },
      { serverUrl, serverTracksById, matchDeviceTrack, visibility, serverSyncChecked: true },
    ),
  ).toBeNull();
});
