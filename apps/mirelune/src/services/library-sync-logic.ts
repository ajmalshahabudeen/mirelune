import { deviceMatcher } from '@/services/combined-tracks';
import type { Track, UserPlaylist } from '@/types/music';

export interface SyncTrackSnapshot {
  canonicalKey: string;
  clientTrackId: string;
  serverTrackId?: number | null;
  source: 'server' | 'device';
  title: string;
  artist?: string | null;
  album?: string | null;
  albumArtist?: string | null;
  genre?: string | null;
  trackNumber?: number | null;
  durationSeconds?: number | null;
  extension?: string | null;
  bitrate?: number | null;
  sampleRate?: number | null;
  sizeBytes?: number | null;
  storageBackend?: 'local' | 's3' | null;
  driveKey?: string | null;
  s3Bucket?: string | null;
  s3Key?: string | null;
  filePath?: string | null;
  fileName?: string | null;
}

export interface SyncLikeMutation {
  canonicalKey: string;
  clientTrackId: string;
  liked: boolean;
  likedAt: number;
  updatedAt: number;
  track?: SyncTrackSnapshot;
}

export interface SyncPlaylistTrackMutation {
  canonicalKey: string;
  clientTrackId: string;
  present: boolean;
  position: number;
  addedAt: number;
  updatedAt: number;
  track?: SyncTrackSnapshot;
}

export interface SyncPlaylistMutation {
  id: string;
  name?: string;
  description?: string | null;
  createdAt?: number;
  updatedAt: number;
  deleted?: boolean;
  deletedAt?: number | null;
  mergeByNameIfNew?: boolean;
  trackChanges: SyncPlaylistTrackMutation[];
  orderedCanonicalKeys?: string[];
}

export interface SyncRequestBody {
  clientId?: string;
  mode?: 'delta' | 'full';
  lastSyncedAt?: number | null;
  likes: SyncLikeMutation[];
  playlists: SyncPlaylistMutation[];
}

export interface RemoteSyncedTrack extends SyncTrackSnapshot {
  serverTrackId: number | null;
  artist: string;
  album: string;
  albumArtist: string | null;
  genre: string | null;
  trackNumber: number | null;
  durationSeconds: number | null;
  extension: string;
  bitrate: number | null;
  sampleRate: number | null;
  sizeBytes: number | null;
  storageBackend: 'local' | 's3' | null;
  driveKey: string | null;
  s3Bucket: string | null;
  s3Key: string | null;
  filePath: string | null;
  fileName: string | null;
}

export interface RemoteSyncedLike extends RemoteSyncedTrack {
  likedAt: number;
  updatedAt: number;
}

export interface RemoteSyncedPlaylistTrack extends RemoteSyncedTrack {
  position: number;
  addedAt: number;
  updatedAt: number;
}

export interface RemoteSyncedPlaylist {
  id: string;
  name: string;
  description: string | null;
  createdAt: number;
  updatedAt: number;
  items: RemoteSyncedPlaylistTrack[];
}

export interface SyncResponsePayload {
  ok: true;
  serverNow: number;
  userId: string;
  likes: RemoteSyncedLike[];
  playlists: RemoteSyncedPlaylist[];
  remapPlaylistIds?: Record<string, string>;
  stats: {
    likesUploaded: number;
    playlistsUploaded: number;
    relinkedTracks: number;
  };
}

export interface SyncTrackContext {
  serverTracks: Track[];
  localTracks: Track[];
  offlineCopies: Map<string, Track>;
  offlineTracks: Record<string, Track>;
  canonicalKeyByTrackId: Record<string, string>;
  serverUrl: string | null;
}

