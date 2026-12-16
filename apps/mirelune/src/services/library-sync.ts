import { Platform } from 'react-native';

import { getMobileAuthClient } from '@/services/admin-auth';
import {
  applySyncResponseToState,
  buildSyncRequestPayload,
  isolateLocalDataForAccountSwitch,
  reconcileCatalogSyncIds,
  resolveTrackCanonicalIdentity,
  type PendingPlaylistRecord,
  type SyncRequestBody,
  type SyncResponsePayload,
  type SyncTrackContext,
} from '@/services/library-sync-logic';
import {
  registerLibrarySyncHandlers,
  runWithoutSyncHooksAsync,
  type LikeMutationEvent,
  type PlaylistMutationEvent,
} from '@/services/library-sync-bridge';
import { useAuthStore } from '@/store/useAuthStore';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { usePlaylistStore } from '@/store/playlist-store';
import { useSyncStore } from '@/store/useSyncStore';
import type { Track } from '@/types/music';

export type SyncReason = 'manual' | 'auth' | 'startup' | 'reconnect' | 'realtime' | 'resume' | 'mutation';

export interface SyncRunResult {
  ok: boolean;
  requiresAuth?: boolean;
  skipped?: boolean;
  message: string;
}

const SYNC_TIMEOUT_MS = 12000;
const MUTATION_FLUSH_DELAY_MS = 120;

let initialized = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let realtimeTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSync: Promise<SyncRunResult> | null = null;
let pendingRerunReason: SyncReason | null = null;
let lastAutoAuthSyncAt = 0;
let lastAutoAuthUserId: string | null = null;

function buildCurrentTrackMap(): Map<string, Track> {
  const lib = useLibraryStore.getState();
  const plState = usePlaylistStore.getState();
  const map = new Map<string, Track>();
  for (const t of lib.serverTracks) map.set(t.id, t);
  for (const t of lib.localTracks) map.set(t.id, t);
  for (const [id, t] of Object.entries(lib.favoriteTracks)) {
    if (!map.has(id)) map.set(id, t);
  }
  for (const [id, t] of Object.entries(plState.tracks)) {
    if (!map.has(id)) map.set(id, t);
  }
  return map;
}

function getTrackContext(): SyncTrackContext {
  const lib = useLibraryStore.getState();
  const sync = useSyncStore.getState();
  return {
    serverTracks: lib.serverTracks,
    localTracks: lib.localTracks,
    offlineCopies: lib.offlineCopies,
    offlineTracks: lib.offlineTracks,
    canonicalKeyByTrackId: sync.canonicalKeyByTrackId,
    serverUrl: lib.serverUrl,
  };
}

function buildManualSummary(opts: {
  likesTotal: number;
  playlistsTotal: number;
  likesUploaded: number;
  likesDownloaded: number;
  playlistsUploaded: number;
  playlistsDownloaded: number;
}): string {
  const base = `${opts.likesTotal} ${opts.likesTotal === 1 ? 'like' : 'likes'} · ${opts.playlistsTotal} ${opts.playlistsTotal === 1 ? 'playlist' : 'playlists'}`;
  const up = opts.likesUploaded + opts.playlistsUploaded;
  const down = opts.likesDownloaded + opts.playlistsDownloaded;
  if (up > 0 && down > 0) {
    return `Synced ${base} (+${up} up, +${down} down)`;
  }
  if (up > 0) {
    return `Saved ${base} to server`;
  }
  if (down > 0) {
    return `Updated ${base} from server`;
  }
  return `Up to date · ${base}`;
}

async function waitForStoresReady(): Promise<void> {
  const plStatus = usePlaylistStore.getState().status;
  if (plStatus === 'loading') {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        unsub();
        resolve();
      }, 3000);
      const unsub = usePlaylistStore.subscribe((state) => {
        if (state.status !== 'loading') {
          clearTimeout(timer);
          unsub();
          resolve();
        }
      });
    });
  }
}

