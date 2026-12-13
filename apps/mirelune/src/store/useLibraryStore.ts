import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import {
  fetchAllServerTracks,
  fetchServerTracksPage,
  mapServerTrack,
} from '@/services/api';
import {
  getLocalAudioPermission,
  requestLocalAudioPermission,
  scanDeviceAudioInBackground,
} from '@/services/localScanner';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { LocalPermissionState, Track, UserPlaylist } from '@/types/music';

export interface LibraryState {
  serverTracks: Track[];
  serverTotal: number;
  serverFormats: string[];
  serverLoading: boolean;
  serverError: string | null;
  lastServerSyncAt: number | null;

  localTracks: Track[];
  localPermission: LocalPermissionState;
  localScanning: boolean;
  localScannedCount: number;
  localError: string | null;
  lastLocalScanAt: number | null;

  favoriteIds: string[];
  recentTrackIds: string[];
  playlists: UserPlaylist[];
  recentSearches: string[];

  checkLocalPermissionAndScan: (opts?: { force?: boolean }) => Promise<void>;
  requestLocalPermissionAndScan: () => Promise<LocalPermissionState>;
  syncServerTracks: () => Promise<void>;
  searchServerTracks: (query: string, opts?: { drive?: string; ext?: string }) => Promise<Track[]>;

  toggleFavorite: (trackId: string) => void;
  recordPlay: (trackId: string) => void;
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;

  createPlaylist: (name: string, initialTrackId?: string) => UserPlaylist;
  addTrackToPlaylist: (playlistId: string, trackId: string) => void;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => void;
  deletePlaylist: (playlistId: string) => void;
}

let inFlightLocalScan: Promise<void> | null = null;
let inFlightServerSync: Promise<void> | null = null;

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      serverTracks: [],
      serverTotal: 0,
      serverFormats: [],
      serverLoading: false,
      serverError: null,
      lastServerSyncAt: null,

      localTracks: [],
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
      recentTrackIds: [],
      playlists: [],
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
              localTracks: tracks,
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
        if (inFlightServerSync) return inFlightServerSync;

        const runner = (async () => {
          set({ serverLoading: true, serverError: null });
          try {
            const result = await fetchAllServerTracks(activeUrl, 2000);
            set({
              serverTracks: result.tracks,
              serverTotal: result.total,
              serverFormats: result.formats,
              serverLoading: false,
              lastServerSyncAt: Date.now(),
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

      toggleFavorite: (trackId) =>
        set((state) => {
          const exists = state.favoriteIds.includes(trackId);
          return {
            favoriteIds: exists
              ? state.favoriteIds.filter((id) => id !== trackId)
              : [trackId, ...state.favoriteIds],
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

      createPlaylist: (name, initialTrackId) => {
        const cleanName = name.trim() || 'Untitled Mix';
        const now = Date.now();
        const playlist: UserPlaylist = {
          id: `pl-${now}-${Math.random().toString(36).slice(2, 7)}`,
          name: cleanName,
          trackIds: initialTrackId ? [initialTrackId] : [],
          createdAt: now,
          updatedAt: now,
        };
        set((state) => ({ playlists: [playlist, ...state.playlists] }));
        return playlist;
      },

      addTrackToPlaylist: (playlistId, trackId) =>
        set((state) => ({
          playlists: state.playlists.map((pl) => {
            if (pl.id !== playlistId || pl.trackIds.includes(trackId)) return pl;
            return {
              ...pl,
              trackIds: [...pl.trackIds, trackId],
              updatedAt: Date.now(),
            };
          }),
        })),

      removeTrackFromPlaylist: (playlistId, trackId) =>
        set((state) => ({
          playlists: state.playlists.map((pl) => {
            if (pl.id !== playlistId) return pl;
            return {
              ...pl,
              trackIds: pl.trackIds.filter((id) => id !== trackId),
              updatedAt: Date.now(),
            };
          }),
        })),

      deletePlaylist: (playlistId) =>
        set((state) => ({
          playlists: state.playlists.filter((pl) => pl.id !== playlistId),
        })),
    }),
    {
      name: 'mirelune-library-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        localTracks: state.localTracks,
        lastLocalScanAt: state.lastLocalScanAt,
        favoriteIds: state.favoriteIds,
        recentTrackIds: state.recentTrackIds,
        playlists: state.playlists,
        recentSearches: state.recentSearches,
      }),
    },
  ),
);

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
