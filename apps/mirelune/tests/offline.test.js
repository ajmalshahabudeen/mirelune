import { beforeEach, expect, mock, test } from 'bun:test';

const files = new Map();
const persisted = new Map();
const writes = [];
let downloadedBytes;
let selectedFolder;
let scanned;
const storage = {
  async getItem(key) { return persisted.get(key) ?? null; },
  async setItem(key, value) { persisted.set(key, value); },
};
const native = {
  async save(source, name, folder) {
    const uri = (folder ?? 'content://media/downloads') + '/' + name;
    writes.push({ name, folder });
    files.set(uri, files.get(source));
    return { uri, name };
  },
  restore(uri) { return files.has(uri) ? uri : null; },
};
mock.module('expo', () => ({ requireOptionalNativeModule: () => native, isRunningInExpoGo: () => true }));
mock.module('expo-file-system', () => ({
  Directory: { pickDirectoryAsync: async () => {
    if (!selectedFolder) throw new Error('Picker cancelled');
    return { uri: selectedFolder };
  } },
  Paths: { cache: 'file:///cache' },
  File: class {
    constructor(base, file) { this.uri = base + '/' + file; }
    get exists() { return files.has(this.uri); }
    get size() { return files.get(this.uri); }
    delete() { files.delete(this.uri); }
    static async downloadFileAsync(url, file) { files.set(file.uri, downloadedBytes); }
  },
}));
mock.module('react-native', () => ({ PermissionsAndroid: {}, Platform: { OS: 'android', Version: 35 } }));
mock.module('expo-battery', () => ({ BatteryState: { UNKNOWN: 0 } }));
mock.module('expo-constants', () => ({ default: {} }));
mock.module('expo-network', () => ({}));
mock.module('@react-native-community/netinfo', () => ({ default: {} }));
mock.module('@react-native-async-storage/async-storage', () => ({ default: storage }));
mock.module('expo-sqlite/kv-store', () => ({ default: storage }));
mock.module('../src/services/localScanner', () => ({
  requestLocalAudioPermission: async () => ({ granted: true }),
  getLocalAudioPermission: async () => ({ granted: true }),
  scanDeviceAudioInBackground: async () => scanned,
}));

const { pickOfflineFolder } = await import('../src/services/offline-songs');
const { useSettingsStore: settings } = await import('../src/store/useSettingsStore');
const { useConnectionStore: connection } = await import('../src/store/useConnectionStore');
const { useLibraryStore: library, resolveLikedTracks } = await import('../src/store/useLibraryStore');
const song = {
  id: 'srv:42', serverTrackId: 42, source: 'server', fileName: 'Waves.mp3', extension: '.mp3',
  uri: 'https://server/api/tracks/42/stream', title: 'Waves', sizeBytes: 256, durationSeconds: 55,
};

beforeEach(() => {
  persisted.clear();
  files.clear();
  writes.length = 0;
  scanned = [];
  selectedFolder = null;
  downloadedBytes = 256;
  connection.getState().disconnect();
  library.setState(library.getInitialState(), true);
  settings.setState(settings.getInitialState(), true);
  connection.setState({ status: 'connected', activeUrl: 'https://server', checkServer: async () => {} });
  library.setState({ serverTracks: [song] });
});

test('an incomplete download leaves the song playable and retries publish only one copy', async () => {
  downloadedBytes = 23;
  await expect(library.getState().saveOffline(song)).rejects.toThrow();
  expect(files.size).toBe(0);
  expect(library.getState().localTracks).toEqual([]);
  expect(library.getState().savingOffline.size).toBe(0);
  downloadedBytes = 256;
  await Promise.all([library.getState().saveOffline(song), library.getState().saveOffline(song)]);
  expect(writes).toEqual([{ name: 'Waves.mp3', folder: null }]);
  expect(files.size).toBe(1);
  const copy = library.getState().localTracks[0];
  expect(copy.uri).toBe('content://media/downloads/Waves.mp3');
  connection.getState().disconnect();
  await library.persist.rehydrate();
  expect(library.getState().serverTracks).toEqual([]);
  expect(library.getState().localTracks[0].uri).toBe(copy.uri);
  files.clear();
  await library.getState().checkLocalPermissionAndScan();
  expect(library.getState().localTracks).toEqual([]);
});

test('only a confirmed folder persists, changing it leaves previous saves in place', async () => {
  selectedFolder = 'content://provider/tree/SD%3AMusic';
  const choice = await pickOfflineFolder();
  expect(settings.getState().offlineFolder).toBeNull();
  settings.getState().setOfflineFolder(choice);
  await settings.persist.rehydrate();
  selectedFolder = null;
  expect(await pickOfflineFolder()).toBeNull();
  await library.getState().saveOffline(song);
  expect(writes[0].folder).toBe(choice.token);
  settings.getState().setOfflineFolder(null);
  await library.getState().checkLocalPermissionAndScan();
  expect(library.getState().localTracks[0].uri.startsWith(choice.token)).toBe(true);
});

test('a matching asset is reused and a disconnected favorite can only play locally', async () => {
  const liked = () => {
    const s = library.getState();
    return resolveLikedTracks(s.favoriteIds, s.favoriteTracks, s.localTracks, s);
  };
  library.getState().toggleFavorite(song);
  connection.getState().disconnect();
  expect(liked()).toEqual([]);
  connection.setState({ status: 'connected', activeUrl: 'https://server' });
  scanned = [{ ...song, id: 'dev:456', source: 'device', assetId: '456',
    title: 'Other title', fileName: 'WAVES.flac', uri: 'file:///Music/WAVES.flac', durationSeconds: 54.8 }];
  await library.getState().checkLocalPermissionAndScan();
  await library.getState().saveOffline(song);
  expect(writes).toEqual([]);
  connection.getState().disconnect();
  expect(liked()).toEqual(scanned);
  library.getState().setSongFilters({ minimumSeconds: 60 });
  await library.persist.rehydrate();
  expect(liked()).toEqual([]);
  library.getState().setSongFilters({ hideShortSongs: false });
  expect(liked()).toEqual(scanned);
  library.getState().toggleFavorite(scanned[0]);
  expect(library.getState().favoriteIds).toEqual([]);
});

test('a failed health check hides cached songs and a healthy endpoint reconnects', async () => {
  let healthy = false;
  const api = Bun.serve({
    hostname: '127.0.0.1', port: 0,
    fetch: () => Response.json({ service: 'mirelune-fastapi', ok: healthy }, { status: healthy ? 200 : 503 }),
  });
  try {
    const url = api.url.origin;
    settings.getState().setPrivateServerUrl(url);
    connection.setState({ activeUrl: url, checkServer: connection.getInitialState().checkServer });
    library.setState({ serverTracks: [song] });
    await connection.getState().checkServer();
    expect(connection.getState().status).toBe('offline');
    expect(library.getState().serverTracks).toEqual([]);
    healthy = true;
    await connection.getState().checkServer();
    expect(library.getState().serverUrl).toBe(url);
  } finally {
    connection.getState().disconnect();
    api.stop(true);
  }
});