async function postLibrarySync(
  adminBaseUrl: string,
  payload: SyncRequestBody,
): Promise<{ status: number; data: SyncResponsePayload | { ok: false; error?: string } | null }> {
  const cleanBase = adminBaseUrl.trim().replace(/\/+$/, '');
  const client = getMobileAuthClient(cleanBase);

  let cookieHeader = '';
  if (Platform.OS !== 'web') {
    const maybeClient = client as unknown as { getCookie?: () => Promise<string> };
    if (typeof maybeClient.getCookie === 'function') {
      cookieHeader = await maybeClient.getCookie().catch(() => '');
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SYNC_TIMEOUT_MS);

  try {
    const response = await fetch(`${cleanBase}/api/library/sync`, {
      method: 'POST',
      signal: controller.signal,
      credentials: Platform.OS === 'web' ? 'include' : 'omit',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'x-mirelune-client': 'mobile',
        ...(Platform.OS !== 'web' ? { 'expo-origin': 'mirelune://' } : {}),
        ...(cookieHeader ? { cookie: cookieHeader } : {}),
      },
      body: JSON.stringify(payload),
    });

    const data = (await response.json().catch(() => null)) as
      | SyncResponsePayload
      | { ok: false; error?: string }
      | null;
    return { status: response.status, data };
  } finally {
    clearTimeout(timeout);
  }
}

function recordLikeMutationOnDevice(event: LikeMutationEvent): void {
  const syncStore = useSyncStore.getState();
  const trackMap = buildCurrentTrackMap();
  const context = getTrackContext();

  for (const track of event.added) {
    const identity = resolveTrackCanonicalIdentity(track, trackMap, context);
    const knownTs = syncStore.likeKnownServerUpdatedAt[identity.canonicalKey] ?? 0;
    const ts = syncStore.getMonotonicTimestamp(knownTs);
    syncStore.upsertPendingLike({
      canonicalKey: identity.canonicalKey,
      clientTrackId: identity.clientTrackId,
      liked: true,
      likedAt: ts,
      updatedAt: ts,
      track: identity.snapshot,
    });
    syncStore.updateCanonicalKeyMap({ [track.id]: identity.canonicalKey });
  }

  if (event.added.length === 0 && event.addedIds?.length) {
    for (const rawId of event.addedIds) {
      const identity = resolveTrackCanonicalIdentity(rawId, trackMap, context);
      const knownTs = syncStore.likeKnownServerUpdatedAt[identity.canonicalKey] ?? 0;
      const ts = syncStore.getMonotonicTimestamp(knownTs);
      syncStore.upsertPendingLike({
        canonicalKey: identity.canonicalKey,
        clientTrackId: identity.clientTrackId,
        liked: true,
        likedAt: ts,
        updatedAt: ts,
        track: identity.snapshot,
      });
    }
  }

  for (const rem of event.removed) {
    const identity = resolveTrackCanonicalIdentity(rem.track ?? rem.id, trackMap, context);
    const knownTs = syncStore.likeKnownServerUpdatedAt[identity.canonicalKey] ?? 0;
    const ts = syncStore.getMonotonicTimestamp(knownTs);
    syncStore.upsertPendingLike({
      canonicalKey: identity.canonicalKey,
      clientTrackId: identity.clientTrackId,
      liked: false,
      likedAt: ts,
      updatedAt: ts,
      track: identity.snapshot,
    });
  }
}