export function normalizeSyncText(value?: string | null): string {
  if (!value) return '';
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function stripSyncExtension(fileName?: string | null): string {
  if (!fileName) return '';
  return normalizeSyncText(fileName.replace(/\.[^./\\]+$/, ''));
}

export function normalizeSyncPath(filePath?: string | null): string {
  if (!filePath) return '';
  return filePath.trim().replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
}

function buildStreamUri(baseUrl: string, serverTrackId: number): string {
  return `${baseUrl.replace(/\/+$/, '')}/api/tracks/${serverTrackId}/stream`;
}

function candidateNames(title?: string | null, fileName?: string | null): string[] {
  const names = new Set<string>();
  const t = normalizeSyncText(title);
  if (t && t !== 'untitled') names.add(t);
  const f = stripSyncExtension(fileName);
  if (f) names.add(f);
  return [...names];
}

function durationsClose(a?: number | null, b?: number | null, toleranceSec = 1.0): boolean {
  if (!a || !b || !Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    return false;
  }
  return Math.abs(a - b) <= toleranceSec;
}

export function buildReverseOfflineMap(
  offlineCopies: Map<string, Track>,
  offlineTracks: Record<string, Track>,
): Map<string, string> {
  const reverse = new Map<string, string>();
  for (const [srvId, copy] of offlineCopies.entries()) {
    reverse.set(copy.id, srvId);
  }
  for (const [srvId, copy] of Object.entries(offlineTracks)) {
    if (!reverse.has(copy.id)) {
      reverse.set(copy.id, srvId);
    }
  }
  return reverse;
}

export function computeDeviceMetaKey(track: {
  id: string;
  title?: string | null;
  fileName?: string | null;
  artist?: string | null;
  durationSeconds?: number | null;
}): string {
  const sigName = normalizeSyncText(track.title) || stripSyncExtension(track.fileName) || track.id;
  const rawArtist = normalizeSyncText(track.artist);
  const artistNorm = rawArtist === 'unknown artist' ? '' : rawArtist;
  const durBucket =
    track.durationSeconds && Number.isFinite(track.durationSeconds) && track.durationSeconds > 0
      ? String(Math.round(track.durationSeconds))
      : 'na';
  return `meta:${sigName}|${artistNorm}|${durBucket}`;
}

export interface CanonicalTrackIdentity {
  canonicalKey: string;
  clientTrackId: string;
  serverTrackId: number | null;
  snapshot?: SyncTrackSnapshot;
}

export function resolveTrackCanonicalIdentity(
  trackOrId: Track | string,
  trackMap: Map<string, Track>,
  context: Pick<
    SyncTrackContext,
    'serverTracks' | 'offlineCopies' | 'offlineTracks' | 'canonicalKeyByTrackId'
  >,
): CanonicalTrackIdentity {
  const rawId = typeof trackOrId === 'string' ? trackOrId : trackOrId.id;
  const track = typeof trackOrId === 'object' ? trackOrId : trackMap.get(rawId);
  const reverseOffline = buildReverseOfflineMap(context.offlineCopies, context.offlineTracks);

  // Check if local device track is an offline copy of a server track or matches a server track
  const mappedServerIdKey = reverseOffline.get(rawId);
  let matchedServerTrack: Track | undefined;
  if (mappedServerIdKey) {
    matchedServerTrack = context.serverTracks.find((s) => s.id === mappedServerIdKey);
  }
  if (!matchedServerTrack && track?.source === 'device' && context.serverTracks.length > 0) {
    const matcher = deviceMatcher([track]);
    matchedServerTrack = context.serverTracks.find((srv) => Boolean(matcher(srv)));
  }

  let serverTrackId: number | null =
    matchedServerTrack?.serverTrackId ??
    (mappedServerIdKey?.startsWith('srv:') ? Number(mappedServerIdKey.slice(4)) || null : null) ??
    track?.serverTrackId ??
    (rawId.startsWith('srv:') ? Number(rawId.slice(4)) || null : null);
  if (serverTrackId !== null && (!Number.isFinite(serverTrackId) || serverTrackId <= 0)) {
    serverTrackId = null;
  }

  // Always preserve an established canonicalKey for previously synced items so tombstones align
  let canonicalKey = context.canonicalKeyByTrackId[rawId];
  if (!canonicalKey && mappedServerIdKey) {
    canonicalKey = context.canonicalKeyByTrackId[mappedServerIdKey] ?? mappedServerIdKey;
  }
  if (!canonicalKey) {
    if (rawId.startsWith('sync:')) {
      canonicalKey = rawId.slice(5);
    } else if (serverTrackId) {
      canonicalKey = `srv:${serverTrackId}`;
    } else if (track) {
      canonicalKey = computeDeviceMetaKey(track);
    } else {
      canonicalKey = rawId;
    }
  }

  const resolvedTrack = matchedServerTrack ?? track;
  const snapshot: SyncTrackSnapshot | undefined = resolvedTrack
    ? {
        canonicalKey,
        clientTrackId: resolvedTrack.id,
        serverTrackId,
        source: serverTrackId ? 'server' : resolvedTrack.source,
        title: resolvedTrack.title,
        artist: resolvedTrack.artist,
        album: resolvedTrack.album,
        albumArtist: resolvedTrack.albumArtist ?? null,
        genre: resolvedTrack.genre ?? null,
        trackNumber: resolvedTrack.trackNumber ?? null,
        durationSeconds: resolvedTrack.durationSeconds ?? null,
        extension: resolvedTrack.extension ?? '',
        bitrate: resolvedTrack.bitrate ?? null,
        sampleRate: resolvedTrack.sampleRate ?? null,
        sizeBytes: resolvedTrack.sizeBytes ?? null,
        storageBackend: resolvedTrack.storageBackend ?? null,
        driveKey: resolvedTrack.driveKey ?? null,
        s3Bucket: resolvedTrack.s3Bucket ?? null,
        s3Key: resolvedTrack.s3Key ?? null,
        filePath: resolvedTrack.filePath ?? null,
        fileName: resolvedTrack.fileName ?? null,
      }
    : undefined;

  return {
    canonicalKey,
    clientTrackId: resolvedTrack?.id ?? rawId,
    serverTrackId,
    snapshot,
  };
}

export class LocalTrackResolver {
  private serverById = new Map<number, Track>();
  private serverByS3 = new Map<string, Track>();
  private serverByPath = new Map<string, Track>();
  private serverByName = new Map<string, Track[]>();
  private localByName = new Map<string, Track[]>();
  private serverUrl: string | null;

  constructor(opts: {
    serverTracks: Track[];
    localTracks: Track[];
    serverUrl: string | null;
  }) {
    this.serverUrl = opts.serverUrl;

    for (const s of opts.serverTracks) {
      if (s.serverTrackId) {
        this.serverById.set(s.serverTrackId, s);
      }
      if (s.s3Key) {
        this.serverByS3.set(s.s3Key, s);
      }
      const normPath = normalizeSyncPath(s.filePath);
      if (normPath) {
        this.serverByPath.set(normPath, s);
      }
      for (const name of candidateNames(s.title, s.fileName)) {
        const list = this.serverByName.get(name);
        if (list) list.push(s);
        else this.serverByName.set(name, [s]);
      }
    }

    for (const loc of opts.localTracks) {
      for (const name of candidateNames(loc.title, loc.fileName)) {
        const list = this.localByName.get(name);
        if (list) list.push(loc);
        else this.localByName.set(name, [loc]);
      }
    }
  }

  private findInNamePool(
    poolMap: Map<string, Track[]>,
    ref: {
      title?: string | null;
      fileName?: string | null;
      artist?: string | null;
      durationSeconds?: number | null;
    },
  ): Track | null {
    const names = candidateNames(ref.title, ref.fileName);
    const cleanArtist = normalizeSyncText(ref.artist);
    const hasArtist = Boolean(cleanArtist && cleanArtist !== 'unknown artist');

    for (const name of names) {
      const pool = poolMap.get(name);
      if (!pool || pool.length === 0) continue;

      const durMatches = ref.durationSeconds
        ? pool.filter((item) => durationsClose(item.durationSeconds, ref.durationSeconds, 1.0))
        : pool.length === 1
          ? pool
          : [];

      if (durMatches.length === 1) return durMatches[0]!;
      if (durMatches.length > 1 && hasArtist) {
        const artistMatches = durMatches.filter(
          (item) => normalizeSyncText(item.artist) === cleanArtist,
        );
        if (artistMatches.length === 1) return artistMatches[0]!;
        if (artistMatches.length > 0) return artistMatches[0]!;
      }
      if (durMatches.length > 0 && ref.fileName) {
        const fileExact = durMatches.find(
          (item) => normalizeSyncText(item.fileName) === normalizeSyncText(ref.fileName),
        );
        if (fileExact) return fileExact;
      }
    }
    return null;
  }

  resolve(item: RemoteSyncedTrack): { localId: string; track: Track } {
    // 1. Direct serverTrackId match or live serverTracks catalog match
    if (item.serverTrackId) {
      const liveServer = this.serverById.get(item.serverTrackId);
      if (liveServer) {
        return { localId: liveServer.id, track: liveServer };
      }
    }

    // 2. Match serverTracks by s3Key, filePath, or metadata signature
    let matchedServer: Track | null = null;
    if (item.s3Key) {
      matchedServer = this.serverByS3.get(item.s3Key) ?? null;
    }
    if (!matchedServer && item.filePath) {
      matchedServer = this.serverByPath.get(normalizeSyncPath(item.filePath)) ?? null;
    }
    if (!matchedServer) {
      matchedServer = this.findInNamePool(this.serverByName, item);
    }
    if (matchedServer) {
      return { localId: matchedServer.id, track: matchedServer };
    }

    // 3. Reconstruct server track snapshot if serverTrackId is known even when disconnected/unloaded
    if (item.serverTrackId) {
      const id = `srv:${item.serverTrackId}`;
      const track: Track = {
        id,
        source: 'server',
        title: item.title,
        artist: item.artist || 'Unknown Artist',
        album: item.album || 'Mirelune Server',
        albumArtist: item.albumArtist,
        genre: item.genre,
        trackNumber: item.trackNumber,
        durationSeconds: item.durationSeconds,
        extension: item.extension || '',
        bitrate: item.bitrate,
        sampleRate: item.sampleRate,
        sizeBytes: item.sizeBytes,
        uri: this.serverUrl ? buildStreamUri(this.serverUrl, item.serverTrackId) : '',
        artworkUrl: null,
        serverTrackId: item.serverTrackId,
        storageBackend: item.storageBackend ?? 'local',
        driveKey: item.driveKey,
        s3Bucket: item.s3Bucket,
        s3Key: item.s3Key,
        filePath: item.filePath,
        fileName: item.fileName ?? undefined,
      };
      return { localId: id, track };
    }

    // 4. Device-only song synced from another phone -> try matching this phone's localTracks
    const matchedLocal = this.findInNamePool(this.localByName, item);
    if (matchedLocal) {
      return { localId: matchedLocal.id, track: matchedLocal };
    }

    // 5. Fallback: preserve unresolved remote item invisibly until scanned/uploaded
    const unresolvedId = `sync:${item.canonicalKey}`;
    const placeholder: Track = {
      id: unresolvedId,
      source: 'device',
      title: item.title,
      artist: item.artist || 'Unknown Artist',
      album: item.album || 'Mirelune',
      albumArtist: item.albumArtist,
      genre: item.genre,
      trackNumber: item.trackNumber,
      durationSeconds: item.durationSeconds,
      extension: item.extension || '',
      bitrate: item.bitrate,
      sampleRate: item.sampleRate,
      sizeBytes: item.sizeBytes,
      uri: '',
      unavailable: true,
      filePath: item.filePath,
      fileName: item.fileName ?? undefined,
    };
    return { localId: unresolvedId, track: placeholder };
  }
}

export interface PendingPlaylistTrackChange {
  canonicalKey: string;
  clientTrackId: string;
  present: boolean;
  position: number;
  addedAt: number;
  updatedAt: number;
  track?: SyncTrackSnapshot;
}

export interface PendingPlaylistRecord {
  id: string;
  name?: string;
  description?: string | null;
  createdAt?: number;
  updatedAt: number;
  deleted?: boolean;
  deletedAt?: number | null;
  trackChanges: Record<string, PendingPlaylistTrackChange>;
}

export function buildSyncRequestPayload(opts: {
  clientId: string;
  mode: 'delta' | 'full';
  lastSyncedAt: number | null;
  pendingLikes: Record<string, SyncLikeMutation>;
  pendingPlaylists: Record<string, PendingPlaylistRecord>;
  localFavoriteIds: string[];
  localFavoriteTracks: Record<string, Track>;
  localPlaylists: UserPlaylist[];
  localPlaylistTracks: Record<string, Track>;
  syncedFavoriteKeys: Record<string, string>;
  syncedPlaylistIds: string[];
  currentUserId: string;
  trackContext: SyncTrackContext;
}): SyncRequestBody {
  const {
    clientId,
    mode,
    lastSyncedAt,
    pendingLikes,
    pendingPlaylists,
    localFavoriteIds,
    localFavoriteTracks,
    localPlaylists,
    localPlaylistTracks,
    syncedFavoriteKeys,
    syncedPlaylistIds,
    currentUserId,
    trackContext,
  } = opts;

  const syncedPlaylistSet = new Set(syncedPlaylistIds);
  const trackMap = new Map<string, Track>();
  for (const t of trackContext.serverTracks) trackMap.set(t.id, t);
  for (const t of trackContext.localTracks) trackMap.set(t.id, t);
  for (const [id, t] of Object.entries(localFavoriteTracks)) {
    if (!trackMap.has(id)) trackMap.set(id, t);
  }
  for (const [id, t] of Object.entries(localPlaylistTracks)) {
    if (!trackMap.has(id)) trackMap.set(id, t);
  }

  // 1. Outbound likes = pending explicit mutations + any never-synced local likes
  const likesMap = new Map<string, SyncLikeMutation>();
  for (const [key, mut] of Object.entries(pendingLikes)) {
    likesMap.set(key, mut);
  }

  const now = Date.now();
  const totalFavs = localFavoriteIds.length;
  localFavoriteIds.forEach((id, idx) => {
    const resolved = resolveTrackCanonicalIdentity(id, trackMap, trackContext);
    if (likesMap.has(resolved.canonicalKey)) return;
    const alreadySyncedOwner = syncedFavoriteKeys[resolved.canonicalKey];
    if (alreadySyncedOwner === currentUserId) return;

    // Never-synced or pre-login local like -> push upward on login/full sync
    const orderOffset = totalFavs - idx;
    const ts = Math.max(1, now - orderOffset);
    likesMap.set(resolved.canonicalKey, {
      canonicalKey: resolved.canonicalKey,
      clientTrackId: resolved.clientTrackId,
      liked: true,
      likedAt: ts,
      updatedAt: now,
      track: resolved.snapshot,
    });
  });

  // 2. Outbound playlists = pending explicit mutations + any never-synced local playlists
  const playlistMutations = new Map<string, SyncPlaylistMutation>();
  const localPlaylistById = new Map(localPlaylists.map((pl) => [pl.id, pl]));

  for (const [plId, pending] of Object.entries(pendingPlaylists)) {
    const currentLocal = localPlaylistById.get(plId);
    const orderedCanonicalKeys = currentLocal
      ? currentLocal.trackIds.map(
          (tid) => resolveTrackCanonicalIdentity(tid, trackMap, trackContext).canonicalKey,
        )
      : undefined;

    playlistMutations.set(plId, {
      id: plId,
      name: pending.name ?? currentLocal?.name,
      description:
        pending.description !== undefined ? pending.description : currentLocal?.description,
      createdAt: pending.createdAt ?? currentLocal?.createdAt,
      updatedAt: pending.updatedAt,
      deleted: pending.deleted,
      deletedAt: pending.deletedAt,
      mergeByNameIfNew: !syncedPlaylistSet.has(plId),
      trackChanges: Object.values(pending.trackChanges),
      orderedCanonicalKeys,
    });
  }

  for (const pl of localPlaylists) {
    if (syncedPlaylistSet.has(pl.id) && !playlistMutations.has(pl.id)) continue;

    if (!syncedPlaylistSet.has(pl.id) && !playlistMutations.has(pl.id)) {
      const orderedCanonicalKeys: string[] = [];
      const trackChanges: SyncPlaylistTrackMutation[] = [];

      pl.trackIds.forEach((tid, index) => {
        const resolved = resolveTrackCanonicalIdentity(tid, trackMap, trackContext);
        orderedCanonicalKeys.push(resolved.canonicalKey);
        trackChanges.push({
          canonicalKey: resolved.canonicalKey,
          clientTrackId: resolved.clientTrackId,
          present: true,
          position: index,
          addedAt: pl.createdAt || now,
          updatedAt: pl.updatedAt || now,
          track: resolved.snapshot,
        });
      });

      playlistMutations.set(pl.id, {
        id: pl.id,
        name: pl.name,
        description: pl.description,
        createdAt: pl.createdAt,
        updatedAt: pl.updatedAt,
        deleted: false,
        mergeByNameIfNew: true,
        trackChanges,
        orderedCanonicalKeys,
      });
    }
  }

  return {
    clientId,
    mode,
    lastSyncedAt,
    likes: [...likesMap.values()],
    playlists: [...playlistMutations.values()],
  };
}

export function applySyncResponseToState(opts: {
  response: SyncResponsePayload;
  sentRequest: SyncRequestBody;
  pendingLikes: Record<string, SyncLikeMutation>;
  pendingPlaylists: Record<string, PendingPlaylistRecord>;
  localFavoriteIds: string[];
  localFavoriteTracks: Record<string, Track>;
  localPlaylists: UserPlaylist[];
  localPlaylistTracks: Record<string, Track>;
  canonicalKeyByTrackId: Record<string, string>;
  trackContext: Omit<SyncTrackContext, 'canonicalKeyByTrackId'>;
}): {
  favoriteIds: string[];
  favoriteTracks: Record<string, Track>;
  playlists: UserPlaylist[];
  playlistTracks: Record<string, Track>;
  syncedFavoriteKeys: Record<string, string>;
  syncedPlaylistIds: string[];
  canonicalKeyByTrackId: Record<string, string>;
  remainingPendingLikes: Record<string, SyncLikeMutation>;
  remainingPendingPlaylists: Record<string, PendingPlaylistRecord>;
  likesDownloaded: number;
  playlistsDownloaded: number;
} {
  const {
    response,
    sentRequest,
    pendingLikes,
    pendingPlaylists,
    localFavoriteIds,
    localFavoriteTracks,
    localPlaylists,
    localPlaylistTracks,
    trackContext,
  } = opts;

  const resolver = new LocalTrackResolver({
    serverTracks: trackContext.serverTracks,
    localTracks: trackContext.localTracks,
    serverUrl: trackContext.serverUrl,
  });

  const nextCanonicalKeyByTrackId: Record<string, string> = { ...opts.canonicalKeyByTrackId };
  const nextSyncedFavoriteKeys: Record<string, string> = {};
  const nextSyncedPlaylistIds: string[] = [];

  // Prune only pending mutations that were NOT superseded while the request was in flight
  const sentLikeAt = new Map(sentRequest.likes.map((l) => [l.canonicalKey, l.updatedAt]));
  const remainingPendingLikes: Record<string, SyncLikeMutation> = {};
  for (const [key, pending] of Object.entries(pendingLikes)) {
    const sentTs = sentLikeAt.get(key);
    if (sentTs === undefined || pending.updatedAt > sentTs) {
      remainingPendingLikes[key] = pending;
    }
  }

  const sentPlMap = new Map(sentRequest.playlists.map((p) => [p.id, p]));
  const remap = response.remapPlaylistIds ?? {};
  const remainingPendingPlaylists: Record<string, PendingPlaylistRecord> = {};
  for (const [rawPlId, pending] of Object.entries(pendingPlaylists)) {
    const plId = remap[rawPlId] ?? rawPlId;
    const sentPl = sentPlMap.get(rawPlId) ?? sentPlMap.get(plId);
    if (!sentPl) {
      remainingPendingPlaylists[plId] = { ...pending, id: plId };
      continue;
    }
    const sentTrackAt = new Map(sentPl.trackChanges.map((t) => [t.canonicalKey, t.updatedAt]));
    const leftoverTracks: Record<string, PendingPlaylistTrackChange> = {};
    for (const [k, tCh] of Object.entries(pending.trackChanges)) {
      const sentTs = sentTrackAt.get(k);
      if (sentTs === undefined || tCh.updatedAt > sentTs) {
        leftoverTracks[k] = tCh;
      }
    }
    const metaUnsent = pending.updatedAt > sentPl.updatedAt;
    if (metaUnsent || Object.keys(leftoverTracks).length > 0) {
      remainingPendingPlaylists[plId] = {
        ...pending,
        id: plId,
        trackChanges: leftoverTracks,
      };
    }
  }

  // 1. Reconcile Likes
  const existingFavSet = new Set(localFavoriteIds);
  const nextFavoriteIds: string[] = [];
  const nextFavoriteTracks: Record<string, Track> = {};
  const seenFavLocalIds = new Set<string>();
  let likesDownloaded = 0;

  for (const remoteLike of response.likes) {
    nextSyncedFavoriteKeys[remoteLike.canonicalKey] = response.userId;
    const { localId, track } = resolver.resolve(remoteLike);
    nextCanonicalKeyByTrackId[localId] = remoteLike.canonicalKey;

    if (!seenFavLocalIds.has(localId)) {
      seenFavLocalIds.add(localId);
      nextFavoriteIds.push(localId);
      nextFavoriteTracks[localId] = track;
      if (!existingFavSet.has(localId)) {
        likesDownloaded += 1;
      }
    }
  }

  // Overlay any likes mutated WHILE the sync HTTP request was in flight
  for (const pending of Object.values(remainingPendingLikes)) {
    const resolvedId =
      Object.entries(nextCanonicalKeyByTrackId).find(([, cKey]) => cKey === pending.canonicalKey)?.[0] ??
      pending.clientTrackId;

    if (pending.liked) {
      if (!seenFavLocalIds.has(resolvedId)) {
        seenFavLocalIds.add(resolvedId);
        nextFavoriteIds.unshift(resolvedId);
      }
      const existingSnap =
        localFavoriteTracks[pending.clientTrackId] ??
        (pending.track
          ? resolver.resolve({
              ...pending.track,
              serverTrackId: pending.track.serverTrackId ?? null,
              artist: pending.track.artist ?? 'Unknown Artist',
              album: pending.track.album ?? 'Mirelune',
              albumArtist: pending.track.albumArtist ?? null,
              genre: pending.track.genre ?? null,
              trackNumber: pending.track.trackNumber ?? null,
              durationSeconds: pending.track.durationSeconds ?? null,
              extension: pending.track.extension ?? '',
              bitrate: pending.track.bitrate ?? null,
              sampleRate: pending.track.sampleRate ?? null,
              sizeBytes: pending.track.sizeBytes ?? null,
              storageBackend: pending.track.storageBackend ?? null,
              driveKey: pending.track.driveKey ?? null,
              s3Bucket: pending.track.s3Bucket ?? null,
              s3Key: pending.track.s3Key ?? null,
              filePath: pending.track.filePath ?? null,
              fileName: pending.track.fileName ?? null,
            }).track
          : undefined);
      if (existingSnap) {
        nextFavoriteTracks[resolvedId] = existingSnap;
      }
    } else {
      const idx = nextFavoriteIds.indexOf(resolvedId);
      if (idx !== -1) {
        nextFavoriteIds.splice(idx, 1);
      }
      seenFavLocalIds.delete(resolvedId);
      delete nextFavoriteTracks[resolvedId];
    }
  }

  // 2. Reconcile Playlists
  const prevPlaylistMap = new Map(localPlaylists.map((pl) => [pl.id, pl]));
  const nextPlaylists: UserPlaylist[] = [];
  const nextPlaylistTracks: Record<string, Track> = {};
  let playlistsDownloaded = 0;

  for (const remotePl of response.playlists) {
    nextSyncedPlaylistIds.push(remotePl.id);
    const pendingPl = remainingPendingPlaylists[remotePl.id];
    if (pendingPl?.deleted) continue;

    const prevLocal = prevPlaylistMap.get(remotePl.id);
    if (!prevLocal) playlistsDownloaded += 1;

    const trackIds: string[] = [];
    const seenInPl = new Set<string>();

    for (const item of remotePl.items) {
      const { localId, track } = resolver.resolve(item);
      nextCanonicalKeyByTrackId[localId] = item.canonicalKey;
      if (!seenInPl.has(localId)) {
        seenInPl.add(localId);
        trackIds.push(localId);
        nextPlaylistTracks[localId] = track;
      }
    }

    if (pendingPl) {
      for (const ch of Object.values(pendingPl.trackChanges)) {
        const localId =
          Object.entries(nextCanonicalKeyByTrackId).find(([, cKey]) => cKey === ch.canonicalKey)?.[0] ??
          ch.clientTrackId;
        if (ch.present && !seenInPl.has(localId)) {
          seenInPl.add(localId);
          trackIds.push(localId);
          const preserved = localPlaylistTracks[ch.clientTrackId];
          if (preserved) nextPlaylistTracks[localId] = preserved;
        } else if (!ch.present) {
          const idx = trackIds.indexOf(localId);
          if (idx !== -1) trackIds.splice(idx, 1);
          seenInPl.delete(localId);
        }
      }
    }

    nextPlaylists.push({
      id: remotePl.id,
      name: pendingPl?.name ?? remotePl.name,
      description:
        pendingPl?.description !== undefined
          ? pendingPl.description ?? undefined
          : remotePl.description ?? undefined,
      trackIds,
      createdAt: remotePl.createdAt,
      updatedAt: Math.max(remotePl.updatedAt, pendingPl?.updatedAt ?? 0),
    });
  }

  // Preserve brand-new playlists created while sync request was in flight
  const includedPlIds = new Set(nextPlaylists.map((p) => p.id));
  for (const [plId, pendingPl] of Object.entries(remainingPendingPlaylists)) {
    if (pendingPl.deleted || includedPlIds.has(plId)) continue;
    const localPl = prevPlaylistMap.get(plId);
    if (!localPl) continue;
    nextPlaylists.unshift(localPl);
    for (const tid of localPl.trackIds) {
      if (localPlaylistTracks[tid]) {
        nextPlaylistTracks[tid] = localPlaylistTracks[tid];
      }
    }
  }

  return {
    favoriteIds: nextFavoriteIds,
    favoriteTracks: nextFavoriteTracks,
    playlists: nextPlaylists,
    playlistTracks: nextPlaylistTracks,
    syncedFavoriteKeys: nextSyncedFavoriteKeys,
    syncedPlaylistIds: nextSyncedPlaylistIds,
    canonicalKeyByTrackId: nextCanonicalKeyByTrackId,
    remainingPendingLikes,
    remainingPendingPlaylists,
    likesDownloaded,
    playlistsDownloaded,
  };
}

export function reconcileCatalogSyncIds(opts: {
  favoriteIds: string[];
  favoriteTracks: Record<string, Track>;
  playlists: UserPlaylist[];
  playlistTracks: Record<string, Track>;
  canonicalKeyByTrackId: Record<string, string>;
  localTracks: Track[];
  serverTracks: Track[];
  serverUrl: string | null;
}): {
  changed: boolean;
  favoriteIds: string[];
  favoriteTracks: Record<string, Track>;
  playlists: UserPlaylist[];
  playlistTracks: Record<string, Track>;
  canonicalKeyByTrackId: Record<string, string>;
} {
  const resolver = new LocalTrackResolver({
    serverTracks: opts.serverTracks,
    localTracks: opts.localTracks,
    serverUrl: opts.serverUrl,
  });

  const nextCanonicalKeyByTrackId = { ...opts.canonicalKeyByTrackId };
  const remapId = (id: string, snap?: Track): { id: string; track?: Track; upgraded: boolean } => {
    if (!id.startsWith('sync:') || !snap) {
      return { id, track: snap, upgraded: false };
    }
    const cKey = opts.canonicalKeyByTrackId[id] ?? id.slice(5);
    const resolved = resolver.resolve({
      canonicalKey: cKey,
      clientTrackId: id,
      serverTrackId: snap.serverTrackId ?? null,
      source: snap.source,
      title: snap.title,
      artist: snap.artist,
      album: snap.album,
      albumArtist: snap.albumArtist ?? null,
      genre: snap.genre ?? null,
      trackNumber: snap.trackNumber ?? null,
      durationSeconds: snap.durationSeconds ?? null,
      extension: snap.extension,
      bitrate: snap.bitrate ?? null,
      sampleRate: snap.sampleRate ?? null,
      sizeBytes: snap.sizeBytes ?? null,
      storageBackend: snap.storageBackend ?? null,
      driveKey: snap.driveKey ?? null,
      s3Bucket: snap.s3Bucket ?? null,
      s3Key: snap.s3Key ?? null,
      filePath: snap.filePath ?? null,
      fileName: snap.fileName ?? null,
    });
    if (resolved.localId !== id && !resolved.localId.startsWith('sync:')) {
      nextCanonicalKeyByTrackId[resolved.localId] = cKey;
      delete nextCanonicalKeyByTrackId[id];
      return { id: resolved.localId, track: resolved.track, upgraded: true };
    }
    return { id, track: snap, upgraded: false };
  };

  let changed = false;
  const nextFavIds: string[] = [];
  const nextFavTracks = { ...opts.favoriteTracks };
  const seenFav = new Set<string>();

  for (const id of opts.favoriteIds) {
    const res = remapId(id, opts.favoriteTracks[id]);
    if (res.upgraded) {
      changed = true;
      delete nextFavTracks[id];
    }
    if (!seenFav.has(res.id)) {
      seenFav.add(res.id);
      nextFavIds.push(res.id);
      if (res.track) nextFavTracks[res.id] = res.track;
    } else {
      changed = true;
    }
  }

  const nextPlaylistTracks = { ...opts.playlistTracks };
  const nextPlaylists = opts.playlists.map((pl) => {
    let plChanged = false;
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const id of pl.trackIds) {
      const res = remapId(id, opts.playlistTracks[id] ?? opts.favoriteTracks[id]);
      if (res.upgraded) {
        plChanged = true;
        changed = true;
        delete nextPlaylistTracks[id];
      }
      if (!seen.has(res.id)) {
        seen.add(res.id);
        ids.push(res.id);
        if (res.track) nextPlaylistTracks[res.id] = res.track;
      } else {
        plChanged = true;
        changed = true;
      }
    }
    return plChanged ? { ...pl, trackIds: ids } : pl;
  });

  return {
    changed,
    favoriteIds: nextFavIds,
    favoriteTracks: nextFavTracks,
    playlists: nextPlaylists,
    playlistTracks: nextPlaylistTracks,
    canonicalKeyByTrackId: nextCanonicalKeyByTrackId,
  };
}

