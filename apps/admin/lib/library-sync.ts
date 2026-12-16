import { prisma } from "@workspace/db";

const MAX_LIKES_PER_SYNC = 5000;
const MAX_PLAYLISTS_PER_SYNC = 500;
const MAX_TRACKS_PER_PLAYLIST = 5000;
const FUTURE_DRIFT_MS = 24 * 60 * 60 * 1000;

export interface SyncTrackSnapshotInput {
  canonicalKey: string;
  clientTrackId: string;
  serverTrackId?: number | null;
  source: "server" | "device";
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
  storageBackend?: "local" | "s3" | null;
  driveKey?: string | null;
  s3Bucket?: string | null;
  s3Key?: string | null;
  filePath?: string | null;
  fileName?: string | null;
}

export interface SyncLikeMutationInput {
  canonicalKey: string;
  clientTrackId: string;
  liked: boolean;
  likedAt?: number;
  updatedAt: number;
  track?: SyncTrackSnapshotInput;
}

export interface SyncPlaylistTrackMutationInput {
  canonicalKey: string;
  clientTrackId: string;
  present: boolean;
  position?: number;
  addedAt?: number;
  updatedAt: number;
  track?: SyncTrackSnapshotInput;
}

export interface SyncPlaylistMutationInput {
  id: string;
  name?: string;
  description?: string | null;
  createdAt?: number;
  updatedAt: number;
  deleted?: boolean;
  deletedAt?: number | null;
  mergeByNameIfNew?: boolean;
  trackChanges: SyncPlaylistTrackMutationInput[];
  orderedCanonicalKeys?: string[];
}

export interface SyncRequestPayload {
  clientId?: string;
  mode?: "delta" | "full";
  lastSyncedAt?: number | null;
  likes: SyncLikeMutationInput[];
  playlists: SyncPlaylistMutationInput[];
}

export interface SerializedSyncedTrack {
  canonicalKey: string;
  clientTrackId: string;
  serverTrackId: number | null;
  source: "server" | "device";
  title: string;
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
  storageBackend: "local" | "s3" | null;
  driveKey: string | null;
  s3Bucket: string | null;
  s3Key: string | null;
  filePath: string | null;
  fileName: string | null;
}

export interface SerializedSyncedLike extends SerializedSyncedTrack {
  likedAt: number;
  updatedAt: number;
}

export interface SerializedSyncedPlaylistTrack extends SerializedSyncedTrack {
  position: number;
  addedAt: number;
  updatedAt: number;
}

export interface SerializedSyncedPlaylist {
  id: string;
  name: string;
  description: string | null;
  createdAt: number;
  updatedAt: number;
  items: SerializedSyncedPlaylistTrack[];
}

export interface SyncLibraryResponse {
  ok: true;
  serverNow: number;
  userId: string;
  likes: SerializedSyncedLike[];
  playlists: SerializedSyncedPlaylist[];
  remapPlaylistIds: Record<string, string>;
  stats: {
    likesUploaded: number;
    playlistsUploaded: number;
    relinkedTracks: number;
  };
}

interface IndexedTrackRow {
  id: number;
  file_path: string;
  storage_backend: string;
  drive_key: string;
  s3_bucket: string | null;
  s3_key: string | null;
  file_name: string;
  extension: string;
  size_bytes: bigint;
  title: string;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  genre: string | null;
  track_number: number | null;
  duration_seconds: number | null;
  bitrate: number | null;
  sample_rate: number | null;
}

interface TrackResolutionIndex {
  byId: Map<number, IndexedTrackRow>;
  byS3Key: Map<string, IndexedTrackRow>;
  byPath: Map<string, IndexedTrackRow>;
  byName: Map<string, IndexedTrackRow[]>;
}

function asNonEmptyString(val: unknown, maxLen = 1024): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLen);
}

function asOptionalString(val: unknown, maxLen = 2048): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, maxLen) : null;
}

function asOptionalInt(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  return Math.trunc(val);
}

function asOptionalPositiveFloat(val: unknown): number | null {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return null;
  return val;
}

function clampTimestamp(val: unknown, fallbackMs: number, maxAllowedMs: number): Date {
  if (typeof val !== "number" || !Number.isFinite(val) || val < 0) {
    return new Date(fallbackMs);
  }
  return new Date(Math.min(Math.trunc(val), maxAllowedMs));
}

