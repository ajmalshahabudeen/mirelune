import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

const asyncDb = new Map();
const sqliteDb = new Map();
const secureDb = new Map();
let currentCookie = 'better-auth.session_token=user-a';

const memoryAsync = {
  async getItem(key) {
    return asyncDb.get(key) ?? null;
  },
  async setItem(key, value) {
    asyncDb.set(key, value);
  },
  async removeItem(key) {
    asyncDb.delete(key);
  },
};

const memorySqlite = {
  async getItem(key) {
    return sqliteDb.get(key) ?? null;
  },
  async setItem(key, value) {
    sqliteDb.set(key, value);
  },
};

mock.module('react-native', () => ({
  Platform: { OS: 'android', Version: 35 },
  PermissionsAndroid: {},
  AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) },
}));
mock.module('@react-native-async-storage/async-storage', () => ({ default: memoryAsync }));
mock.module('expo-sqlite/kv-store', () => ({ default: memorySqlite }));
mock.module('expo-secure-store', () => ({
  getItem: (k) => secureDb.get(k) ?? null,
  getItemAsync: async (k) => secureDb.get(k) ?? null,
  setItem: (k, v) => {
    secureDb.set(k, v);
  },
  setItemAsync: async (k, v) => {
    secureDb.set(k, v);
  },
}));
mock.module('expo-constants', () => ({ default: { expoConfig: { hostUri: '127.0.0.1:8081' } } }));
mock.module('expo-battery', () => ({ BatteryState: { UNKNOWN: 0 } }));
mock.module('expo-network', () => ({}));
mock.module('@react-native-community/netinfo', () => ({ default: {} }));
mock.module('expo', () => ({ requireOptionalNativeModule: () => null, isRunningInExpoGo: () => false }));
mock.module('expo-file-system', () => ({
  Directory: class {},
  Paths: { cache: 'file:///cache' },
  File: class {},
}));
mock.module('expo-media-library', () => ({
  Asset: class {},
  MediaType: { AUDIO: 'audio' },
  getPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ status: 'granted', granted: true, canAskAgain: true }),
  addListener: () => ({ remove() {} }),
}));
mock.module('../src/services/localScanner', () => ({
  requestLocalAudioPermission: async () => ({ granted: true, status: 'granted', canAskAgain: true }),
  getLocalAudioPermission: async () => ({ granted: true, status: 'granted', canAskAgain: true }),
  scanDeviceAudioInBackground: async () => [],
  subscribeToMediaLibraryChanges: () => () => {},
}));
mock.module('@better-auth/expo/client', () => ({
  expoClient: () => ({
    id: 'expo',
    getActions: () => ({
      getCookie: async () => currentCookie,
    }),
    fetchPlugins: [],
  }),
}));

const { useAuthStore } = await import('../src/store/useAuthStore');
const { useLibraryStore } = await import('../src/store/useLibraryStore');
const { usePlaylistStore } = await import('../src/store/playlist-store');
const { useSyncStore } = await import('../src/store/useSyncStore');
const { useConnectionStore } = await import('../src/store/useConnectionStore');
const {
  initializeLibrarySync,
  syncLibraryNow,
  reconcileSyncedCatalogTracks,
} = await import('../src/services/library-sync');
const { notifyUserAuthenticated, notifyUserSignedOut } = await import(
  '../src/services/library-sync-bridge'
);

const serverTrackA = {
  id: 'srv:10',
  serverTrackId: 10,
  source: 'server',
  title: 'Night Drive',
  artist: 'Mirelune',
  album: 'Synth',
  durationSeconds: 192,
  extension: '.mp3',
  uri: 'http://127.0.0.1:38468/api/tracks/10/stream',
  filePath: '/drives/d/Music/Night Drive.mp3',
  fileName: 'Night Drive.mp3',
};

const serverTrackB = {
  id: 'srv:25',
  serverTrackId: 25,
  source: 'server',
  title: 'Solar Echo',
  artist: 'Solis',
  album: 'Dawn',
  durationSeconds: 215,
  extension: '.flac',
  uri: 'http://127.0.0.1:38468/api/tracks/25/stream',
  filePath: '/drives/d/Music/Solar Echo.flac',
  fileName: 'Solar Echo.flac',
};

const deviceTrackLocal = {
  id: 'dev:501',
  assetId: '501',
  source: 'device',
  title: 'Rainy Window',
  artist: 'Field Notes',
  album: 'Local',
  durationSeconds: 148,
  extension: '.mp3',
  uri: 'file:///Music/Rainy Window.mp3',
  fileName: 'Rainy Window.mp3',
};

