export type TrackSource = 'server' | 'device';

export type ConnectionMode = 'lan' | 'public' | 'offline';
export type ConnectionStatus = 'idle' | 'scanning' | 'connected' | 'offline';
export type ConnectionPreference = 'auto' | 'private' | 'public';
export type WsStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export type RepeatMode = 'none' | 'all' | 'one';
export type LibraryTab = 'tracks' | 'playlists' | 'albums' | 'artists' | 'drives';
export type SourceFilter = 'all' | 'device' | 'server' | 'favorites';
export type SortField = 'title' | 'artist' | 'album' | 'duration' | 'recent';

export interface Track {
  /** Deterministic unique key across sources: `srv:<id>` or `dev:<assetId>` */
  id: string;
  source: TrackSource;
  title: string;
  artist: string;
  album: string;
  albumArtist?: string | null;
  genre?: string | null;
  trackNumber?: number | null;
  durationSeconds: number | null;
  extension: string;
  bitrate?: number | null;
  sampleRate?: number | null;
  sizeBytes?: number | null;
  /** Playable URI for expo-audio (`file://`, `content://`, `ph://`, or `http(s)://.../stream`) */
  uri: string;
  artworkUrl?: string | null;
  /** Server-only metadata */
  serverTrackId?: number;
  storageBackend?: 'local' | 's3';
  driveKey?: string | null;
  s3Bucket?: string | null;
  s3Key?: string | null;
  filePath?: string | null;
  updatedAt?: string | null;
  /** Device-only metadata */
  assetId?: string;
  hasNoMedia?: boolean;
  /** Original folder grant for this save, independent of the current destination. */
  offlineFolder?: string;
  scanUri?: string;
  unavailable?: boolean;
  fileName?: string;
  creationTime?: number | null;
}

export interface ServerTrackApi {
  id: number;
  file_path: string;
  storage_backend?: 'local' | 's3';
  drive_key: string;
  s3_bucket?: string | null;
  s3_key?: string | null;
  content_type?: string | null;
  file_name: string;
  extension: string;
  size_bytes: number;
  title: string;
  artist: string | null;
  album: string | null;
  album_artist: string | null;
  genre: string | null;
  track_number: number | null;
  duration_seconds: number | null;
  bitrate: number | null;
  sample_rate: number | null;
  updated_at: string | null;
}

export interface ServerDrive {
  upload_path?: string | null;
  key: string;
  label: string;
  mount_path: string;
  kind: string;
  readable: boolean;
  writable: boolean;
  total_bytes: number;
  used_bytes: number;
  free_bytes: number;
}

export interface ServerHealth {
  ok: boolean;
  service: string;
  port: number;
  postgres?: { ok: boolean; port: number; error: string | null };
  redis?: { ok: boolean; port: number; error: string | null };
  dramatiq?: { broker: string; queue: string; ready: boolean };
  drives_connected?: number;
  s3?: {
    enabled: boolean;
    configured: boolean;
    active: boolean;
    provider_name: string;
    bucket: string;
  };
  realtime?: {
    websocket_clients: number;
    redis_pubsub_connected: boolean;
    postgres_listen_connected: boolean;
  };
}

export interface ServerScanJob {
  id: string;
  status: string;
  drives_requested: string[];
  drives_scanned: string[];
  files_found: number;
  tracks_indexed: number;
  errors_skipped: number;
  error_message: string | null;
  created_at: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface LocalPermissionState {
  status: 'undetermined' | 'granted' | 'denied';
  granted: boolean;
  canAskAgain: boolean;
  accessPrivileges?: 'all' | 'limited' | 'none';
}

export interface UserPlaylist {
  id: string;
  name: string;
  description?: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface LanScanProgress {
  scanned: number;
  total: number;
  phase: string;
  currentHost?: string;
}