function recordPlaylistMutationOnDevice(event: PlaylistMutationEvent): void {
  const syncStore = useSyncStore.getState();
  const trackMap = buildCurrentTrackMap();
  const context = getTrackContext();

  const ensureRecord = (
    prev: PendingPlaylistRecord | undefined,
    playlistId: string,
    ts: number,
  ): PendingPlaylistRecord => ({
    id: playlistId,
    name: prev?.name,
    description: prev?.description,
    createdAt: prev?.createdAt,
    updatedAt: ts,
    deleted: prev?.deleted,
    deletedAt: prev?.deletedAt,
    trackChanges: { ...(prev?.trackChanges ?? {}) },
  });

  if (event.kind === 'create') {
    const { playlist, tracks } = event;
    const localMap = new Map(trackMap);
    for (const t of tracks) localMap.set(t.id, t);

    syncStore.upsertPendingPlaylist(playlist.id, (prev, ts) => {
      const next = ensureRecord(prev, playlist.id, ts);
      next.name = playlist.name;
      next.description = playlist.description;
      next.createdAt = playlist.createdAt;
      next.deleted = false;
      next.deletedAt = null;
      const keyUpdates: Record<string, string> = {};
      playlist.trackIds.forEach((tid, index) => {
        const identity = resolveTrackCanonicalIdentity(tid, localMap, context);
        keyUpdates[tid] = identity.canonicalKey;
        next.trackChanges[identity.canonicalKey] = {
          canonicalKey: identity.canonicalKey,
          clientTrackId: identity.clientTrackId,
          present: true,
          position: index,
          addedAt: ts,
          updatedAt: ts,
          track: identity.snapshot,
        };
      });
      if (Object.keys(keyUpdates).length) syncStore.updateCanonicalKeyMap(keyUpdates);
      return next;
    });
    return;
  }

  if (event.kind === 'rename') {
    const { playlist } = event;
    syncStore.upsertPendingPlaylist(playlist.id, (prev, ts) => {
      const next = ensureRecord(prev, playlist.id, ts);
      next.name = playlist.name;
      next.createdAt = next.createdAt ?? playlist.createdAt;
      next.deleted = false;
      next.deletedAt = null;
      return next;
    });
    return;
  }

  if (event.kind === 'delete') {
    syncStore.upsertPendingPlaylist(event.playlistId, (prev, ts) => {
      const next = ensureRecord(prev, event.playlistId, ts);
      next.deleted = true;
      next.deletedAt = ts;
      return next;
    });
    return;
  }

  if (event.kind === 'addTracks') {
    const { playlist, added } = event;
    const localMap = new Map(trackMap);
    for (const t of added) localMap.set(t.id, t);

    syncStore.upsertPendingPlaylist(playlist.id, (prev, ts) => {
      const next = ensureRecord(prev, playlist.id, ts);
      next.name = prev?.name ?? playlist.name;
      next.createdAt = prev?.createdAt ?? playlist.createdAt;
      const basePos = Math.max(0, playlist.trackIds.length - added.length);
      const keyUpdates: Record<string, string> = {};
      added.forEach((track, idx) => {
        const identity = resolveTrackCanonicalIdentity(track, localMap, context);
        keyUpdates[track.id] = identity.canonicalKey;
        next.trackChanges[identity.canonicalKey] = {
          canonicalKey: identity.canonicalKey,
          clientTrackId: identity.clientTrackId,
          present: true,
          position: basePos + idx,
          addedAt: ts,
          updatedAt: ts,
          track: identity.snapshot,
        };
      });
      if (Object.keys(keyUpdates).length) syncStore.updateCanonicalKeyMap(keyUpdates);
      return next;
    });
    return;
  }

  if (event.kind === 'removeTrack') {
    const { playlist, removedIds, tracksSnapshot } = event;
    const localMap = new Map(trackMap);
    for (const [id, t] of Object.entries(tracksSnapshot)) {
      if (!localMap.has(id)) localMap.set(id, t);
    }

    syncStore.upsertPendingPlaylist(playlist.id, (prev, ts) => {
      const next = ensureRecord(prev, playlist.id, ts);
      next.name = prev?.name ?? playlist.name;
      next.createdAt = prev?.createdAt ?? playlist.createdAt;
      for (const remId of removedIds) {
        const identity = resolveTrackCanonicalIdentity(remId, localMap, context);
        next.trackChanges[identity.canonicalKey] = {
          canonicalKey: identity.canonicalKey,
          clientTrackId: identity.clientTrackId,
          present: false,
          position: 0,
          addedAt: ts,
          updatedAt: ts,
          track: identity.snapshot,
        };
      }
      return next;
    });
    return;
  }

  if (event.kind === 'bulkRemoveTracks') {
    const localMap = new Map(trackMap);
    for (const [id, t] of Object.entries(event.tracksSnapshot)) {
      if (!localMap.has(id)) localMap.set(id, t);
    }
    const playlistsById = new Map(
      usePlaylistStore.getState().playlists.map((pl) => [pl.id, pl]),
    );
    for (const playlistId of event.playlistIds) {
      const pl = playlistsById.get(playlistId);
      syncStore.upsertPendingPlaylist(playlistId, (prev, ts) => {
        const next = ensureRecord(prev, playlistId, ts);
        next.name = prev?.name ?? pl?.name;
        next.createdAt = prev?.createdAt ?? pl?.createdAt;
        for (const remId of event.removedIds) {
          const identity = resolveTrackCanonicalIdentity(remId, localMap, context);
          next.trackChanges[identity.canonicalKey] = {
            canonicalKey: identity.canonicalKey,
            clientTrackId: identity.clientTrackId,
            present: false,
            position: 0,
            addedAt: ts,
            updatedAt: ts,
            track: identity.snapshot,
          };
        }
        return next;
      });
    }
  }
}