/** In-memory reference server backing `/api/library/sync` across simulated devices. */
function createSyncBackend() {
  const users = new Map();
  let syncCalls = 0;

  const ensureUser = (userId) => {
    if (!users.has(userId)) {
      users.set(userId, { likes: new Map(), playlists: new Map() });
    }
    return users.get(userId);
  };

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/api/health') {
        return Response.json({
          ok: true,
          service: 'mirelune-admin',
          port: Number(url.port),
          googleOAuthEnabled: false,
        });
      }
      if (url.pathname === '/api/library/sync' && req.method === 'POST') {
        syncCalls += 1;
        const userId = req.headers.get('cookie')?.includes('user-b') ? 'user-b' : 'user-a';
        const store = ensureUser(userId);
        const body = await req.json();
        const serverNow = Date.now();
        let likesUploaded = 0;
        let playlistsUploaded = 0;
        const remapPlaylistIds = {};

        for (const like of body.likes ?? []) {
          const existing = store.likes.get(like.canonicalKey);
          if (!existing || like.updatedAt > existing.updatedAt) {
            store.likes.set(like.canonicalKey, {
              canonicalKey: like.canonicalKey,
              clientTrackId: like.clientTrackId,
              serverTrackId: like.track?.serverTrackId ?? null,
              source: like.track?.source ?? 'server',
              title: like.track?.title ?? 'Untitled',
              artist: like.track?.artist ?? 'Unknown Artist',
              album: like.track?.album ?? 'Mirelune',
              albumArtist: null,
              genre: null,
              trackNumber: null,
              durationSeconds: like.track?.durationSeconds ?? null,
              extension: like.track?.extension ?? '',
              bitrate: null,
              sampleRate: null,
              sizeBytes: null,
              storageBackend: like.track?.storageBackend ?? null,
              driveKey: like.track?.driveKey ?? null,
              s3Bucket: null,
              s3Key: like.track?.s3Key ?? null,
              filePath: like.track?.filePath ?? null,
              fileName: like.track?.fileName ?? null,
              likedAt: like.likedAt ?? like.updatedAt,
              updatedAt: like.updatedAt,
              deletedAt: like.liked ? null : like.updatedAt,
            });
            likesUploaded += 1;
          }
        }

        for (const pl of body.playlists ?? []) {
          let target = store.playlists.get(pl.id);
          if (!target && !pl.deleted && pl.mergeByNameIfNew && pl.name) {
            for (const candidate of store.playlists.values()) {
              if (!candidate.deletedAt && candidate.name.toLowerCase() === pl.name.trim().toLowerCase()) {
                target = candidate;
                remapPlaylistIds[pl.id] = candidate.id;
                break;
              }
            }
          }
          if (!target) {
            target = {
              id: pl.id,
              name: pl.name || 'Untitled',
              description: pl.description ?? null,
              createdAt: pl.createdAt ?? pl.updatedAt,
              updatedAt: pl.updatedAt,
              deletedAt: pl.deleted ? pl.deletedAt ?? pl.updatedAt : null,
              items: new Map(),
            };
            store.playlists.set(target.id, target);
            playlistsUploaded += 1;
          } else if (pl.updatedAt > target.updatedAt) {
            target.name = pl.name ?? target.name;
            target.updatedAt = pl.updatedAt;
            target.deletedAt = pl.deleted ? pl.deletedAt ?? pl.updatedAt : null;
            playlistsUploaded += 1;
          }

          for (const ch of pl.trackChanges ?? []) {
            const existingItem = target.items.get(ch.canonicalKey);
            if (!existingItem || ch.updatedAt > existingItem.updatedAt) {
              target.items.set(ch.canonicalKey, {
                canonicalKey: ch.canonicalKey,
                clientTrackId: ch.clientTrackId,
                serverTrackId: ch.track?.serverTrackId ?? null,
                source: ch.track?.source ?? 'server',
                title: ch.track?.title ?? 'Untitled',
                artist: ch.track?.artist ?? 'Unknown Artist',
                album: ch.track?.album ?? 'Mirelune',
                albumArtist: null,
                genre: null,
                trackNumber: null,
                durationSeconds: ch.track?.durationSeconds ?? null,
                extension: ch.track?.extension ?? '',
                bitrate: null,
                sampleRate: null,
                sizeBytes: null,
                storageBackend: ch.track?.storageBackend ?? null,
                driveKey: ch.track?.driveKey ?? null,
                s3Bucket: null,
                s3Key: ch.track?.s3Key ?? null,
                filePath: ch.track?.filePath ?? null,
                fileName: ch.track?.fileName ?? null,
                position: ch.position ?? 0,
                addedAt: ch.addedAt ?? ch.updatedAt,
                updatedAt: ch.updatedAt,
                deletedAt: ch.present ? null : ch.updatedAt,
              });
              playlistsUploaded += 1;
            }
          }
        }

        const likes = [...store.likes.values()]
          .filter((row) => row.deletedAt === null)
          .sort((a, b) => b.likedAt - a.likedAt);

        const playlists = [...store.playlists.values()]
          .filter((pl) => pl.deletedAt === null)
          .sort((a, b) => b.updatedAt - a.updatedAt)
          .map((pl) => ({
            id: pl.id,
            name: pl.name,
            description: pl.description,
            createdAt: pl.createdAt,
            updatedAt: pl.updatedAt,
            items: [...pl.items.values()]
              .filter((it) => it.deletedAt === null)
              .sort((a, b) => a.position - b.position || a.addedAt - b.addedAt),
          }));

        return Response.json({
          ok: true,
          serverNow,
          userId,
          likes,
          playlists,
          remapPlaylistIds,
          stats: { likesUploaded, playlistsUploaded, relinkedTracks: 0 },
        });
      }
      return Response.json({ ok: false }, { status: 404 });
    },
  });

  return {
    url: server.url.origin,
    ensureUser,
    getSyncCalls: () => syncCalls,
    resetSyncCalls: () => {
      syncCalls = 0;
    },
    stop: () => server.stop(true),
  };
}

