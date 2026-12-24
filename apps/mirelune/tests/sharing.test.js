import { beforeEach, expect, mock, test } from 'bun:test';

import { normalizeIncomingSystemPath } from '../src/services/auth-navigation';
import {
  findSharedSong,
  sharedContentPath,
  sharedDownloadUrl,
  songLink,
  validSongParams,
} from '../src/services/song-links';

const song = {
  source: 'server',
  serverTrackId: 7,
  id: 'srv:7',
  uri: 'https://private.example/api/tracks/7/stream',
  fileName: 'private-name.flac',
  extension: '.flac',
  artist: 'An Artist',
  title: 'Soft + Loud & 眠り?',
  durationSeconds: 221.4,
  sizeBytes: 45678,
};
const local = {
  ...song,
  source: 'device',
  id: 'dev:42',
  artist: 'Device Audio',
  durationSeconds: 221.25,
  sizeBytes: null,
  uri: 'content://media/42',
};

test('shared links carry only lookup metadata and resolve device first across different IDs', () => {
  const link = songLink(song);
  expect(link).toStartWith('mirelune://song?');
  expect(link).not.toContain('private');
  const route = normalizeIncomingSystemPath({ path: link });
  expect(route).toStartWith('/song?');
  const params = Object.fromEntries(new URLSearchParams(route.split('?')[1]));
  expect(params.title).toBe(song.title);
  expect(findSharedSong(params, [local], [song])).toBe(local);
  const scanned = { ...local, title: local.title + ' [abcdefghijk]' };
  expect(findSharedSong(params, [scanned], [song])).toBe(scanned);
  const fromDevice = Object.fromEntries(new URL(songLink(scanned)).searchParams);
  expect(findSharedSong(fromDevice, [], [song])).toBe(song);
  expect(findSharedSong(params, [], [song])).toBe(song);
  expect(findSharedSong(params, [{ ...local, unavailable: true }], [song])).toBe(song);
  expect(findSharedSong(params, [{ ...local, durationSeconds: 230 }], [])).toBeUndefined();
  expect(findSharedSong(params, [], [{ ...song, artist: 'Another artist' }])).toBeUndefined();
  expect(validSongParams({ title: ['invalid'] })).toBe(false);
  expect(validSongParams({ title: 'title', ms: '-2' })).toBe(false);
  expect(sharedContentPath([{ shareType: 'text', value: link }], 1)).toBe(route);
  expect(sharedContentPath([{ shareType: 'url', value: link + '&cookie=secret' }], 2)).toBe(route);
});

test('share-in extracts one supported URL from captions without forwarding unrelated text', () => {
  const link = 'https://music.youtube.com/watch?v=abcdefghijk&list=PL123';
  const payload = { shareType: 'text', value: 'Look at this!\n(' + link + ').' };
  expect(sharedContentPath([payload], 4)).toBe(
    '/download?receipt=4&shared=' + encodeURIComponent(link),
  );
  expect(sharedDownloadUrl('https://example.org https://youtu.be/abcdefghijk')).toBe(
    'https://youtu.be/abcdefghijk',
  );
  expect(sharedDownloadUrl('https://www.youtube.com/playlist?list=PL123')).toBeTruthy();
  for (const value of [
    'file:///song',
    'https://youtube.com@evil.example/watch',
    'https://youtube.com.evil.example/watch',
    'hello',
    'https://youtu.be/' + 'x'.repeat(2048),
  ]) {
    expect(sharedContentPath([{ shareType: 'url', value }], 5)).toBe(
      '/download?receipt=5&shared=unsupported',
    );
  }
});

const calls = [];
let payloads = [];
let size;
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
mock.module('react-native', () => ({
  PermissionsAndroid: {
    PERMISSIONS: { WRITE_EXTERNAL_STORAGE: 'android.permission.WRITE_EXTERNAL_STORAGE' },
    RESULTS: { GRANTED: 'granted' },
    request: async () => { throw new Error('Sharing should not request storage permission'); },
  },
  Platform: { OS: 'android' },
  Share: { share: async (options) => calls.push(options) },
}));
mock.module('expo-sharing', () => ({
  getSharedPayloads: () => payloads,
  clearSharedPayloads: () => {
    payloads = [];
  },
  isAvailableAsync: async () => true,
  shareAsync: async (uri, options) => calls.push(['share', uri, options.mimeType]),
}));
mock.module('expo-file-system', () => ({
  Paths: { cache: 'file:///cache' },
  Directory: class {
    constructor(...parts) {
      this.uri = parts.join('/');
    }
    create() {}
    delete() {
      calls.push('removed');
    }
  },
  File: class {
    constructor(folder, name) {
      this.name = name;
      this.uri = name ? folder.uri + '/' + name : folder;
    }
    get size() {
      return size;
    }
    static async downloadFileAsync(uri) {
      calls.push(['download', uri]);
    }
    async copy() {
      calls.push(['copy', this.uri]);
    }
  },
}));
const { redirectSystemPath } = await import('../src/app/+native-intent');
const { shareSongFile, shareSongLink } = await import('../src/services/song-sharing');

beforeEach(() => {
  calls.length = 0;
  size = song.sizeBytes;
});

test('native share payload is consumed once and OAuth links keep their original sanitization', () => {
  payloads = [{ shareType: 'url', value: 'https://youtu.be/abcdefghijk' }];
  expect(redirectSystemPath({ path: 'mirelune://expo-sharing', initial: true })).toMatch(
    /^\/download\?receipt=\d+&shared=https%3A%2F%2Fyoutu.be%2Fabcdefghijk$/,
  );
  expect(payloads).toEqual([]);
  expect(redirectSystemPath({ path: 'mirelune://auth?cookie=secret&ok=1', initial: false })).toBe(
    '/auth?ok=1',
  );
});

test('server sharing stages a complete file, device sharing copies locally and links require neither', async () => {
  const { signal } = new AbortController();
  await shareSongFile(song, 'https://private.example', signal, () => {});
  expect(calls[0]).toEqual(['download', song.uri]);
  expect(calls[1][0]).toBe('share');
  expect(calls[1][1]).toMatch(/^file:\/\/\/cache\/song-shares\/\d+\/private-name.flac$/);
  expect(calls[1][2]).toBe('audio/flac');
  await shareSongFile(local, null, signal, () => {});
  expect(calls[2]).toEqual(['copy', local.uri]);
  expect(calls[3][0]).toBe('share');
  await shareSongLink(song);
  expect(calls[4].message).toBe(songLink(song));
});

test('incomplete, cancelled and stale server transfers never reach the share sheet', async () => {
  const controller = new AbortController();
  const share = (server) => shareSongFile(song, server, controller.signal, () => {});
  size = 10;
  await expect(share('https://private.example')).rejects.toThrow();
  await expect(share('https://different.example')).rejects.toThrow();
  size = song.sizeBytes;
  controller.abort();
  await expect(share('https://private.example')).rejects.toThrow();
  expect(calls.filter((v) => v === 'removed')).toHaveLength(3);
  expect(calls.some((v) => v[0] === 'share')).toBe(false);
});