function scheduleFlushIfAuthenticated(delayMs = MUTATION_FLUSH_DELAY_MS): void {
  // Explicitly check authentication: save to server only when signed in;
  // otherwise keep changes on device until user authenticates.
  const auth = useAuthStore.getState();
  if (!auth.user) return;

  if (flushTimer) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!useAuthStore.getState().user) return;
    void syncLibraryNow({ reason: 'mutation' });
  }, delayMs);
}

export function scheduleRealtimeUserSync(): void {
  if (!useAuthStore.getState().user) return;
  if (realtimeTimer) {
    clearTimeout(realtimeTimer);
  }
  realtimeTimer = setTimeout(() => {
    realtimeTimer = null;
    if (!useAuthStore.getState().user) return;
    void syncLibraryNow({ reason: 'realtime' });
  }, 300);
}

export async function reconcileSyncedCatalogTracks(): Promise<void> {
  const lib = useLibraryStore.getState();
  const pl = usePlaylistStore.getState();
  const sync = useSyncStore.getState();

  const result = reconcileCatalogSyncIds({
    favoriteIds: lib.favoriteIds,
    favoriteTracks: lib.favoriteTracks,
    playlists: pl.playlists,
    playlistTracks: pl.tracks,
    canonicalKeyByTrackId: sync.canonicalKeyByTrackId,
    localTracks: lib.localTracks,
    serverTracks: lib.serverTracks,
    serverUrl: lib.serverUrl,
  });

  if (!result.changed) return;

  await runWithoutSyncHooksAsync(async () => {
    useLibraryStore.getState().applySyncedFavorites(result.favoriteIds, result.favoriteTracks);
    sync.updateCanonicalKeyMap(result.canonicalKeyByTrackId);
    if (usePlaylistStore.getState().status === 'ready') {
      await usePlaylistStore
        .getState()
        .applySyncedPlaylists(result.playlists, result.playlistTracks);
    }
  });
}