export function isolateLocalDataForAccountSwitch(opts: {
  previousOwnerUserId: string | null;
  newUserId: string;
  localFavoriteIds: string[];
  localFavoriteTracks: Record<string, Track>;
  localPlaylists: UserPlaylist[];
  localPlaylistTracks: Record<string, Track>;
  syncedFavoriteKeys: Record<string, string>;
  syncedPlaylistIds: string[];
  canonicalKeyByTrackId: Record<string, string>;
  trackContext: Omit<SyncTrackContext, 'canonicalKeyByTrackId'>;
}): {
  switchedAccount: boolean;
  favoriteIds: string[];
  favoriteTracks: Record<string, Track>;
  playlists: UserPlaylist[];
  playlistTracks: Record<string, Track>;
} {
  if (!opts.previousOwnerUserId || opts.previousOwnerUserId === opts.newUserId) {
    return {
      switchedAccount: false,
      favoriteIds: opts.localFavoriteIds,
      favoriteTracks: opts.localFavoriteTracks,
      playlists: opts.localPlaylists,
      playlistTracks: opts.localPlaylistTracks,
    };
  }

  const prevSyncedPlaylists = new Set(opts.syncedPlaylistIds);
  const trackMap = new Map<string, Track>();
  for (const t of opts.trackContext.serverTracks) trackMap.set(t.id, t);
  for (const t of opts.trackContext.localTracks) trackMap.set(t.id, t);

  const favoriteIds: string[] = [];
  const favoriteTracks: Record<string, Track> = {};
  for (const id of opts.localFavoriteIds) {
    const resolved = resolveTrackCanonicalIdentity(id, trackMap, {
      ...opts.trackContext,
      canonicalKeyByTrackId: opts.canonicalKeyByTrackId,
    });
    if (opts.syncedFavoriteKeys[resolved.canonicalKey] === opts.previousOwnerUserId) {
      continue;
    }
    favoriteIds.push(id);
    if (opts.localFavoriteTracks[id]) {
      favoriteTracks[id] = opts.localFavoriteTracks[id];
    }
  }

  const playlists = opts.localPlaylists.filter((pl) => !prevSyncedPlaylists.has(pl.id));
  const playlistTracks: Record<string, Track> = {};
  for (const pl of playlists) {
    for (const tid of pl.trackIds) {
      if (opts.localPlaylistTracks[tid]) {
        playlistTracks[tid] = opts.localPlaylistTracks[tid];
      }
    }
  }

  return {
    switchedAccount: true,
    favoriteIds,
    favoriteTracks,
    playlists,
    playlistTracks,
  };
}
