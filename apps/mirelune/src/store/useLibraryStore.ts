import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import {
  buildStreamUrl,
  fetchAllServerTracks,
  fetchServerTracksPage,
  mapServerTrack,
} from '@/services/api';
import {
  deviceDurationSeconds,
  indexDeviceTracks,
  visiblePlaylists,
} from '@/services/device-library';
import {
  getLocalAudioPermission,
  requestLocalAudioPermission,
  scanDeviceAudioInBackground,
} from '@/services/localScanner';
import { changedStorage } from '@/store/changed-storage';
import { usePlaylistStore } from '@/store/playlist-store';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { LocalPermissionState, Track, UserPlaylist } from '@/types/music';

export interface LibraryState extends ReturnType<typeof indexDeviceTracks> {
  serverTracks: Track[];
  hiddenServerIds: Record<string, boolean>;
  serverTotal: number;
  serverFormats: string[];
  serverLoading: boolean;
  serverError: string | null;
  lastServerSyncAt: number | null;

  setDeviceFolderEnabled: (path: string, enabled: boolean) => void;
  localPermission: LocalPermissionState;
  localScanning: boolean;
  localScannedCount: number;
  localError: string | null;
  lastLocalScanAt: number | null;

  favoriteIds: string[];
  favoriteTracks: Record<string, Track>;
  recentTrackIds: string[];
  /** Only retained until the old library snapshot has been imported into SQLite. */
  playlists?: UserPlaylist[];
  recentSearches: string[];

  checkLocalPermissionAndScan: (opts?: { force?: boolean }) => Promise<void>;
  requestLocalPermissionAndScan: () => Promise<LocalPermissionState>;
  syncServerTracks: () => Promise<void>;
  searchServerTracks: (query: string, opts?: { drive?: string; ext?: string }) => Promise<Track[]>;

  toggleFavorite: (trackOrId: Track | string) => void;
  recordPlay: (trackId: string) => void;
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;
}

let inFlightLocalScan: Promise<void> | null = null;
let inFlightServerSync: Promise<void> | null = null;
let refreshRequested = false;

type SavedLibrary = Pick<
  LibraryState,
  | 'localTracks'
  | 'lastLocalScanAt'
  | 'favoriteIds'
  | 'favoriteTracks'
  | 'recentTrackIds'
  | 'recentSearches'
  | 'playlists'
  | 'disabledDeviceFolders'
  | 'hiddenServerIds'