export async function syncLibraryNow(opts?: {
  reason?: SyncReason;
}): Promise<SyncRunResult> {
  const reason: SyncReason = opts?.reason ?? 'manual';

  if (inFlightSync) {
    // Queue another pass when manual tap or a fresh mutation arrives while syncing.
    if (reason === 'manual' || reason === 'mutation' || reason === 'auth') {
      pendingRerunReason = reason;
    }
    return inFlightSync;
  }

  const runner = (async (): Promise<SyncRunResult> => {
    const syncStore = useSyncStore.getState();
    syncStore.setSyncing(true);
    if (reason === 'manual') {
      syncStore.setSyncError(null);
      syncStore.setManualNotice('Syncing likes and playlists...');
    }

    try {
      await waitForStoresReady();

      let auth = useAuthStore.getState();
      if (!auth.user && reason === 'manual') {
        await auth.refreshSession();
        auth = useAuthStore.getState();
      }

      if (!auth.user) {
        const msg = 'Sign in under Account to sync your likes and playlists across devices.';
        if (reason === 'manual') {
          syncStore.setManualNotice(msg);
          return { ok: false, requiresAuth: true, message: msg };
        }
        return { ok: false, skipped: true, requiresAuth: true, message: msg };
      }

      let adminUrl = auth.adminUrl;
      if (!adminUrl) {
        adminUrl = await auth.discoverAdminServer();
      }
      if (!adminUrl) {
        const msg =
          'Could not reach Mirelune server. Changes stay saved on your device until connected.';
        syncStore.setSyncError(reason === 'manual' ? msg : null);
        if (reason === 'manual') syncStore.setManualNotice(msg);
        return { ok: false, message: msg };
      }

      // If user clicked manual Sync and music server is connected without tracks loaded, fetch tracks
      if (
        reason === 'manual' &&
        useConnectionStore.getState().activeUrl &&
        useLibraryStore.getState().serverTracks.length === 0
      ) {
        await useLibraryStore.getState().syncServerTracks().catch(() => {});
      }

      const libBefore = useLibraryStore.getState();
      const plBefore = usePlaylistStore.getState();
      const syncBefore = useSyncStore.getState();

      // Protect against cross-user contamination if someone switched accounts on the same phone
      const switchIsolation = isolateLocalDataForAccountSwitch({
        previousOwnerUserId: syncBefore.ownerUserId,
        newUserId: auth.user.id,
        localFavoriteIds: libBefore.favoriteIds,
        localFavoriteTracks: libBefore.favoriteTracks,
        localPlaylists: plBefore.playlists,
        localPlaylistTracks: plBefore.tracks,
        syncedFavoriteKeys: syncBefore.syncedFavoriteKeys,
        syncedPlaylistIds: syncBefore.syncedPlaylistIds,
        canonicalKeyByTrackId: syncBefore.canonicalKeyByTrackId,
        trackContext: {
          serverTracks: libBefore.serverTracks,
          localTracks: libBefore.localTracks,
          offlineCopies: libBefore.offlineCopies,
          offlineTracks: libBefore.offlineTracks,
          serverUrl: libBefore.serverUrl,
        },
      });

      if (switchIsolation.switchedAccount) {
        await runWithoutSyncHooksAsync(async () => {
          useLibraryStore
            .getState()
            .applySyncedFavorites(switchIsolation.favoriteIds, switchIsolation.favoriteTracks);
          await usePlaylistStore
            .getState()
            .applySyncedPlaylists(switchIsolation.playlists, switchIsolation.playlistTracks);
        });
        syncStore.resetSyncedOwnershipForAccountSwitch(syncBefore.canonicalKeyByTrackId);
      }

      const libNow = useLibraryStore.getState();
      const plNow = usePlaylistStore.getState();
      const syncNow = useSyncStore.getState();

      const requestPayload = buildSyncRequestPayload({
        clientId: syncNow.clientId,
        mode:
          reason === 'manual' || reason === 'auth' || reason === 'startup' || !syncNow.lastSyncedAt
            ? 'full'
            : 'delta',
        lastSyncedAt: syncNow.lastSyncedAt,
        pendingLikes: syncNow.pendingLikes,
        pendingPlaylists: syncNow.pendingPlaylists,
        localFavoriteIds: libNow.favoriteIds,
        localFavoriteTracks: libNow.favoriteTracks,
        localPlaylists: plNow.playlists,
        localPlaylistTracks: plNow.tracks,
        syncedFavoriteKeys: syncNow.syncedFavoriteKeys,
        syncedPlaylistIds: syncNow.syncedPlaylistIds,
        currentUserId: auth.user.id,
        trackContext: {
          serverTracks: libNow.serverTracks,
          localTracks: libNow.localTracks,
          offlineCopies: libNow.offlineCopies,
          offlineTracks: libNow.offlineTracks,
          canonicalKeyByTrackId: syncNow.canonicalKeyByTrackId,
          serverUrl: libNow.serverUrl,
        },
      });

      const res = await postLibrarySync(adminUrl, requestPayload);

      if (res.status === 401 || res.status === 403) {
        const refreshedUser = await useAuthStore.getState().refreshSession();
        if (!refreshedUser) {
          const msg = 'Session expired. Sign in again to resume syncing.';
          syncStore.setSyncError(msg);
          if (reason === 'manual') syncStore.setManualNotice(msg);
          return { ok: false, requiresAuth: true, message: msg };
        }
        const retryRes = await postLibrarySync(adminUrl, requestPayload);
        if (retryRes.status !== 200 || !retryRes.data || !retryRes.data.ok) {
          const errMsg =
            (retryRes.data && 'error' in retryRes.data && retryRes.data.error) ||
            'Sync failed after session refresh.';
          syncStore.setSyncError(errMsg);
          if (reason === 'manual') syncStore.setManualNotice(errMsg);
          return { ok: false, message: errMsg };
        }
        return await commitServerResponse(retryRes.data, requestPayload, reason);
      }

      if (res.status < 200 || res.status >= 300 || !res.data || !res.data.ok) {
        const errMsg =
          (res.data && 'error' in res.data && res.data.error) ||
          `Server sync failed (HTTP ${res.status})`;
        syncStore.setSyncError(errMsg);
        if (reason === 'manual') syncStore.setManualNotice(errMsg);
        return { ok: false, message: errMsg };
      }

      return await commitServerResponse(res.data, requestPayload, reason);
    } catch (error) {
      const msg =
        error instanceof Error && error.name === 'AbortError'
          ? 'Sync timed out. Your device changes are safe and will retry automatically.'
          : error instanceof Error
            ? error.message
            : 'Unable to sync with Mirelune server right now.';
      useSyncStore.getState().setSyncError(reason === 'manual' ? msg : null);
      if (reason === 'manual') {
        useSyncStore.getState().setManualNotice(msg);
      }
      return { ok: false, message: msg };
    } finally {
      useSyncStore.getState().setSyncing(false);
    }
  })();

  inFlightSync = runner;
  try {
    return await runner;
  } finally {
    if (inFlightSync === runner) {
      inFlightSync = null;
      const nextReason = pendingRerunReason;
      pendingRerunReason = null;
      if (nextReason) {
        void syncLibraryNow({ reason: nextReason });
      }
    }
  }
}