let activeBackend = null;

beforeEach(async () => {
  asyncDb.clear();
  sqliteDb.clear();
  secureDb.clear();
  currentCookie = 'better-auth.session_token=user-a';
  useConnectionStore.setState(useConnectionStore.getInitialState(), true);
  useLibraryStore.setState(useLibraryStore.getInitialState(), true);
  usePlaylistStore.setState(usePlaylistStore.getInitialState(), true);
  useSyncStore.setState(useSyncStore.getInitialState(), true);
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  await usePlaylistStore.getState().load();
  initializeLibrarySync();
  notifyUserSignedOut();
});

afterEach(() => {
  activeBackend?.stop();
  activeBackend = null;
});

test('unauthenticated likes and playlists stay on device only and auto-sync when signed in', async () => {
  activeBackend = createSyncBackend();
  const userState = activeBackend.ensureUser('user-a');
  // Pre-seed server with an existing favorite and identically named playlist from another device
  userState.likes.set('srv:25', {
    canonicalKey: 'srv:25',
    clientTrackId: 'srv:25',
    serverTrackId: 25,
    source: 'server',
    title: serverTrackB.title,
    artist: serverTrackB.artist,
    album: serverTrackB.album,
    albumArtist: null,
    genre: null,
    trackNumber: null,
    durationSeconds: serverTrackB.durationSeconds,
    extension: '.flac',
    bitrate: null,
    sampleRate: null,
    sizeBytes: null,
    storageBackend: 'local',
    driveKey: 'd',
    s3Bucket: null,
    s3Key: null,
    filePath: serverTrackB.filePath,
    fileName: serverTrackB.fileName,
    likedAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
  });
  userState.playlists.set('pl-server-road', {
    id: 'pl-server-road',
    name: 'Road Trip',
    description: null,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    items: new Map([
      [
        'srv:25',
        {
          canonicalKey: 'srv:25',
          clientTrackId: 'srv:25',
          serverTrackId: 25,
          source: 'server',
          title: serverTrackB.title,
          artist: serverTrackB.artist,
          album: serverTrackB.album,
          albumArtist: null,
          genre: null,
          trackNumber: null,
          durationSeconds: serverTrackB.durationSeconds,
          extension: '.flac',
          bitrate: null,
          sampleRate: null,
          sizeBytes: null,
          storageBackend: 'local',
          driveKey: 'd',
          s3Bucket: null,
          s3Key: null,
          filePath: serverTrackB.filePath,
          fileName: serverTrackB.fileName,
          position: 0,
          addedAt: 1000,
          updatedAt: 1000,
          deletedAt: null,
        },
      ],
    ]),
  });

  useConnectionStore.setState({ status: 'connected', activeUrl: 'http://127.0.0.1:38468' });
  useLibraryStore.setState({
    serverUrl: 'http://127.0.0.1:38468',
    serverTracks: [serverTrackA, serverTrackB],
    localTracks: [deviceTrackLocal],
    visibleDeviceIds: new Set([deviceTrackLocal.id]),
  });
  useAuthStore.setState({ adminUrl: activeBackend.url, user: null, status: 'unauthenticated' });

  // 1. Offline/Unauthenticated actions save locally without calling server
  useLibraryStore.getState().toggleFavorite(serverTrackA);
  useLibraryStore.getState().toggleFavorite(deviceTrackLocal);
  await usePlaylistStore.getState().createPlaylist('Road Trip', serverTrackA);

  await Bun.sleep(180);
  expect(activeBackend.getSyncCalls()).toBe(0);
  expect(useLibraryStore.getState().favoriteIds).toEqual([deviceTrackLocal.id, serverTrackA.id]);
  expect(Object.keys(useSyncStore.getState().pendingLikes).length).toBe(2);
  expect(Object.keys(useSyncStore.getState().pendingPlaylists).length).toBe(1);

  // 2. User authenticates -> sync pushes device changes & merges server items (and deduplicates 'Road Trip')
  useAuthStore.setState({
    user: { id: 'user-a', name: 'Alex Rivera', email: 'alex@example.com', username: 'alex' },
    status: 'authenticated',
  });
  notifyUserAuthenticated('user-a');
  await Bun.sleep(150);

  expect(activeBackend.getSyncCalls()).toBe(1);
  // Server likes merged (srv:10, meta:rainy window..., srv:25)
  expect(userState.likes.size).toBe(3);
  // 'Road Trip' merged into existing server playlist instead of creating duplicate
  expect(usePlaylistStore.getState().playlists).toHaveLength(1);
  expect(usePlaylistStore.getState().playlists[0].id).toBe('pl-server-road');
  expect(usePlaylistStore.getState().playlists[0].trackIds).toEqual([serverTrackB.id, serverTrackA.id]);
  expect(useLibraryStore.getState().favoriteIds).toContain(serverTrackB.id);
  expect(Object.keys(useSyncStore.getState().pendingLikes)).toEqual([]);
  expect(Object.keys(useSyncStore.getState().pendingPlaylists)).toEqual([]);
});

