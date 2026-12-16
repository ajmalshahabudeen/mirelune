import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type {
  PendingPlaylistRecord,
  PendingPlaylistTrackChange,
  SyncLikeMutation,
} from '@/services/library-sync-logic';

function createClientId(): string {
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface SyncStatsSummary {
  likesTotal: number;
  playlistsTotal: number;
  likesUploaded: number;
  likesDownloaded: number;
  playlistsUploaded: number;
  playlistsDownloaded: number;
  relinkedTracks: number;
  at: number;
}

export interface SyncStoreState {
  hasHydrated: boolean;
  clientId: string;
  ownerUserId: string | null;
  lastSignedOutAt: number | null;
  lastSyncedAt: number | null;
  serverClockOffsetMs: number;
  pendingLikes: Record<string, SyncLikeMutation>;
  pendingPlaylists: Record<string, PendingPlaylistRecord>;
  syncedFavoriteKeys: Record<string, string>;
  syncedPlaylistIds: string[];
  canonicalKeyByTrackId: Record<string, string>;
  likeKnownServerUpdatedAt: Record<string, number>;
  playlistKnownServerUpdatedAt: Record<string, number>;
  syncing: boolean;
  lastSyncSummary: string | null;
  lastSyncError: string | null;
  manualNotice: string | null;
  lastStats: SyncStatsSummary | null;

  setHasHydrated: (hydrated: boolean) => void;
  setSyncing: (syncing: boolean) => void;
  setLastSignedOutAt: (ts: number | null) => void;
  setManualNotice: (notice: string | null) => void;
  setSyncError: (error: string | null) => void;
  getMonotonicTimestamp: (knownServerTs?: number) => number;
  upsertPendingLike: (mutation: SyncLikeMutation) => void;
  upsertPendingPlaylist: (
    playlistId: string,
    updater: (prev: PendingPlaylistRecord | undefined, ts: number) => PendingPlaylistRecord,
    knownServerTs?: number,
  ) => void;
  commitSyncResult: (opts: {
    ownerUserId: string;
    serverNow: number;
    syncedFavoriteKeys: Record<string, string>;
    syncedPlaylistIds: string[];
    canonicalKeyByTrackId: Record<string, string>;
    remainingPendingLikes: Record<string, SyncLikeMutation>;
    remainingPendingPlaylists: Record<string, PendingPlaylistRecord>;
    likeKnownServerUpdatedAt: Record<string, number>;
    playlistKnownServerUpdatedAt: Record<string, number>;
    stats: SyncStatsSummary;
    summary: string;
  }) => void;
  resetSyncedOwnershipForAccountSwitch: (nextCanonicalKeyByTrackId: Record<string, string>) => void;
  updateCanonicalKeyMap: (updates: Record<string, string>) => void;
}

export const useSyncStore = create<SyncStoreState>()(
  persist(
    (set, get) => ({
      hasHydrated: false,
      clientId: createClientId(),
      ownerUserId: null,
      lastSignedOutAt: null,
      lastSyncedAt: null,
      serverClockOffsetMs: 0,
      pendingLikes: {},
      pendingPlaylists: {},
      syncedFavoriteKeys: {},
      syncedPlaylistIds: [],
      canonicalKeyByTrackId: {},
      likeKnownServerUpdatedAt: {},
      playlistKnownServerUpdatedAt: {},
      syncing: false,
      lastSyncSummary: null,
      lastSyncError: null,
      manualNotice: null,
      lastStats: null,

      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
      setSyncing: (syncing) => set({ syncing }),
      setLastSignedOutAt: (lastSignedOutAt) => set({ lastSignedOutAt }),
      setManualNotice: (manualNotice) => set({ manualNotice }),
      setSyncError: (lastSyncError) => set({ lastSyncError }),

      getMonotonicTimestamp: (knownServerTs = 0) => {
        const estimated = Date.now() + get().serverClockOffsetMs;
        return Math.max(estimated, knownServerTs + 1, 1);
      },

      upsertPendingLike: (mutation) =>
        set((state) => {
          const prev = state.pendingLikes[mutation.canonicalKey];
          const knownTs = state.likeKnownServerUpdatedAt[mutation.canonicalKey] ?? 0;
          const nextUpdatedAt = Math.max(
            mutation.updatedAt,
            (prev?.updatedAt ?? 0) + 1,
            knownTs + 1,
          );
          return {
            pendingLikes: {
              ...state.pendingLikes,
              [mutation.canonicalKey]: {
                ...mutation,
                updatedAt: nextUpdatedAt,
              },
            },
          };
        }),

      upsertPendingPlaylist: (playlistId, updater, knownServerTs) =>
        set((state) => {
          const prev = state.pendingPlaylists[playlistId];
          const serverTs = knownServerTs ?? state.playlistKnownServerUpdatedAt[playlistId] ?? 0;
          const ts = Math.max(
            Date.now() + state.serverClockOffsetMs,
            (prev?.updatedAt ?? 0) + 1,
            serverTs + 1,
          );
          const nextRecord = updater(prev, ts);
          return {
            pendingPlaylists: {
              ...state.pendingPlaylists,
              [playlistId]: nextRecord,
            },
          };
        }),

      commitSyncResult: (opts) =>
        set({
          ownerUserId: opts.ownerUserId,
          lastSyncedAt: opts.serverNow,
          serverClockOffsetMs: opts.serverNow - Date.now(),
          syncedFavoriteKeys: opts.syncedFavoriteKeys,
          syncedPlaylistIds: opts.syncedPlaylistIds,
          canonicalKeyByTrackId: opts.canonicalKeyByTrackId,
          pendingLikes: opts.remainingPendingLikes,
          pendingPlaylists: opts.remainingPendingPlaylists,
          likeKnownServerUpdatedAt: opts.likeKnownServerUpdatedAt,
          playlistKnownServerUpdatedAt: opts.playlistKnownServerUpdatedAt,
          lastStats: opts.stats,
          lastSyncSummary: opts.summary,
          lastSyncError: null,
        }),

      resetSyncedOwnershipForAccountSwitch: (nextCanonicalKeyByTrackId) =>
        set((state) => {
          const cutoff = state.lastSignedOutAt ?? 0;
          const keptLikes: Record<string, SyncLikeMutation> = {};
          for (const [k, v] of Object.entries(state.pendingLikes)) {
            if (v.updatedAt > cutoff) keptLikes[k] = v;
          }
          const keptPlaylists: Record<string, PendingPlaylistRecord> = {};
          for (const [k, v] of Object.entries(state.pendingPlaylists)) {
            if (v.updatedAt > cutoff) keptPlaylists[k] = v;
          }
          return {
            ownerUserId: null,
            lastSyncedAt: null,
            syncedFavoriteKeys: {},
            syncedPlaylistIds: [],
            pendingLikes: keptLikes,
            pendingPlaylists: keptPlaylists,
            canonicalKeyByTrackId: nextCanonicalKeyByTrackId,
            likeKnownServerUpdatedAt: {},
            playlistKnownServerUpdatedAt: {},
          };
        }),

      updateCanonicalKeyMap: (updates) =>
        set((state) => ({
          canonicalKeyByTrackId: {
            ...state.canonicalKeyByTrackId,
            ...updates,
          },
        })),
    }),
    {
      name: 'mirelune-sync-v1',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        clientId: state.clientId,
        ownerUserId: state.ownerUserId,
        lastSignedOutAt: state.lastSignedOutAt,
        lastSyncedAt: state.lastSyncedAt,
        serverClockOffsetMs: state.serverClockOffsetMs,
        pendingLikes: state.pendingLikes,
        pendingPlaylists: state.pendingPlaylists,
        syncedFavoriteKeys: state.syncedFavoriteKeys,
        syncedPlaylistIds: state.syncedPlaylistIds,
        canonicalKeyByTrackId: state.canonicalKeyByTrackId,
        likeKnownServerUpdatedAt: state.likeKnownServerUpdatedAt,
        playlistKnownServerUpdatedAt: state.playlistKnownServerUpdatedAt,
        lastSyncSummary: state.lastSyncSummary,
        lastStats: state.lastStats,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);

export type { PendingPlaylistRecord, PendingPlaylistTrackChange };