async function commitServerResponse(
  response: SyncResponsePayload,
  sentRequest: SyncRequestBody,
  reason: SyncReason,
): Promise<SyncRunResult> {
  const libLatest = useLibraryStore.getState();
  const plLatest = usePlaylistStore.getState();
  const syncLatest = useSyncStore.getState();

  const merged = applySyncResponseToState({
    response,
    sentRequest,
    pendingLikes: syncLatest.pendingLikes,
    pendingPlaylists: syncLatest.pendingPlaylists,
    localFavoriteIds: libLatest.favoriteIds,
    localFavoriteTracks: libLatest.favoriteTracks,
    localPlaylists: plLatest.playlists,
    localPlaylistTracks: plLatest.tracks,
    canonicalKeyByTrackId: syncLatest.canonicalKeyByTrackId,
    trackContext: {
      serverTracks: libLatest.serverTracks,
      localTracks: libLatest.localTracks,
      offlineCopies: libLatest.offlineCopies,
      offlineTracks: libLatest.offlineTracks,
      serverUrl: libLatest.serverUrl,
    },
  });

  await runWithoutSyncHooksAsync(async () => {
    useLibraryStore.getState().applySyncedFavorites(merged.favoriteIds, merged.favoriteTracks);
    await usePlaylistStore.getState().applySyncedPlaylists(merged.playlists, merged.playlistTracks);
  });

  const likeKnownServerUpdatedAt: Record<string, number> = {};
  for (const like of response.likes) {
    likeKnownServerUpdatedAt[like.canonicalKey] = like.updatedAt;
  }
  const playlistKnownServerUpdatedAt: Record<string, number> = {};
  for (const pl of response.playlists) {
    playlistKnownServerUpdatedAt[pl.id] = pl.updatedAt;
  }

  const summary = buildManualSummary({
    likesTotal: response.likes.length,
    playlistsTotal: response.playlists.length,
    likesUploaded: response.stats.likesUploaded,
    likesDownloaded: merged.likesDownloaded,
    playlistsUploaded: response.stats.playlistsUploaded,
    playlistsDownloaded: merged.playlistsDownloaded,
  });

  useSyncStore.getState().commitSyncResult({
    ownerUserId: response.userId,
    serverNow: response.serverNow,
    syncedFavoriteKeys: merged.syncedFavoriteKeys,
    syncedPlaylistIds: merged.syncedPlaylistIds,
    canonicalKeyByTrackId: merged.canonicalKeyByTrackId,
    remainingPendingLikes: merged.remainingPendingLikes,
    remainingPendingPlaylists: merged.remainingPendingPlaylists,
    likeKnownServerUpdatedAt,
    playlistKnownServerUpdatedAt,
    stats: {
      likesTotal: response.likes.length,
      playlistsTotal: response.playlists.length,
      likesUploaded: response.stats.likesUploaded,
      likesDownloaded: merged.likesDownloaded,
      playlistsUploaded: response.stats.playlistsUploaded,
      playlistsDownloaded: merged.playlistsDownloaded,
      relinkedTracks: response.stats.relinkedTracks,
      at: Date.now(),
    },
    summary,
  });

  if (reason === 'manual') {
    useSyncStore.getState().setManualNotice(summary);
  }

  return { ok: true, message: summary };
}