>;

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      serverTracks: [],
      hiddenServerIds: {},
      serverTotal: 0,
      serverFormats: [],
      serverLoading: false,
      serverError: null,
      lastServerSyncAt: null,

      ...indexDeviceTracks([], []),
      setDeviceFolderEnabled: (path, enabled) => {
        const { deviceTracks, disabledDeviceFolders } = get();
        const disabled = new Set(disabledDeviceFolders);
        if (enabled) disabled.delete(path);
        else disabled.add(path);
        set(indexDeviceTracks(deviceTracks, [...disabled]));
      },
      localPermission: {
        status: 'undetermined',
        granted: false,
        canAskAgain: true,
      },
      localScanning: false,
      localScannedCount: 0,
      localError: null,
      lastLocalScanAt: null,

      favoriteIds: [],
      favoriteTracks: {},
      recentTrackIds: [],
      recentSearches: [],

      checkLocalPermissionAndScan: async (opts) => {
        if (inFlightLocalScan && !opts?.force) {
          return inFlightLocalScan;
        }

        const runner = (async () => {
          const perm = await getLocalAudioPermission();
          set({ localPermission: perm });
          if (!perm.granted) {
            return;
          }
          set({ localScanning: true, localScannedCount: 0, localError: null });
          try {
            const lowPowerMode = useSystemStore.getState().lowPowerMode;
            const tracks = await scanDeviceAudioInBackground({
              lowPowerMode,
              onProgress: (count) => set({ localScannedCount: count }),
            });
            set({
              ...indexDeviceTracks(tracks, get().disabledDeviceFolders),
              localScanning: false,
              localScannedCount: tracks.length,
              lastLocalScanAt: Date.now(),
            });
          } catch (error) {
            set({
              localScanning: false,
              localError: error instanceof Error ? error.message : 'Device scan failed',
            });
          }
        })();

        inFlightLocalScan = runner;
        try {
          await runner;
        } finally {
          if (inFlightLocalScan === runner) {
            inFlightLocalScan = null;
          }
        }
      },

      requestLocalPermissionAndScan: async () => {
        const perm = await requestLocalAudioPermission();
        set({ localPermission: perm });
        if (perm.granted) {
          await get().checkLocalPermissionAndScan({ force: true });
        }
        return perm;
      },

      syncServerTracks: async () => {
        const activeUrl = useConnectionStore.getState().activeUrl;
        if (!activeUrl) return;
        if (inFlightServerSync) {
          // A folder change may have arrived while another page was loading.
          refreshRequested = true;
          return inFlightServerSync;
        }

        const runner = (async () => {
          set({ serverLoading: true, serverError: null });
          try {
            const result = await fetchAllServerTracks(activeUrl, 2000);
            if (useConnectionStore.getState().activeUrl !== activeUrl) {
              set({ serverLoading: false });
              return;
            }
            const hiddenServerIds = Object.fromEntries(result.hiddenIds.map((id) => [`srv:${id}`, true]));
            const liveById = new Map(result.tracks.map((t) => [t.id, t]));
            set((state) => {
              const refreshedFavs: Record<string, Track> = { ...state.favoriteTracks };
              for (const favId of state.favoriteIds) {
                const fresh = liveById.get(favId);
                if (fresh) {
                  refreshedFavs[favId] = fresh;
                }
              }
              return {
                serverTracks: result.tracks,
                hiddenServerIds,
                serverTotal: result.total,
                serverFormats: result.formats,
                favoriteTracks: refreshedFavs,
                serverLoading: false,
                lastServerSyncAt: Date.now(),
              };
            });
          } catch (error) {
            set({
              serverLoading: false,
              serverError: error instanceof Error ? error.message : 'Failed to fetch server tracks',
            });
          }
        })();

        inFlightServerSync = runner;
        try {
          await runner;
        } finally {
          if (inFlightServerSync === runner) {
            inFlightServerSync = null;
            if (refreshRequested) {
              refreshRequested = false;
              await get().syncServerTracks();
            }
          }
        }
      },

      searchServerTracks: async (query, opts) => {
        const activeUrl = useConnectionStore.getState().activeUrl;
        if (!activeUrl) return [];
        const page = await fetchServerTracksPage(activeUrl, {
          q: query.trim() || undefined,
          drive: opts?.drive,
          ext: opts?.ext,
          limit: 100,
          offset: 0,
        });
        return page.tracks.map((item) => mapServerTrack(item, activeUrl));
      },

      toggleFavorite: (trackOrId) =>
        set((state) => {
          const trackId = typeof trackOrId === 'string' ? trackOrId : trackOrId.id;
          const exists = state.favoriteIds.includes(trackId);
          const nextFavoriteTracks = { ...state.favoriteTracks };

          if (exists) {
            delete nextFavoriteTracks[trackId];
            return {
              favoriteIds: state.favoriteIds.filter((id) => id !== trackId),
              favoriteTracks: nextFavoriteTracks,
            };
          }

          const resolved =
            typeof trackOrId === 'object'
              ? trackOrId
              : (state.serverTracks.find((t) => t.id === trackId) ??
                state.localTracks.find((t) => t.id === trackId));

          if (resolved) {
            nextFavoriteTracks[trackId] = resolved;
          }

          return {
            favoriteIds: [trackId, ...state.favoriteIds],
            favoriteTracks: nextFavoriteTracks,
          };
        }),

      recordPlay: (trackId) =>
        set((state) => {
          const next = [trackId, ...state.recentTrackIds.filter((id) => id !== trackId)].slice(
            0,
            30,
          );
          return { recentTrackIds: next };
        }),

      addSearchHistory: (query) => {
        const clean = query.trim();
        if (!clean) return;
        set((state) => ({
          recentSearches: [clean, ...state.recentSearches.filter((q) => q !== clean)].slice(0, 10),
        }));
      },

      clearSearchHistory: () => set({ recentSearches: [] }),
    }),
    {
      name: 'mirelune-library-v1',
      storage: changedStorage<SavedLibrary>([
        'recentTrackIds',
        'recentSearches',
        'disabledDeviceFolders',
      ]),
      version: 1,
      migrate: (old) => {
        const saved = old as SavedLibrary;
        const correctDuration = (track: Track) =>
          track.source === 'device'
            ? { ...track, durationSeconds: deviceDurationSeconds(track.durationSeconds) }
            : track;
        return {
          ...saved,
          disabledDeviceFolders: [],
          localTracks: (saved.localTracks ?? []).map(correctDuration),
          favoriteTracks: Object.fromEntries(
            Object.entries(saved.favoriteTracks ?? {}).map(([id, track]) => [
              id,
              correctDuration(track),
            ]),
          ),
        };
      },
      merge: (persisted, state) => {
        const saved = persisted as SavedLibrary | undefined;
        if (!saved) return state;
        return {
          ...state,
          ...saved,
          ...indexDeviceTracks(saved.localTracks ?? [], saved.disabledDeviceFolders ?? []),
        };
      },
      partialize: (state) => ({
        hiddenServerIds: state.hiddenServerIds,
        localTracks: state.deviceTracks,
        disabledDeviceFolders: state.disabledDeviceFolders,
        lastLocalScanAt: state.lastLocalScanAt,
        favoriteIds: state.favoriteIds,
        favoriteTracks: state.favoriteTracks,
        recentTrackIds: state.recentTrackIds,
        playlists: usePlaylistStore.getState().status === 'ready' ? undefined : state.playlists,
        recentSearches: state.recentSearches,
      }),
      onRehydrateStorage: () => (state) => {
        void usePlaylistStore.getState().load(state?.playlists);
      },
    },
  ),
);

