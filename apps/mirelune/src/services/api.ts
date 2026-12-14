import { create as createAxios, type AxiosInstance } from 'axios';
import type { DocumentPickerAsset } from 'expo-document-picker';

import type {
  ServerDrive,
  ServerHealth,
  ServerScanJob,
  ServerTrackApi,
  Track,
} from '@/types/music';

export interface TracksResponse {
  hidden_ids?: number[];
  total: number;
  limit: number;
  offset: number;
  formats: string[];
  tracks: ServerTrackApi[];
}

export interface UploadTracksResponse {
  ok: boolean;
  uploaded: ServerTrackApi[];
  errors: { file_name: string; error: string }[];
}

export function createApiClient(baseUrl: string, timeoutMs = 8000): AxiosInstance {
  return createAxios({
    baseURL: baseUrl.replace(/\/+$/, ''),
    timeout: timeoutMs,
    headers: {
      Accept: 'application/json',
    },
  });
}

export function buildStreamUrl(baseUrl: string, serverTrackId: number): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `${cleanBase}/api/tracks/${serverTrackId}/stream`;
}

export function mapServerTrack(item: ServerTrackApi, baseUrl: string): Track {
  const cleanTitle = item.title?.trim() || item.file_name.replace(/\.[^/.]+$/, '');
  const cleanArtist = item.artist?.trim() || 'Unknown Artist';
  const cleanAlbum =
    item.album?.trim() ||
    (item.storage_backend === 's3' || item.drive_key === 's3'
      ? 'S3 Cloud Storage'
      : item.drive_key
        ? `Drive ${item.drive_key.toUpperCase()}`
        : 'Mirelune Server');

  return {
    id: `srv:${item.id}`,
    source: 'server',
    title: cleanTitle,
    artist: cleanArtist,
    album: cleanAlbum,
    albumArtist: item.album_artist,
    genre: item.genre,
    trackNumber: item.track_number,
    durationSeconds: item.duration_seconds,
    extension: item.extension || '',
    bitrate: item.bitrate,
    sampleRate: item.sample_rate,
    sizeBytes: item.size_bytes,
    uri: buildStreamUrl(baseUrl, item.id),
    artworkUrl: null,
    serverTrackId: item.id,
    storageBackend: item.storage_backend ?? 'local',
    driveKey: item.drive_key,
    s3Bucket: item.s3_bucket ?? null,
    s3Key: item.s3_key ?? null,
    filePath: item.file_path,
    fileName: item.file_name,
    updatedAt: item.updated_at,
  };
}

export async function probeServerHealth(
  baseUrl: string,
  timeoutMs = 1500,
): Promise<ServerHealth | null> {
  if (!baseUrl || !/^https?:\/\//i.test(baseUrl.trim())) {
    return null;
  }
  try {
    const client = createApiClient(baseUrl, timeoutMs);
    const response = await client.get<ServerHealth>('/health', {
      validateStatus: (code) => (code >= 200 && code < 300) || code === 503,
    });
    const data = response.data;
    if (data && typeof data === 'object' && data.service === 'mirelune-fastapi') {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function fetchServerDrives(baseUrl: string): Promise<ServerDrive[]> {
  const client = createApiClient(baseUrl, 8000);
  const { data } = await client.get<{ drives?: ServerDrive[] }>('/api/drives');
  return data.drives ?? [];
}

export async function fetchServerTracksPage(
  baseUrl: string,
  params: {
    q?: string;
    drive?: string;
    ext?: string;
    sort?: string;
    order?: 'asc' | 'desc';
    limit?: number;
    offset?: number;
    include_hidden_ids?: boolean;
  } = {},
): Promise<TracksResponse> {
  const client = createApiClient(baseUrl, 12000);
  const { data } = await client.get<TracksResponse>('/api/tracks', { params });
  return {
    hidden_ids: data.hidden_ids,
    total: data.total ?? 0,
    limit: data.limit ?? 200,
    offset: data.offset ?? 0,
    formats: data.formats ?? [],
    tracks: data.tracks ?? [],
  };
}

export async function fetchAllServerTracks(
  baseUrl: string,
): Promise<{ total: number; formats: string[]; tracks: Track[]; hiddenIds: number[] }> {
  const pageSize = 200;
  const first = await fetchServerTracksPage(baseUrl, {
    include_hidden_ids: true,
    limit: pageSize,
    offset: 0,
    sort: 'title',
    order: 'asc',
  });

  // Uploads can shift the page boundaries during sync. Advance by rows read,
  // keeping a single entry per server ID and stopping at the original total.
  const tracks = new Map<number, Track>();
  let page = first;
  let offset = 0;

  while (page.tracks.length) {
    const before = tracks.size;
    for (const item of page.tracks) tracks.set(item.id, mapServerTrack(item, baseUrl));
    offset += page.tracks.length;
    if (offset >= first.total || tracks.size === before) break;
    page = await fetchServerTracksPage(baseUrl, {
      limit: pageSize,
      offset,
      sort: 'title',
      order: 'asc',
    });
  }

  return {
    total: first.total,
    hiddenIds: first.hidden_ids ?? [],
    formats: first.formats,
    tracks: [...tracks.values()],
  };
}

export async function triggerServerScan(
  baseUrl: string,
  drivePaths?: string[],
): Promise<ServerScanJob | null> {
  const client = createApiClient(baseUrl, 10000);
  const { data } = await client.post<{ job?: ServerScanJob }>('/api/scans', {
    drive_paths: drivePaths && drivePaths.length > 0 ? drivePaths : null,
    include_system: false,
  });
  return data.job ?? null;
}

export async function fetchRecentServerScans(baseUrl: string, limit = 6): Promise<ServerScanJob[]> {
  const client = createApiClient(baseUrl, 8000);
  const { data } = await client.get<{ jobs?: ServerScanJob[] }>('/api/scans', {
    params: { limit },
  });
  return data.jobs ?? [];
}

export async function uploadTracksToServer(
  baseUrl: string,
  assets: DocumentPickerAsset[],
  destination: string,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
): Promise<UploadTracksResponse> {
  const formData = new FormData();
  formData.append('destination', destination);
  for (const asset of assets) {
    if (asset.file) {
      formData.append('files', asset.file, asset.name);
    } else {
      formData.append('files', {
        uri: asset.uri,
        name: asset.name,
        type: asset.mimeType || 'audio/mpeg',
      } as unknown as Blob);
    }
  }

  const cleanBase = baseUrl.replace(/\/+$/, '');
  const { data } = await createAxios({
    baseURL: cleanBase,
    timeout: 180000,
  }).post<UploadTracksResponse>('/api/tracks/upload', formData, {
    signal,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'multipart/form-data',
    },
    onUploadProgress: (evt) => {
      if (evt.total && evt.total > 0 && onProgress) {
        onProgress(Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
      }
    },
  });

  return {
    ok: Boolean(data.ok),
    uploaded: data.uploaded ?? [],
    errors: data.errors ?? [],
  };
}
