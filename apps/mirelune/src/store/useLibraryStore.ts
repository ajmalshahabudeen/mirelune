import { useMemo } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';

import {
  buildStreamUrl,
  fetchAllServerTracks,
  fetchServerTracksPage,
  mapServerTrack,
} from '@/services/api';
import { deviceMatcher, mergeUnifiedTracks, preferDeviceTracks } from '@/services/combined-tracks';
import {
  deviceDurationSeconds,
  indexDeviceTracks,
  isTrackVisible,
  type SongFilters,
  type TrackVisibility,
  visiblePlaylists,
} from '@/services/device-library';
import { downloadOfflineSong, restoreOfflineTracks } from '@/services/offline-songs';
import {
  getLocalAudioPermission,
  requestLocalAudioPermission,
  scanDeviceAudioInBackground,
} from '@/services/localScanner';
import {
  notifyCatalogUpdated,
  notifyLikeMutation,
  type LikeMutationEvent,
} from '@/services/library-sync-bridge';
import { changedStorage } from '@/store/changed-storage';
import { usePlaylistStore } from '@/store/playlist-store';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';
import type { LocalPermissionState, Track, UserPlaylist } from '@/types/music';

export interface LibraryState extends ReturnType<typeof indexDeviceTracks> {
  serverUrl: string | null;
  serverTracks: Track[];
  hiddenServerIds: Record<string, boolean>;
  serverTotal: number;
  serverFormats: string[];
  serverLoading: boolean;
  serverError: string | null;
  lastServerSyncAt: number | null;

  setDeviceFolderEnabled: (path: string, enabled: boolean) => void;
  setSongFilters: (changes: Partial<SongFilters>) => void;
  savingOffline: Set<string>;
  saveOffline: (track: Track) => Promise<void>;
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
  likeTracks: (songs: Track[]) => void;
  applySyncedFavorites: (favoriteIds: string[], favoriteTracks: Record<string, Track>) => void;
  forgetDeleted: (songs: Track[]) => void;
  recordPlay: (trackId: string) => void;
  addSearchHistory: (query: string) => void;
  clearSearchHistory: () => void;
}

let inFlightLocalScan: Promise<void> | null = null;
let localScanRevision = 0;
let inFlightServerSync: Promise<void> | null = null;
let refreshRequested = false;
let deletionRevision = 0;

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
  | 'songFilters'
  | 'offlineTracks'
  | 'hiddenServerIds'