test('authenticated like and playlist actions persist to both device and server immediately, and sync to new devices', async () => {
  activeBackend = createSyncBackend();
  const userObj = { id: 'user-a', name: 'Alex Rivera', email: 'alex@example.com', username: 'alex' };

  useConnectionStore.setState({ status: 'connected', activeUrl: 'http://127.0.0.1:38468' });
  useLibraryStore.setState({
    serverUrl: 'http://127.0.0.1:38468',
    serverTracks: [serverTrackA, serverTrackB],
    localTracks: [deviceTrackLocal],
    visibleDeviceIds: new Set([deviceTrackLocal.id]),
  });
  useAuthStore.setState({ adminUrl: activeBackend.url, user: userObj, status: 'authenticated' });

  // Device 1: authenticated mutations automatically sync to server
  useLibraryStore.getState().toggleFavorite(serverTrackA);
  useLibraryStore.getState().toggleFavorite(deviceTrackLocal);
  await usePlaylistStore.getState().createPlaylist('Late Night', [serverTrackA, deviceTrackLocal]);
  const plId = usePlaylistStore.getState().playlists[0].id;
  await usePlaylistStore.getState().renamePlaylist(plId, 'Midnight Cruise');
  await usePlaylistStore.getState().addTrackToPlaylist(plId, serverTrackB);

  await Bun.sleep(260);
  expect(activeBackend.getSyncCalls()).toBeGreaterThanOrEqual(1);
  const serverStore = activeBackend.ensureUser('user-a');
  expect(serverStore.playlists.get(plId)?.name).toBe('Midnight Cruise');
  expect(serverStore.playlists.get(plId)?.items.size).toBe(3);

  // Device 2 (fresh device with empty local storage & initially empty localTracks scan)
  useLibraryStore.setState(useLibraryStore.getInitialState(), true);
  usePlaylistStore.setState(usePlaylistStore.getInitialState(), true);
  useSyncStore.setState(useSyncStore.getInitialState(), true);
  sqliteDb.clear();
  await usePlaylistStore.getState().load();

  useLibraryStore.setState({
    serverUrl: 'http://127.0.0.1:38468',
    serverTracks: [serverTrackA, serverTrackB],
  });
  useAuthStore.setState({ adminUrl: activeBackend.url, user: userObj, status: 'authenticated' });

  const syncRes = await syncLibraryNow({ reason: 'auth' });
  expect(syncRes.ok).toBe(true);

  // Server song resolved directly; Phone 1's device-only song preserved cleanly under sync: key until Phone 2 scans
  expect(useLibraryStore.getState().favoriteIds).toContain(serverTrackA.id);
  const syncLikeKey = useLibraryStore.getState().favoriteIds.find((id) => id.startsWith('sync:'));
  expect(syncLikeKey).toBeDefined();
  expect(usePlaylistStore.getState().playlists[0].name).toBe('Midnight Cruise');
  expect(usePlaylistStore.getState().playlists[0].trackIds).toHaveLength(3);

  // Phone 2 finishes local audio scan containing the same song with a DIFFERENT MediaStore asset id ('dev:999')
  const phone2LocalCopy = { ...deviceTrackLocal, id: 'dev:999', assetId: '999', uri: 'file:///Other/Rainy Window.mp3' };
  useLibraryStore.setState({
    localTracks: [phone2LocalCopy],
    visibleDeviceIds: new Set(['dev:999']),
  });
  await reconcileSyncedCatalogTracks();

  expect(useLibraryStore.getState().favoriteIds).toContain('dev:999');
  expect(useLibraryStore.getState().favoriteIds.some((id) => id.startsWith('sync:'))).toBe(false);
  expect(usePlaylistStore.getState().playlists[0].trackIds).toContain('dev:999');

  // Offline unlike & track removal tombstones propagate back to server cleanly
  useLibraryStore.getState().toggleFavorite(serverTrackA);
  await usePlaylistStore.getState().removeTrackFromPlaylist(plId, serverTrackB.id);
  await Bun.sleep(220);

  expect(serverStore.likes.get('srv:10')?.deletedAt).not.toBeNull();
  expect(serverStore.playlists.get(plId)?.items.get('srv:25')?.deletedAt).not.toBeNull();
});

