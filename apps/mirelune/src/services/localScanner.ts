import {
  AssetField,
  MediaType,
  Query,
  addListener as addMediaLibraryListener,
  getPermissionsAsync,
  requestPermissionsAsync,
} from 'expo-media-library';
import { Platform } from 'react-native';

import type { LocalPermissionState, Track } from '@/types/music';

const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.flac',
  '.wav',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.wma',
  '.alac',
  '.aiff',
  '.amr',
  '.mid',
]);

function extractExtension(filename: string): string {
  const match = /\.[^./\\]+$/.exec(filename);
  return match ? match[0].toLowerCase() : '.audio';
}

function parseFilenameMetadata(filename: string): { title: string; artist: string } {
  const withoutExt = filename.replace(/\.[^./\\]+$/, '').trim();
  const withoutTrackPrefix = withoutExt.replace(/^\d{1,3}[\s._-]+(?=\S)/, '').trim();

  const separators = [' - ', ' — ', ' – '];
  for (const sep of separators) {
    const idx = withoutTrackPrefix.indexOf(sep);
    if (idx > 1 && idx < withoutTrackPrefix.length - sep.length - 1) {
      const artist = withoutTrackPrefix.slice(0, idx).trim();
      const title = withoutTrackPrefix.slice(idx + sep.length).trim();
      if (artist && title) {
        return { artist, title };
      }
    }
  }

  return {
    title: withoutTrackPrefix || withoutExt || filename,
    artist: 'Device Audio',
  };
}

function normalizePermission(raw: {
  status: string;
  granted: boolean;
  canAskAgain?: boolean;
  accessPrivileges?: 'all' | 'limited' | 'none';
}): LocalPermissionState {
  const status =
    raw.status === 'granted' || raw.status === 'denied' ? raw.status : 'undetermined';
  return {
    status,
    granted: Boolean(raw.granted),
    canAskAgain: raw.canAskAgain ?? status !== 'denied',
    accessPrivileges: raw.accessPrivileges,
  };
}

export async function getLocalAudioPermission(): Promise<LocalPermissionState> {
  if (Platform.OS === 'web') {
    return { status: 'denied', granted: false, canAskAgain: false, accessPrivileges: 'none' };
  }
  try {
    const response = await getPermissionsAsync(false, ['audio']);
    return normalizePermission(response);
  } catch {
    return { status: 'undetermined', granted: false, canAskAgain: true };
  }
}

export async function requestLocalAudioPermission(): Promise<LocalPermissionState> {
  if (Platform.OS === 'web') {
    return { status: 'denied', granted: false, canAskAgain: false, accessPrivileges: 'none' };
  }
  try {
    const response = await requestPermissionsAsync(false, ['audio']);
    return normalizePermission(response);
  } catch {
    return { status: 'denied', granted: false, canAskAgain: false };
  }
}

export function subscribeToMediaLibraryChanges(onChange: () => void): () => void {
  if (Platform.OS === 'web') {
    return () => {};
  }
  try {
    const sub = addMediaLibraryListener(() => {
      onChange();
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}

export async function scanDeviceAudioInBackground(options?: {
  pageSize?: number;
  maxAssets?: number;
  lowPowerMode?: boolean;
  onProgress?: (scanned: number) => void;
}): Promise<Track[]> {
  if (Platform.OS === 'web') {
    return [];
  }

  const pageSize = options?.pageSize ?? (options?.lowPowerMode ? 40 : 80);
  const maxAssets = options?.maxAssets ?? 2500;
  const tracks: Track[] = [];
  let offset = 0;

  while (offset < maxAssets) {
    const assets = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(pageSize)
      .offset(offset)
      .exe();

    if (assets.length === 0) {
      break;
    }

    const chunkSize = options?.lowPowerMode ? 6 : 12;
    for (let i = 0; i < assets.length; i += chunkSize) {
      const slice = assets.slice(i, i + chunkSize);
      const resolved = await Promise.all(
        slice.map(async (asset): Promise<Track | null> => {
          try {
            const info = await asset.getInfo();
            const filename = info.filename || `Audio ${asset.id.slice(-6)}`;
            const ext = extractExtension(filename);
            if (!info.uri) return null;
            if (ext !== '.audio' && !AUDIO_EXTENSIONS.has(ext) && info.mediaType !== MediaType.AUDIO) {
              return null;
            }
            const parsed = parseFilenameMetadata(filename);
            return {
              id: `dev:${asset.id}`,
              source: 'device',
              title: parsed.title,
              artist: parsed.artist,
              album: 'On Device',
              durationSeconds:
                typeof info.duration === 'number' && info.duration > 0 ? info.duration : null,
              extension: ext,
              uri: info.uri,
              artworkUrl: null,
              assetId: asset.id,
              fileName: filename,
              creationTime: info.creationTime ?? info.modificationTime ?? null,
            };
          } catch {
            try {
              const [uri, filename, duration] = await Promise.all([
                asset.getUri(),
                asset.getFilename().catch(() => 'Audio Track'),
                asset.getDuration().catch(() => null),
              ]);
              if (!uri) return null;
              const ext = extractExtension(filename);
              const parsed = parseFilenameMetadata(filename);
              return {
                id: `dev:${asset.id}`,
                source: 'device',
                title: parsed.title,
                artist: parsed.artist,
                album: 'On Device',
                durationSeconds: typeof duration === 'number' && duration > 0 ? duration : null,
                extension: ext,
                uri,
                artworkUrl: null,
                assetId: asset.id,
                fileName: filename,
                creationTime: null,
              };
            } catch {
              return null;
            }
          }
        }),
      );

      for (const item of resolved) {
        if (item) tracks.push(item);
      }

      options?.onProgress?.(tracks.length);
      // Yield back to UI/animation thread between chunks so background scan stays smooth.
      await new Promise((resolve) => setTimeout(resolve, options?.lowPowerMode ? 18 : 6));
    }

    if (assets.length < pageSize) {
      break;
    }
    offset += assets.length;
  }

  return tracks;
}