function parseSnapshot(raw: unknown): SyncTrackSnapshotInput | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const canonicalKey = asNonEmptyString(obj.canonicalKey, 512);
  const clientTrackId = asNonEmptyString(obj.clientTrackId, 512);
  if (!canonicalKey || !clientTrackId) return null;
  const source = obj.source === "device" ? "device" : "server";
  const serverTrackId = asOptionalInt(obj.serverTrackId);
  const storageBackend =
    obj.storageBackend === "s3" || obj.storageBackend === "local"
      ? obj.storageBackend
      : null;

  return {
    canonicalKey,
    clientTrackId,
    serverTrackId: serverTrackId && serverTrackId > 0 ? serverTrackId : null,
    source,
    title: asNonEmptyString(obj.title, 1024) ?? asNonEmptyString(obj.fileName, 1024) ?? "Untitled",
    artist: asOptionalString(obj.artist, 1024),
    album: asOptionalString(obj.album, 1024),
    albumArtist: asOptionalString(obj.albumArtist, 1024),
    genre: asOptionalString(obj.genre, 128),
    trackNumber: asOptionalInt(obj.trackNumber),
    durationSeconds: asOptionalPositiveFloat(obj.durationSeconds),
    extension: asOptionalString(obj.extension, 16),
    bitrate: asOptionalInt(obj.bitrate),
    sampleRate: asOptionalInt(obj.sampleRate),
    sizeBytes: asOptionalPositiveFloat(obj.sizeBytes),
    storageBackend,
    driveKey: asOptionalString(obj.driveKey, 32),
    s3Bucket: asOptionalString(obj.s3Bucket, 255),
    s3Key: asOptionalString(obj.s3Key, 2048),
    filePath: asOptionalString(obj.filePath, 2048),
    fileName: asOptionalString(obj.fileName, 1024),
  };
}

export function parseSyncRequest(raw: unknown): {
  ok: true;
  data: SyncRequestPayload;
} | {
  ok: false;
  error: string;
} {
  if (!raw || typeof raw !== "object") {
    return { ok: false, error: "Expected JSON object body" };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.likes !== undefined && !Array.isArray(obj.likes)) {
    return { ok: false, error: "Expected likes array" };
  }
  if (obj.playlists !== undefined && !Array.isArray(obj.playlists)) {
    return { ok: false, error: "Expected playlists array" };
  }

  const rawLikes = Array.isArray(obj.likes) ? obj.likes : [];
  const rawPlaylists = Array.isArray(obj.playlists) ? obj.playlists : [];

  if (rawLikes.length > MAX_LIKES_PER_SYNC) {
    return { ok: false, error: `Likes batch exceeds ${MAX_LIKES_PER_SYNC} items` };
  }
  if (rawPlaylists.length > MAX_PLAYLISTS_PER_SYNC) {
    return { ok: false, error: `Playlists batch exceeds ${MAX_PLAYLISTS_PER_SYNC} items` };
  }

  const likes: SyncLikeMutationInput[] = [];
  for (const item of rawLikes) {
    if (!item || typeof item !== "object") {
      return { ok: false, error: "Malformed like mutation entry" };
    }
    const row = item as Record<string, unknown>;
    const canonicalKey = asNonEmptyString(row.canonicalKey, 512);
    const clientTrackId = asNonEmptyString(row.clientTrackId, 512);
    if (!canonicalKey || !clientTrackId || typeof row.liked !== "boolean") {
      return { ok: false, error: "Like mutation requires canonicalKey, clientTrackId, and liked" };
    }
    const updatedAt = typeof row.updatedAt === "number" && Number.isFinite(row.updatedAt) ? row.updatedAt : 0;
    const likedAt = typeof row.likedAt === "number" && Number.isFinite(row.likedAt) ? row.likedAt : updatedAt;
    const parsedSnap = row.track ? parseSnapshot(row.track) : null;
    if (row.track && !parsedSnap) {
      return { ok: false, error: "Malformed track snapshot inside like mutation" };
    }
    likes.push({
      canonicalKey,
      clientTrackId,
      liked: row.liked,
      likedAt,
      updatedAt,
      track: parsedSnap ?? undefined,
    });
  }

  const playlists: SyncPlaylistMutationInput[] = [];
  for (const pl of rawPlaylists) {
    if (!pl || typeof pl !== "object") {
      return { ok: false, error: "Malformed playlist entry" };
    }
    const pObj = pl as Record<string, unknown>;
    const id = asNonEmptyString(pObj.id, 128);
    if (!id) {
      return { ok: false, error: "Playlist entry requires id" };
    }
    if (pObj.trackChanges !== undefined && !Array.isArray(pObj.trackChanges)) {
      return { ok: false, error: "Expected playlist trackChanges array" };
    }
    const rawChanges = Array.isArray(pObj.trackChanges) ? pObj.trackChanges : [];
    if (rawChanges.length > MAX_TRACKS_PER_PLAYLIST) {
      return { ok: false, error: `Playlist tracks exceed ${MAX_TRACKS_PER_PLAYLIST} items` };
    }
    const trackChanges: SyncPlaylistTrackMutationInput[] = [];
    for (const ch of rawChanges) {
      if (!ch || typeof ch !== "object") {
        return { ok: false, error: "Malformed playlist track change" };
      }
      const cObj = ch as Record<string, unknown>;
      const canonicalKey = asNonEmptyString(cObj.canonicalKey, 512);
      const clientTrackId = asNonEmptyString(cObj.clientTrackId, 512);
      if (!canonicalKey || !clientTrackId || typeof cObj.present !== "boolean") {
        return { ok: false, error: "Playlist track change requires canonicalKey, clientTrackId, present" };
      }
      const updatedAt =
        typeof cObj.updatedAt === "number" && Number.isFinite(cObj.updatedAt) ? cObj.updatedAt : 0;
      const addedAt =
        typeof cObj.addedAt === "number" && Number.isFinite(cObj.addedAt) ? cObj.addedAt : updatedAt;
      const position = asOptionalInt(cObj.position) ?? 0;
      const parsedSnap = cObj.track ? parseSnapshot(cObj.track) : null;
      if (cObj.track && !parsedSnap) {
        return { ok: false, error: "Malformed track snapshot inside playlist track change" };
      }
      trackChanges.push({
        canonicalKey,
        clientTrackId,
        present: cObj.present,
        position: Math.max(0, position),
        addedAt,
        updatedAt,
        track: parsedSnap ?? undefined,
      });
    }

    const orderedCanonicalKeys = Array.isArray(pObj.orderedCanonicalKeys)
      ? pObj.orderedCanonicalKeys
          .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
          .slice(0, MAX_TRACKS_PER_PLAYLIST)
      : undefined;

    playlists.push({
      id,
      name: asOptionalString(pObj.name, 256) ?? undefined,
      description: pObj.description === null ? null : asOptionalString(pObj.description, 1024),
      createdAt: typeof pObj.createdAt === "number" && Number.isFinite(pObj.createdAt) ? pObj.createdAt : undefined,
      updatedAt: typeof pObj.updatedAt === "number" && Number.isFinite(pObj.updatedAt) ? pObj.updatedAt : 0,
      deleted: Boolean(pObj.deleted),
      deletedAt: typeof pObj.deletedAt === "number" && Number.isFinite(pObj.deletedAt) ? pObj.deletedAt : null,
      mergeByNameIfNew: Boolean(pObj.mergeByNameIfNew),
      trackChanges,
      orderedCanonicalKeys,
    });
  }

  return {
    ok: true,
    data: {
      clientId: asOptionalString(obj.clientId, 128) ?? undefined,
      mode: obj.mode === "full" ? "full" : "delta",
      lastSyncedAt:
        typeof obj.lastSyncedAt === "number" && Number.isFinite(obj.lastSyncedAt)
          ? obj.lastSyncedAt
          : null,
      likes,
      playlists,
    },
  };
}