test('account switching isolates previous user synced library while preserving un-synced local creations', async () => {
  activeBackend = createSyncBackend();
  const userAStore = activeBackend.ensureUser('user-a');
  const userBStore = activeBackend.ensureUser('user-b');
  userBStore.likes.set('srv:25', {
    canonicalKey: 'srv:25',
    clientTrackId: 'srv:25',
    serverTrackId: 25,
    source: 'server',
    title: serverTrackB.title,
    artist: serverTrackB.artist,
    album: serverTrackB.album,
    albumArtist: null,
    genre: null,
    trackNumber: null,
    durationSeconds: serverTrackB.durationSeconds,
    extension: '.flac',
    bitrate: null,
    sampleRate: null,
    sizeBytes: null,
    storageBackend: 'local',
    driveKey: 'd',
    s3Bucket: null,
    s3Key: null,
    filePath: serverTrackB.filePath,
    fileName: serverTrackB.fileName,
    likedAt: 2000,
    updatedAt: 2000,
    deletedAt: null,
  });

  useLibraryStore.setState({
    serverUrl: 'http://127.0.0.1:38468',
    serverTracks: [serverTrackA, serverTrackB],
    localTracks: [deviceTrackLocal],
    visibleDeviceIds: new Set([deviceTrackLocal.id]),
  });

  // Sync as user-a with serverTrackA
  useAuthStore.setState({
    adminUrl: activeBackend.url,
    user: { id: 'user-a', name: 'User A', email: 'a@example.com', username: 'usera' },
    status: 'authenticated',
  });
  useLibraryStore.getState().toggleFavorite(serverTrackA);
  await usePlaylistStore.getState().createPlaylist('User A Mix', serverTrackA);
  await Bun.sleep(220);
  expect(userAStore.playlists.size).toBe(1);

  // User A signs out, device adds local playlist while signed out, then switches to User B
  useAuthStore.setState({ user: null, status: 'unauthenticated' });
  notifyUserSignedOut();
  await usePlaylistStore.getState().createPlaylist('Local Guest List', deviceTrackLocal);

  currentCookie = 'better-auth.session_token=user-b';
  useAuthStore.setState({
    adminUrl: `${activeBackend.url}/`,
    user: { id: 'user-b', name: 'User B', email: 'b@example.com', username: 'userb' },
    status: 'authenticated',
  });

  const resB = await syncLibraryNow({ reason: 'auth' });
  expect(resB.ok).toBe(true);

  // User B gets User B's server like + unsynced local playlist, WITHOUT leaking User A's 'User A Mix' or User A's like!
  expect(useLibraryStore.getState().favoriteIds).toEqual([serverTrackB.id]);
  expect(usePlaylistStore.getState().playlists.map((p) => p.name)).toEqual(['Local Guest List']);
  expect(userBStore.playlists.size).toBe(1);
  expect([...userBStore.playlists.values()][0].name).toBe('Local Guest List');
  expect(userAStore.likes.has('srv:10')).toBe(true);
});
