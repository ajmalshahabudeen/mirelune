import { File } from 'expo-file-system';
import {
  AssetField,
  MediaType,
  Query,
  addListener as addMediaLibraryListener,
  getPermissionsAsync,
  requestPermissionsAsync,
} from 'expo-media-library';
import { Platform } from 'react-native';

import { deviceDurationSeconds, deviceFolder } from '@/services/device-library';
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
  const maxAssets = options?.maxAssets ?? Infinity;
  const seen = new Set<string>();
  const tracks: Track[] = [];
  const markers = new Map<string, boolean>();
  function hasNoMedia(folder: string): boolean {
    if (!folder.startsWith('/') || folder === '/') return false;
    const cached = markers.get(folder);
    if (cached !== undefined) return cached;
    let marked = hasNoMedia(folder.slice(0, folder.lastIndexOf('/')));
    if (!marked) {
      try {
        const path = folder.split('/').map(encodeURIComponent).join('/');
        marked = new File('file://' + path, '.nomedia').exists;
      } catch {
        // Some providers allow audio access without access to sibling files.
      }
    }
    markers.set(folder, marked);
    return marked;
  }
  let offset = 0;

  while (offset < maxAssets) {
    const assets = await new Query()
      .eq(AssetField.MEDIA_TYPE, MediaType.AUDIO)
      .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
      .limit(Math.min(pageSize, maxAssets - offset))
      .offset(offset)
      .exe();

    if (assets.length === 0) {
      break;
    }

    // Stop cleanly on providers that repeat the last page instead of honoring offset.
    const page = assets.filter((asset) => {
      if (seen.has(asset.id)) return false;
      seen.add(asset.id);
      return true;
    });
    if (!page.length) break;
    const chunkSize = options?.lowPowerMode ? 6 : 12;
    for (let i = 0; i < page.length; i += chunkSize) {
      const slice = page.slice(i, i + chunkSize);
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
              durationSeconds: deviceDurationSeconds(info.duration),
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
                durationSeconds: deviceDurationSeconds(duration),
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
        if (!item) continue;
        if (hasNoMedia(deviceFolder(item.uri))) item.hasNoMedia = true;
        tracks.push(item);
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