>;

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set, get) => ({
      serverUrl: useConnectionStore.getState().activeUrl,
      serverTracks: [],
      hiddenServerIds: {},
      serverTotal: 0,
      serverFormats: [],
      serverLoading: false,
      serverError: null,
      lastServerSyncAt: null,

      ...indexDeviceTracks([], []),
      setDeviceFolderEnabled: (path, enabled) => {
        const { deviceTracks, disabledDeviceFolders, songFilters, offlineTracks } = get();
        const disabled = new Set(disabledDeviceFolders);
        if (enabled) disabled.delete(path);
        else disabled.add(path);
        set(indexDeviceTracks(deviceTracks, [...disabled], songFilters, offlineTracks));
      },
      setSongFilters: (changes) => {
        const { deviceTracks, disabledDeviceFolders, songFilters, offlineTracks } = get();
        const filters = { ...songFilters, ...changes };
        if (!Number.isSafeInteger(filters.minimumSeconds) || filters.minimumSeconds < 1) return;
        set(indexDeviceTracks(deviceTracks, disabledDeviceFolders, filters, offlineTracks));
      },
      savingOffline: new Set(),
      saveOffline: async (track) => {
        const state = get();
        const url = state.serverUrl;
        if (!url || track.source !== 'server' || !track.serverTrackId ||
            !isTrackVisible(track, state) || state.savingOffline.has(track.id)) return;
        const stream = buildStreamUrl(url, track.serverTrackId);
        if (track.uri !== stream) throw new Error('The server has changed. Reopen the song.');
        set({ savingOffline: new Set(state.savingOffline).add(track.id) });
        try {
          const existing = deviceMatcher(state.localTracks)(track);
          const copy = existing ?? await downloadOfflineSong(
            track, stream, useSettingsStore.getState().offlineFolder,
          );
          const { deviceTracks, disabledDeviceFolders, songFilters, offlineTracks } = get();
          set(indexDeviceTracks(deviceTracks, disabledDeviceFolders, songFilters, {
            ...offlineTracks, [track.id]: copy,
          }));
        } catch {
          if (get().serverUrl === url) void useConnectionStore.getState().checkServer();
          throw new Error('Could not save this song. Check the save folder, free space and connection, then retry.');
        } finally {
          const savingOffline = new Set(get().savingOffline);
          savingOffline.delete(track.id);
          set({ savingOffline });
        }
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

        const revision = ++localScanRevision;
        const runner = (async () => {
          const perm = await getLocalAudioPermission();
          if (revision !== localScanRevision) return;
          set({ localPermission: perm });
          if (!perm.granted) {
            const { deviceTracks, disabledDeviceFolders, songFilters, offlineTracks } = get();
            if (Object.keys(offlineTracks).length) {
              set(indexDeviceTracks(deviceTracks, disabledDeviceFolders, songFilters, restoreOfflineTracks(offlineTracks)));
            }
            return;
          }
          set({ localScanning: true, localScannedCount: 0, localError: null });
          try {
            const lowPowerMode = useSystemStore.getState().lowPowerMode;
            const tracks = await scanDeviceAudioInBackground({
              lowPowerMode,
              onProgress: (count) => set({ localScannedCount: count }),
            });
            if (revision !== localScanRevision) return;
            const { disabledDeviceFolders, songFilters, offlineTracks } = get();
            set({
              ...indexDeviceTracks(tracks, disabledDeviceFolders, songFilters, restoreOfflineTracks(offlineTracks)),
              localScanning: false,
              localScannedCount: tracks.length,
              lastLocalScanAt: Date.now(),
            });
            notifyCatalogUpdated();
          } catch (error) {
            if (revision !== localScanRevision) return;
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
        const revision = deletionRevision;
        const activeUrl = get().serverUrl;
        if (!activeUrl) return;
        if (inFlightServerSync) {
          // A folder change may have arrived while another page was loading.
          refreshRequested = true;
          return inFlightServerSync;
        }

        const runner = (async () => {
          set({ serverLoading: true, serverError: null });
          try {
            const result = await fetchAllServerTracks(activeUrl);
            if (get().serverUrl !== activeUrl || revision !== deletionRevision) {
              if (revision !== deletionRevision) refreshRequested = true;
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
            notifyCatalogUpdated();
          } catch (error) {
            if (get().serverUrl === activeUrl) void useConnectionStore.getState().checkServer();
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
        const activeUrl = get().serverUrl;
        if (!activeUrl) return [];
        const page = await fetchServerTracksPage(activeUrl, {
          q: query.trim() || undefined,
          drive: opts?.drive,
          ext: opts?.ext,
          limit: 100,
          offset: 0,
        }).catch((error) => {
          if (get().serverUrl === activeUrl) void useConnectionStore.getState().checkServer();
          throw error;
        });
        if (get().serverUrl !== activeUrl) return [];
        return page.tracks.map((item) => mapServerTrack(item, activeUrl));
      },

      likeTracks: (songs) => {
        const addedTracks: Track[] = [];
        set((state) => {
          const liked = new Set(state.favoriteIds.map((id) => state.offlineCopies.get(id)?.id ?? id));
          const added: string[] = [];
          const favoriteTracks = { ...state.favoriteTracks };
          for (const song of songs) {
            if (liked.has(song.id) || !isTrackVisible(song, state)) continue;
            liked.add(song.id);
            added.push(song.id);
            favoriteTracks[song.id] = song;
            addedTracks.push(song);
          }
          if (!added.length) return state;
          return { favoriteIds: [...added, ...state.favoriteIds], favoriteTracks };
        });
        if (addedTracks.length) {
          notifyLikeMutation({ added: addedTracks, removed: [] });
        }
      },

      applySyncedFavorites: (favoriteIds, favoriteTracks) =>
        set({ favoriteIds, favoriteTracks }),

      forgetDeleted: (songs) => {
        const removedServerLikes: { id: string; track?: Track }[] = [];
        set((state) => {
          const ids = new Set(songs.map((track) => track.id));
          const removedFiles = new Set(songs.map((track) => track.scanUri ?? track.uri));
          const offlineTracks = { ...state.offlineTracks };
          const hiddenServerIds = { ...state.hiddenServerIds };
          const favoriteTracks = { ...state.favoriteTracks };
          for (const track of songs) {
            if (track.source === 'server') {
              hiddenServerIds[track.id] = true;
              if (state.favoriteIds.includes(track.id)) {
                removedServerLikes.push({
                  id: track.id,
                  track: state.favoriteTracks[track.id] ?? track,
                });
              }
            }
            delete favoriteTracks[track.id];
          }
          for (const [key, copy] of Object.entries(offlineTracks)) {
            if (ids.has(copy.id)) delete offlineTracks[key];
          }
          deletionRevision++;
          const deviceTracks = state.deviceTracks.filter((t) => !ids.has(t.id) && !removedFiles.has(t.uri));
          const serverTracks = state.serverTracks.filter((t) => !ids.has(t.id));
          return {
            ...indexDeviceTracks(deviceTracks, state.disabledDeviceFolders, state.songFilters, offlineTracks),
            hiddenServerIds, favoriteTracks,
            favoriteIds: state.favoriteIds.filter((id) => !ids.has(id)),
            recentTrackIds: state.recentTrackIds.filter((id) => !ids.has(id)),
            serverTracks,
            serverTotal: Math.max(0, state.serverTotal - (state.serverTracks.length - serverTracks.length)),
          };
        });
        if (removedServerLikes.length) {
          notifyLikeMutation({ added: [], removed: removedServerLikes });
        }
      },

      toggleFavorite: (trackOrId) => {
        let mutEvent: LikeMutationEvent | null = null;
        set((state) => {
          const trackId = typeof trackOrId === 'string' ? trackOrId : trackOrId.id;
          const matchingIds = state.favoriteIds.filter(
            (id) => id === trackId || state.offlineCopies.get(id)?.id === trackId,
          );
          const nextFavoriteTracks = { ...state.favoriteTracks };

          if (matchingIds.length) {
            const removed: { id: string; track?: Track }[] = [];
            for (const id of matchingIds) {
              removed.push({
                id,
                track:
                  state.favoriteTracks[id] ??
                  (typeof trackOrId === 'object' ? trackOrId : undefined),
              });
              delete nextFavoriteTracks[id];
            }
            mutEvent = { added: [], removed };
            return {
              favoriteIds: state.favoriteIds.filter((id) => !matchingIds.includes(id)),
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

          mutEvent = {
            added: resolved ? [resolved] : [],
            addedIds: [trackId],
            removed: [],
          };

          return {
            favoriteIds: [trackId, ...state.favoriteIds],
            favoriteTracks: nextFavoriteTracks,
          };
        });
        if (mutEvent) {
          notifyLikeMutation(mutEvent);
        }
      },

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
        'songFilters',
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
          ...indexDeviceTracks(
            saved.localTracks ?? [],
            saved.disabledDeviceFolders ?? [],
            saved.songFilters,
            restoreOfflineTracks(saved.offlineTracks ?? {}),
          ),
        };
      },
      partialize: (state) => ({
        hiddenServerIds: state.hiddenServerIds,
        localTracks: state.cachedDeviceTracks,
        offlineTracks: state.offlineTracks,
        songFilters: state.songFilters,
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

// Keep the playback guard and all views in sync even before React re-renders.
useConnectionStore.subscribe(({ activeUrl }, previous) => {
  if (activeUrl === previous.activeUrl) return;
  useLibraryStore.setState({
    serverUrl: activeUrl, serverTracks: [], serverTotal: 0, serverFormats: [],
    serverError: null, serverLoading: false, lastServerSyncAt: null,
  });
});

export function useTrackVisibility(): TrackVisibility {
  return useLibraryStore(useShallow((s) => ({
    serverUrl: s.serverUrl,
    visibleDeviceIds: s.visibleDeviceIds,
    hiddenServerIds: s.hiddenServerIds,
    songFilters: s.songFilters,
    offlineCopies: s.offlineCopies,
    matchOffline: s.matchOffline,
  })));
}

export function useVisiblePlaylists() {
  const playlists = usePlaylistStore((s) => s.playlists);
  const tracks = usePlaylistStore((s) => s.tracks);
  const visibility = useTrackVisibility();
  return useMemo(
    () => visiblePlaylists(playlists, visibility, tracks),
    [playlists, tracks, visibility],
  );
}

export function useIsFavorite(track?: Track | null) {
  return useLibraryStore((s) => !!track && s.favoriteIds.some(
    (id) => id === track.id || s.offlineCopies.get(id)?.id === track.id,
  ));
}

export function useCatalog() {
  const raw = useLibraryStore((s) => s.serverTracks);
  const localTracks = useLibraryStore((s) => s.localTracks);
  const favoriteIds = useLibraryStore((s) => s.favoriteIds);
  const favoriteTracks = useLibraryStore((s) => s.favoriteTracks);
  const visibility = useTrackVisibility();
  const serverTracks = useMemo(
    () => raw.filter((track) => isTrackVisible(track, visibility)),
    [raw, visibility],
  );
  const allTracks = useMemo(
    () => mergeUnifiedTracks(localTracks, serverTracks),
    [localTracks, serverTracks],
  );
  const likedTracks = useMemo(
    () => resolveLikedTracks(favoriteIds, favoriteTracks, allTracks, visibility),
    [favoriteIds, favoriteTracks, allTracks, visibility],
  );
  return { localTracks, serverTracks, allTracks, likedTracks, visibility };
}

export function resolveLikedTracks(
  favoriteIds: string[],
  favoriteTracks: Record<string, Track>,
  allTracks: Track[],
  visibility: TrackVisibility,
): Track[] {
  const liveById = new Map(allTracks.map((t) => [t.id, t]));
  const result: Track[] = [];

  for (const id of favoriteIds) {
    const live = visibility.offlineCopies.get(id) ?? liveById.get(id);
    if (live) {
      result.push(live);
      continue;
    }
    const cached = favoriteTracks[id];
    if (visibility.serverUrl && cached?.source === 'server' && cached.serverTrackId &&
        isTrackVisible(cached, visibility)) {
      result.push({ ...cached, uri: buildStreamUrl(visibility.serverUrl, cached.serverTrackId) });
    }
  }

  return preferDeviceTracks(result);
}