export function useVisiblePlaylists() {
  const playlists = usePlaylistStore((s) => s.playlists);
  const visibleDeviceIds = useLibraryStore((s) => s.visibleDeviceIds);
  const hiddenServerIds = useLibraryStore((s) => s.hiddenServerIds);
  return useMemo(
    () => visiblePlaylists(playlists, { visibleDeviceIds, hiddenServerIds }),
    [playlists, visibleDeviceIds, hiddenServerIds],
  );
}

export function mergeUnifiedTracks(localTracks: Track[], serverTracks: Track[]): Track[] {
  const seen = new Set<string>();
  const combined: Track[] = [];
  for (const track of serverTracks) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      combined.push(track);
    }
  }
  for (const track of localTracks) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      combined.push(track);
    }
  }
  return combined;
}

export function resolveLikedTracks(
  favoriteIds: string[],
  favoriteTracks: Record<string, Track>,
  allTracks: Track[],
  activeUrl: string | null,
  hiddenServerIds: Record<string, boolean>,
): Track[] {
  const liveById = new Map(allTracks.map((t) => [t.id, t]));
  const result: Track[] = [];
  const seen = new Set<string>();

  for (const id of favoriteIds) {
    if (seen.has(id) || hiddenServerIds[id]) continue;
    const live = liveById.get(id);
    if (live) {
      seen.add(id);
      result.push(live);
      continue;
    }
    const cached = favoriteTracks[id];
    // Only the live, filtered device index may supply local tracks.
    if (cached && cached.source !== 'device') {
      seen.add(id);
      if (cached.source === 'server' && cached.serverTrackId && activeUrl) {
        result.push({
          ...cached,
          uri: buildStreamUrl(activeUrl, cached.serverTrackId),
        });
      } else {
        result.push(cached);
      }
    }
  }

  return result;
}