export function initializeLibrarySync(): void {
  if (initialized) return;
  initialized = true;

  registerLibrarySyncHandlers({
    onLikeMutation: (event) => {
      recordLikeMutationOnDevice(event);
      scheduleFlushIfAuthenticated();
    },
    onPlaylistMutation: (event) => {
      recordPlaylistMutationOnDevice(event);
      scheduleFlushIfAuthenticated();
    },
    onAuthenticated: (userId) => {
      const syncState = useSyncStore.getState();
      const hasPending =
        Object.keys(syncState.pendingLikes).length > 0 ||
        Object.keys(syncState.pendingPlaylists).length > 0;
      const now = Date.now();
      if (
        !hasPending &&
        lastAutoAuthUserId === userId &&
        now - lastAutoAuthSyncAt < 4000
      ) {
        return;
      }
      lastAutoAuthUserId = userId;
      lastAutoAuthSyncAt = now;
      void syncLibraryNow({ reason: 'auth' });
    },
    onSignedOut: () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (realtimeTimer) {
        clearTimeout(realtimeTimer);
        realtimeTimer = null;
      }
      lastAutoAuthSyncAt = 0;
      lastAutoAuthUserId = null;
      useSyncStore.getState().setLastSignedOutAt(Date.now());
      useSyncStore.getState().setManualNotice(null);
      useSyncStore.getState().setSyncError(null);
    },
    onCatalogUpdated: () => {
      void reconcileSyncedCatalogTracks();
    },
    onRealtimeUpdate: (userId, senderClientId) => {
      const me = useAuthStore.getState().user;
      if (!me) return;
      if (userId && userId !== me.id) return;
      const myClientId = useSyncStore.getState().clientId;
      if (senderClientId && senderClientId === myClientId) return;
      scheduleRealtimeUserSync();
    },
  });
}