function normalizeText(value?: string | null): string {
  if (!value) return "";
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

function stripExtNormalized(fileName?: string | null): string {
  if (!fileName) return "";
  return normalizeText(fileName.replace(/\.[^./\\]+$/, ""));
}

function normalizePath(path?: string | null): string {
  if (!path) return "";
  return path.trim().replace(/\\/g, "/").replace(/\/+/g, "/").toLowerCase();
}

function candidateNames(title?: string | null, fileName?: string | null): string[] {
  const set = new Set<string>();
  const t = normalizeText(title);
  if (t && t !== "untitled") set.add(t);
  const f = stripExtNormalized(fileName);
  if (f) set.add(f);
  return [...set];
}

function durationsClose(a?: number | null, b?: number | null, toleranceSeconds = 1.0): boolean {
  if (!a || !b || !Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
    return false;
  }
  return Math.abs(a - b) <= toleranceSeconds;
}

async function buildTrackIndexFromCandidates(inputs: {
  serverTrackIds: number[];
  s3Keys: string[];
  filePaths: string[];
  titles: string[];
  fileNames: string[];
}): Promise<TrackResolutionIndex> {
  const orFilters: Array<Record<string, unknown>> = [];
  if (inputs.serverTrackIds.length > 0) {
    orFilters.push({ id: { in: inputs.serverTrackIds.slice(0, 5000) } });
  }
  if (inputs.s3Keys.length > 0) {
    orFilters.push({ s3_key: { in: inputs.s3Keys.slice(0, 2000) } });
  }
  if (inputs.filePaths.length > 0) {
    orFilters.push({ file_path: { in: inputs.filePaths.slice(0, 2000) } });
  }
  if (inputs.fileNames.length > 0) {
    orFilters.push({ file_name: { in: inputs.fileNames.slice(0, 2000), mode: "insensitive" } });
  }
  if (inputs.titles.length > 0) {
    orFilters.push({ title: { in: inputs.titles.slice(0, 2000), mode: "insensitive" } });
  }

  const rows: IndexedTrackRow[] =
    orFilters.length > 0
      ? await prisma.track.findMany({
          where: { OR: orFilters },
          select: {
            id: true,
            file_path: true,
            storage_backend: true,
            drive_key: true,
            s3_bucket: true,
            s3_key: true,
            file_name: true,
            extension: true,
            size_bytes: true,
            title: true,
            artist: true,
            album: true,
            album_artist: true,
            genre: true,
            track_number: true,
            duration_seconds: true,
            bitrate: true,
            sample_rate: true,
          },
        })
      : [];

  const byId = new Map<number, IndexedTrackRow>();
  const byS3Key = new Map<string, IndexedTrackRow>();
  const byPath = new Map<string, IndexedTrackRow>();
  const byName = new Map<string, IndexedTrackRow[]>();

  for (const row of rows) {
    byId.set(row.id, row);
    if (row.s3_key) {
      byS3Key.set(row.s3_key, row);
    }
    const normPath = normalizePath(row.file_path);
    if (normPath) {
      byPath.set(normPath, row);
    }
    for (const key of candidateNames(row.title, row.file_name)) {
      const list = byName.get(key);
      if (list) list.push(row);
      else byName.set(key, [row]);
    }
  }

  return { byId, byS3Key, byPath, byName };
}

function trackMatchesIdentity(row: IndexedTrackRow, ref: {
  s3Key?: string | null;
  filePath?: string | null;
  title?: string | null;
  fileName?: string | null;
  durationSeconds?: number | null;
}): boolean {
  if (ref.s3Key && row.s3_key && row.s3_key === ref.s3Key) return true;
  if (ref.filePath && normalizePath(row.file_path) === normalizePath(ref.filePath)) return true;

  const rowNames = new Set(candidateNames(row.title, row.file_name));
  const refNames = candidateNames(ref.title, ref.fileName);
  const nameOverlap = refNames.some((n) => rowNames.has(n));
  if (!nameOverlap) {
    return refNames.length === 0 && !ref.filePath && !ref.s3Key;
  }
  if (!ref.durationSeconds || !row.duration_seconds) return true;
  return durationsClose(row.duration_seconds, ref.durationSeconds, 1.5);
}

function resolveTrackRow(
  ref: {
    serverTrackId?: number | null;
    s3Key?: string | null;
    filePath?: string | null;
    title?: string | null;
    fileName?: string | null;
    artist?: string | null;
    durationSeconds?: number | null;
  },
  index: TrackResolutionIndex,
): IndexedTrackRow | null {
  if (ref.serverTrackId && ref.serverTrackId > 0) {
    const direct = index.byId.get(ref.serverTrackId);
    if (direct && trackMatchesIdentity(direct, ref)) {
      return direct;
    }
  }

  if (ref.s3Key) {
    const byS3 = index.byS3Key.get(ref.s3Key);
    if (byS3) return byS3;
  }

  if (ref.filePath) {
    const byPath = index.byPath.get(normalizePath(ref.filePath));
    if (byPath) return byPath;
  }

  const names = candidateNames(ref.title, ref.fileName);
  const cleanArtist = normalizeText(ref.artist);
  const hasArtist = Boolean(cleanArtist && cleanArtist !== "unknown artist");

  for (const name of names) {
    const pool = index.byName.get(name);
    if (!pool || pool.length === 0) continue;

    const durMatches = ref.durationSeconds
      ? pool.filter((item) => durationsClose(item.duration_seconds, ref.durationSeconds, 1.0))
      : pool.length === 1
        ? pool
        : [];

    if (durMatches.length === 1) {
      return durMatches[0]!;
    }
    if (durMatches.length > 1 && hasArtist) {
      const artistMatches = durMatches.filter((item) => normalizeText(item.artist) === cleanArtist);
      if (artistMatches.length === 1) {
        return artistMatches[0]!;
      }
      if (artistMatches.length > 0 && ref.fileName) {
        const fileExact = artistMatches.find(
          (item) => normalizeText(item.file_name) === normalizeText(ref.fileName),
        );
        if (fileExact) return fileExact;
      }
    }
    if (durMatches.length > 1 && ref.fileName) {
      const fileExact = durMatches.filter(
        (item) => normalizeText(item.file_name) === normalizeText(ref.fileName),
      );
      if (fileExact.length === 1) return fileExact[0]!;
    }
  }

  return null;
}

function deriveSnapshotFields(
  incoming: SyncTrackSnapshotInput | undefined,
  existing: {
    canonicalKey: string;
    clientTrackId: string;
    serverTrackId: number | null;
    source: string;
    title: string;
    artist: string;
    album: string;
    albumArtist: string | null;
    genre: string | null;
    trackNumber: number | null;
    durationSeconds: number | null;
    extension: string;
    bitrate: number | null;
    sampleRate: number | null;
    sizeBytes: bigint | null;
    storageBackend: string | null;
    driveKey: string | null;
    s3Bucket: string | null;
    s3Key: string | null;
    filePath: string | null;
    fileName: string | null;
  } | null,
  matchedRow: IndexedTrackRow | null,
  fallbackClientTrackId: string,
) {
  if (matchedRow) {
    return {
      serverTrackId: matchedRow.id,
      clientTrackId: `srv:${matchedRow.id}`,
      source: "server",
      title: matchedRow.title?.trim() || matchedRow.file_name.replace(/\.[^/.]+$/, ""),
      artist: matchedRow.artist?.trim() || "Unknown Artist",
      album:
        matchedRow.album?.trim() ||
        (matchedRow.storage_backend === "s3" || matchedRow.drive_key === "s3"
          ? "S3 Cloud Storage"
          : matchedRow.drive_key
            ? `Drive ${matchedRow.drive_key.toUpperCase()}`
            : "Mirelune Server"),
      albumArtist: matchedRow.album_artist,
      genre: matchedRow.genre,
      trackNumber: matchedRow.track_number,
      durationSeconds: matchedRow.duration_seconds,
      extension: matchedRow.extension || "",
      bitrate: matchedRow.bitrate,
      sampleRate: matchedRow.sample_rate,
      sizeBytes: matchedRow.size_bytes,
      storageBackend: matchedRow.storage_backend || "local",
      driveKey: matchedRow.drive_key,
      s3Bucket: matchedRow.s3_bucket,
      s3Key: matchedRow.s3_key,
      filePath: matchedRow.file_path,
      fileName: matchedRow.file_name,
    };
  }

  if (incoming) {
    return {
      serverTrackId: incoming.serverTrackId ?? existing?.serverTrackId ?? null,
      clientTrackId: incoming.clientTrackId || existing?.clientTrackId || fallbackClientTrackId,
      source: incoming.source,
      title: incoming.title,
      artist: incoming.artist?.trim() || existing?.artist || "Unknown Artist",
      album: incoming.album?.trim() || existing?.album || "Mirelune",
      albumArtist: incoming.albumArtist ?? existing?.albumArtist ?? null,
      genre: incoming.genre ?? existing?.genre ?? null,
      trackNumber: incoming.trackNumber ?? existing?.trackNumber ?? null,
      durationSeconds: incoming.durationSeconds ?? existing?.durationSeconds ?? null,
      extension: incoming.extension ?? existing?.extension ?? "",
      bitrate: incoming.bitrate ?? existing?.bitrate ?? null,
      sampleRate: incoming.sampleRate ?? existing?.sampleRate ?? null,
      sizeBytes:
        incoming.sizeBytes != null
          ? BigInt(Math.max(0, Math.round(incoming.sizeBytes)))
          : existing?.sizeBytes ?? null,
      storageBackend: incoming.storageBackend ?? existing?.storageBackend ?? null,
      driveKey: incoming.driveKey ?? existing?.driveKey ?? null,
      s3Bucket: incoming.s3Bucket ?? existing?.s3Bucket ?? null,
      s3Key: incoming.s3Key ?? existing?.s3Key ?? null,
      filePath: incoming.filePath ?? existing?.filePath ?? null,
      fileName: incoming.fileName ?? existing?.fileName ?? null,
    };
  }

  return {
    serverTrackId: existing?.serverTrackId ?? null,
    clientTrackId: existing?.clientTrackId ?? fallbackClientTrackId,
    source: existing?.source ?? "server",
    title: existing?.title ?? "Untitled",
    artist: existing?.artist ?? "Unknown Artist",
    album: existing?.album ?? "Mirelune",
    albumArtist: existing?.albumArtist ?? null,
    genre: existing?.genre ?? null,
    trackNumber: existing?.trackNumber ?? null,
    durationSeconds: existing?.durationSeconds ?? null,
    extension: existing?.extension ?? "",
    bitrate: existing?.bitrate ?? null,
    sampleRate: existing?.sampleRate ?? null,
    sizeBytes: existing?.sizeBytes ?? null,
    storageBackend: existing?.storageBackend ?? null,
    driveKey: existing?.driveKey ?? null,
    s3Bucket: existing?.s3Bucket ?? null,
    s3Key: existing?.s3Key ?? null,
    filePath: existing?.filePath ?? null,
    fileName: existing?.fileName ?? null,
  };
}

function serializeTrackFields(row: {
  canonicalKey: string;
  clientTrackId: string;
  serverTrackId: number | null;
  source: string;
  title: string;
  artist: string;
  album: string;
  albumArtist: string | null;
  genre: string | null;
  trackNumber: number | null;
  durationSeconds: number | null;
  extension: string;
  bitrate: number | null;
  sampleRate: number | null;
  sizeBytes: bigint | null;
  storageBackend: string | null;
  driveKey: string | null;
  s3Bucket: string | null;
  s3Key: string | null;
  filePath: string | null;
  fileName: string | null;
}): SerializedSyncedTrack {
  return {
    canonicalKey: row.canonicalKey,
    clientTrackId: row.clientTrackId,
    serverTrackId: row.serverTrackId,
    source: row.source === "device" ? "device" : "server",
    title: row.title,
    artist: row.artist,
    album: row.album,
    albumArtist: row.albumArtist,
    genre: row.genre,
    trackNumber: row.trackNumber,
    durationSeconds: row.durationSeconds,
    extension: row.extension,
    bitrate: row.bitrate,
    sampleRate: row.sampleRate,
    sizeBytes: row.sizeBytes != null ? Number(row.sizeBytes) : null,
    storageBackend:
      row.storageBackend === "s3" || row.storageBackend === "local"
        ? row.storageBackend
        : null,
    driveKey: row.driveKey,
    s3Bucket: row.s3Bucket,
    s3Key: row.s3Key,
    filePath: row.filePath,
    fileName: row.fileName,
  };
}

function collectCandidateQueryInputs(
  existingLikes: Array<{
    serverTrackId: number | null;
    s3Key: string | null;
    filePath: string | null;
    title: string;
    fileName: string | null;
  }>,
  existingPlaylists: Array<{
    items: Array<{
      serverTrackId: number | null;
      s3Key: string | null;
      filePath: string | null;
      title: string;
      fileName: string | null;
    }>;
  }>,
  payload: SyncRequestPayload,
) {
  const serverTrackIds = new Set<number>();
  const s3Keys = new Set<string>();
  const filePaths = new Set<string>();
  const titles = new Set<string>();
  const fileNames = new Set<string>();

  const pushRef = (ref?: {
    serverTrackId?: number | null;
    s3Key?: string | null;
    filePath?: string | null;
    title?: string | null;
    fileName?: string | null;
  } | null) => {
    if (!ref) return;
    if (ref.serverTrackId && ref.serverTrackId > 0) serverTrackIds.add(ref.serverTrackId);
    if (ref.s3Key) s3Keys.add(ref.s3Key);
    if (ref.filePath) filePaths.add(ref.filePath);
    if (ref.title && ref.title !== "Untitled") titles.add(ref.title);
    if (ref.fileName) fileNames.add(ref.fileName);
  };

  for (const row of existingLikes) pushRef(row);
  for (const pl of existingPlaylists) {
    for (const item of pl.items) pushRef(item);
  }
  for (const like of payload.likes) pushRef(like.track);
  for (const pl of payload.playlists) {
    for (const ch of pl.trackChanges) pushRef(ch.track);
  }

  return {
    serverTrackIds: [...serverTrackIds],
    s3Keys: [...s3Keys],
    filePaths: [...filePaths],
    titles: [...titles],
    fileNames: [...fileNames],
  };
}

export async function fetchUserLibrary(userId: string): Promise<SyncLibraryResponse> {
  return syncUserLibrary(userId, { likes: [], playlists: [], mode: "delta" });
}

export async function syncUserLibrary(
  userId: string,
  payload: SyncRequestPayload,
): Promise<SyncLibraryResponse> {
  const serverNow = Date.now();
  const maxAllowedMs = serverNow + FUTURE_DRIFT_MS;

  const [existingLikes, existingPlaylists] = await Promise.all([
    prisma.userLikedTrack.findMany({
      where: { userId },
      orderBy: [{ likedAt: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.syncedPlaylist.findMany({
      where: { userId },
      include: {
        items: {
          orderBy: [{ position: "asc" }, { addedAt: "asc" }],
        },
      },
      orderBy: [{ updatedAt: "desc" }],
    }),
  ]);

  const queryInputs = collectCandidateQueryInputs(existingLikes, existingPlaylists, payload);
  const trackIndex = await buildTrackIndexFromCandidates(queryInputs);

  let likesUploaded = 0;
  let playlistsUploaded = 0;
  let relinkedTracks = 0;
  const remapPlaylistIds: Record<string, string> = {};

  await prisma.$transaction(
    async (tx) => {
      // 1. Reconcile likes (LWW + semantic server-track deduplication)
      const likeByCanonical = new Map(existingLikes.map((row) => [row.canonicalKey, row]));
      const likeByServerTrackId = new Map<number, (typeof existingLikes)[number]>();
      for (const row of existingLikes) {
        if (row.serverTrackId && !likeByServerTrackId.has(row.serverTrackId)) {
          likeByServerTrackId.set(row.serverTrackId, row);
        }
      }

      for (const mut of payload.likes) {
        const matchedRow = resolveTrackRow(
          {
            serverTrackId:
              mut.track?.serverTrackId ??
              (mut.clientTrackId.startsWith("srv:")
                ? Number(mut.clientTrackId.slice(4)) || null
                : null),
            s3Key: mut.track?.s3Key,
            filePath: mut.track?.filePath,
            title: mut.track?.title,
            fileName: mut.track?.fileName,
            artist: mut.track?.artist,
            durationSeconds: mut.track?.durationSeconds,
          },
          trackIndex,
        );

        let existing = likeByCanonical.get(mut.canonicalKey) ?? null;
        if (!existing && matchedRow) {
          existing = likeByServerTrackId.get(matchedRow.id) ?? null;
        }
        if (!existing && mut.track?.serverTrackId) {
          existing = likeByServerTrackId.get(mut.track.serverTrackId) ?? null;
        }

        const incomingUpdated = clampTimestamp(mut.updatedAt, serverNow, maxAllowedMs);
        const incomingLikedAt = clampTimestamp(mut.likedAt ?? mut.updatedAt, serverNow, maxAllowedMs);
        const fields = deriveSnapshotFields(mut.track, existing, matchedRow, mut.clientTrackId);

        if (!existing) {
          const created = await tx.userLikedTrack.create({
            data: {
              userId,
              canonicalKey: mut.canonicalKey,
              ...fields,
              likedAt: incomingLikedAt,
              updatedAt: incomingUpdated,
              deletedAt: mut.liked ? null : incomingUpdated,
            },
          });
          likeByCanonical.set(created.canonicalKey, created);
          if (created.serverTrackId) likeByServerTrackId.set(created.serverTrackId, created);
          likesUploaded += 1;
          continue;
        }

        const existingUpdatedMs = existing.updatedAt.getTime();
        if (incomingUpdated.getTime() > existingUpdatedMs) {
          const updated = await tx.userLikedTrack.update({
            where: { id: existing.id },
            data: {
              ...fields,
              likedAt: mut.liked ? incomingLikedAt : existing.likedAt,
              updatedAt: incomingUpdated,
              deletedAt: mut.liked ? null : incomingUpdated,
            },
          });
          likeByCanonical.set(updated.canonicalKey, updated);
          if (updated.serverTrackId) likeByServerTrackId.set(updated.serverTrackId, updated);
          likesUploaded += 1;
        }
      }

      // Self-heal active likes if a server re-index changed track IDs or newly indexed a local song
      for (const row of likeByCanonical.values()) {
        if (row.deletedAt !== null) continue;
        const matchedRow = resolveTrackRow(
          {
            serverTrackId: row.serverTrackId,
            s3Key: row.s3Key,
            filePath: row.filePath,
            title: row.title,
            fileName: row.fileName,
            artist: row.artist,
            durationSeconds: row.durationSeconds,
          },
          trackIndex,
        );
        if (matchedRow && matchedRow.id !== row.serverTrackId) {
          const healed = deriveSnapshotFields(undefined, row, matchedRow, row.clientTrackId);
          await tx.userLikedTrack.update({
            where: { id: row.id },
            data: healed,
          });
          relinkedTracks += 1;
        }
      }

      // 2. Reconcile playlists & tracks
      const playlistById = new Map(existingPlaylists.map((pl) => [pl.id, pl]));
      const activePlaylistByName = new Map<string, (typeof existingPlaylists)[number]>();
      for (const pl of existingPlaylists) {
        if (pl.deletedAt !== null) continue;
        const norm = normalizeText(pl.name);
        if (norm && !activePlaylistByName.has(norm)) {
          activePlaylistByName.set(norm, pl);
        }
      }

      for (const mut of payload.playlists) {
        let target = playlistById.get(mut.id) ?? null;

        // Pre-login unlinked local playlist name deduplication merge
        if (!target && !mut.deleted && mut.mergeByNameIfNew && mut.name?.trim()) {
          const matchedByName = activePlaylistByName.get(normalizeText(mut.name));
          if (matchedByName) {
            target = matchedByName;
            remapPlaylistIds[mut.id] = matchedByName.id;
          }
        }

        const incomingUpdated = clampTimestamp(mut.updatedAt, serverNow, maxAllowedMs);
        const incomingCreated = clampTimestamp(mut.createdAt ?? mut.updatedAt, serverNow, maxAllowedMs);
        const incomingDeletedAt =
          mut.deleted
            ? clampTimestamp(mut.deletedAt ?? mut.updatedAt, serverNow, maxAllowedMs)
            : null;

        if (!target) {
          const cleanName = mut.name?.trim() || "Untitled Playlist";
          const created = await tx.syncedPlaylist.create({
            data: {
              id: mut.id,
              userId,
              name: cleanName,
              description: mut.description ?? null,
              createdAt: incomingCreated,
              updatedAt: incomingUpdated,
              deletedAt: incomingDeletedAt,
            },
            include: { items: true },
          });
          target = created;
          playlistById.set(created.id, created);
          if (!created.deletedAt) {
            const norm = normalizeText(created.name);
            if (norm) activePlaylistByName.set(norm, created);
          }
          playlistsUploaded += 1;
        } else if (incomingUpdated.getTime() > target.updatedAt.getTime()) {
          const nextName = mut.name?.trim() || target.name;
          const updated = await tx.syncedPlaylist.update({
            where: { id: target.id },
            data: {
              name: nextName,
              description: mut.description !== undefined ? mut.description : target.description,
              updatedAt: incomingUpdated,
              deletedAt: mut.deleted ? incomingDeletedAt : null,
            },
          });
          target.name = updated.name;
          target.description = updated.description;
          target.updatedAt = updated.updatedAt;
          target.deletedAt = updated.deletedAt;
          playlistsUploaded += 1;
        }

        // Track changes inside playlist
        const itemByCanonical = new Map(target.items.map((it) => [it.canonicalKey, it]));
        const itemByServerTrackId = new Map<number, (typeof target.items)[number]>();
        for (const it of target.items) {
          if (it.serverTrackId && !itemByServerTrackId.has(it.serverTrackId)) {
            itemByServerTrackId.set(it.serverTrackId, it);
          }
        }

        let itemMutated = false;
        for (const ch of mut.trackChanges) {
          const matchedRow = resolveTrackRow(
            {
              serverTrackId:
                ch.track?.serverTrackId ??
                (ch.clientTrackId.startsWith("srv:")
                  ? Number(ch.clientTrackId.slice(4)) || null
                  : null),
              s3Key: ch.track?.s3Key,
              filePath: ch.track?.filePath,
              title: ch.track?.title,
              fileName: ch.track?.fileName,
              artist: ch.track?.artist,
              durationSeconds: ch.track?.durationSeconds,
            },
            trackIndex,
          );

          let existingItem = itemByCanonical.get(ch.canonicalKey) ?? null;
          if (!existingItem && matchedRow) {
            existingItem = itemByServerTrackId.get(matchedRow.id) ?? null;
          }
          if (!existingItem && ch.track?.serverTrackId) {
            existingItem = itemByServerTrackId.get(ch.track.serverTrackId) ?? null;
          }

          const chUpdated = clampTimestamp(ch.updatedAt, serverNow, maxAllowedMs);
          const chAdded = clampTimestamp(ch.addedAt ?? ch.updatedAt, serverNow, maxAllowedMs);
          const fields = deriveSnapshotFields(ch.track, existingItem, matchedRow, ch.clientTrackId);

          if (!existingItem) {
            const createdItem = await tx.syncedPlaylistTrack.create({
              data: {
                playlistId: target.id,
                canonicalKey: ch.canonicalKey,
                position: ch.position ?? 0,
                ...fields,
                addedAt: chAdded,
                updatedAt: chUpdated,
                deletedAt: ch.present ? null : chUpdated,
              },
            });
            target.items.push(createdItem);
            itemByCanonical.set(createdItem.canonicalKey, createdItem);
            if (createdItem.serverTrackId) itemByServerTrackId.set(createdItem.serverTrackId, createdItem);
            itemMutated = true;
          } else if (chUpdated.getTime() > existingItem.updatedAt.getTime()) {
            const updatedItem = await tx.syncedPlaylistTrack.update({
              where: { id: existingItem.id },
              data: {
                position: ch.position ?? existingItem.position,
                ...fields,
                addedAt: ch.present ? chAdded : existingItem.addedAt,
                updatedAt: chUpdated,
                deletedAt: ch.present ? null : chUpdated,
              },
            });
            Object.assign(existingItem, updatedItem);
            if (updatedItem.serverTrackId) itemByServerTrackId.set(updatedItem.serverTrackId, existingItem);
            itemMutated = true;
          }
        }

        // Normalize compact positions cleanly, preserving concurrent items from other devices
        const activeItems = target.items.filter((it) => it.deletedAt === null);
        if (activeItems.length > 0 && (itemMutated || mut.orderedCanonicalKeys?.length)) {
          const orderRank = new Map<string, number>();
          if (mut.orderedCanonicalKeys?.length && incomingUpdated.getTime() >= target.updatedAt.getTime()) {
            mut.orderedCanonicalKeys.forEach((key, idx) => {
              if (!orderRank.has(key)) orderRank.set(key, idx);
            });
          }
          activeItems.sort((a, b) => {
            const rankA = orderRank.get(a.canonicalKey);
            const rankB = orderRank.get(b.canonicalKey);
            if (rankA !== undefined && rankB !== undefined) return rankA - rankB;
            if (rankA !== undefined) return -1;
            if (rankB !== undefined) return 1;
            return a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime();
          });

          for (let pos = 0; pos < activeItems.length; pos += 1) {
            const it = activeItems[pos]!;
            if (it.position !== pos) {
              it.position = pos;
              await tx.syncedPlaylistTrack.update({
                where: { id: it.id },
                data: { position: pos },
              });
            }
          }
        }
        if (itemMutated) {
          playlistsUploaded += 1;
        }
      }

      // Self-heal active playlist items against current indexed server tracks
      for (const pl of playlistById.values()) {
        if (pl.deletedAt !== null) continue;
        for (const it of pl.items) {
          if (it.deletedAt !== null) continue;
          const matchedRow = resolveTrackRow(
            {
              serverTrackId: it.serverTrackId,
              s3Key: it.s3Key,
              filePath: it.filePath,
              title: it.title,
              fileName: it.fileName,
              artist: it.artist,
              durationSeconds: it.durationSeconds,
            },
            trackIndex,
          );
          if (matchedRow && matchedRow.id !== it.serverTrackId) {
            const healed = deriveSnapshotFields(undefined, it, matchedRow, it.clientTrackId);
            const updated = await tx.syncedPlaylistTrack.update({
              where: { id: it.id },
              data: healed,
            });
            Object.assign(it, updated);
            relinkedTracks += 1;
          }
        }
      }
    },
    { timeout: 15000 },
  );

  // Best-effort realtime notification so other devices of the same user pull immediately
  if (likesUploaded > 0 || playlistsUploaded > 0) {
    const notifyPayload = JSON.stringify({
      table: "user_library",
      op: "SYNC",
      user_id: userId,
      client_id: payload.clientId ?? "",
      ts: Math.floor(serverNow / 1000),
    });
    await prisma
      .$executeRaw`SELECT pg_notify('mirelune_db_changes', ${notifyPayload})`
      .catch(() => {});
  }

  // Return authoritative current active snapshot
  const [finalLikes, finalPlaylists] = await Promise.all([
    prisma.userLikedTrack.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ likedAt: "desc" }, { updatedAt: "desc" }],
    }),
    prisma.syncedPlaylist.findMany({
      where: { userId, deletedAt: null },
      include: {
        items: {
          where: { deletedAt: null },
          orderBy: [{ position: "asc" }, { addedAt: "asc" }],
        },
      },
      orderBy: [{ updatedAt: "desc" }],
    }),
  ]);

  return {
    ok: true,
    serverNow,
    userId,
    likes: finalLikes.map((row) => ({
      ...serializeTrackFields(row),
      likedAt: row.likedAt.getTime(),
      updatedAt: row.updatedAt.getTime(),
    })),
    playlists: finalPlaylists.map((pl) => ({
      id: pl.id,
      name: pl.name,
      description: pl.description,
      createdAt: pl.createdAt.getTime(),
      updatedAt: pl.updatedAt.getTime(),
      items: pl.items.map((it) => ({
        ...serializeTrackFields(it),
        position: it.position,
        addedAt: it.addedAt.getTime(),
        updatedAt: it.updatedAt.getTime(),
      })),
    })),
    remapPlaylistIds,
    stats: {
      likesUploaded,
      playlistsUploaded,
      relinkedTracks,
    },
  };
}
