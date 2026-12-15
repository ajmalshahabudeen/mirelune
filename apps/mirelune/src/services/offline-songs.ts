import { requireOptionalNativeModule } from 'expo';
import { Directory, File, Paths } from 'expo-file-system';
import { PermissionsAndroid, Platform } from 'react-native';

import type { Track } from '@/types/music';

export interface OfflineFolder {
  token: string;
  label: string;
}

interface SharedStorage {
  remove(original: string, name: string, token: string | null, bytes: number): Promise<void>;
  pickFolder(): Promise<OfflineFolder | null>;
  restore(original: string, name: string, token: string | null): string | null;
  save(source: string, name: string, token: string | null): Promise<{
    uri: string;
    name: string;
    scanUri?: string;
  }>;
}

const storage = requireOptionalNativeModule<SharedStorage>('MireluneStorage');
export const canSaveOffline = !!storage;

export async function removeOfflineSong(track: Track) {
  if (!storage || !track.id.startsWith('dev:offline:') || !track.fileName || !track.sizeBytes) {
    throw new Error('Saved file unavailable');
  }
  await storage.remove(track.uri, track.fileName, track.offlineFolder ?? null, track.sizeBytes);
}

export async function pickOfflineFolder(): Promise<OfflineFolder | null> {
  if (!storage) return null;
  if (Platform.OS === 'ios') return storage.pickFolder();
  try {
    // SDK 58 takes persistable read/write grants for the selected Android tree.
    const folder = await Directory.pickDirectoryAsync();
    const token = folder.uri;
    const label = decodeURIComponent(token.split('/tree/').pop() || folder.name);
    return { token, label: label.replace(/^primary:/, 'Internal storage / ') };
  } catch (error) {
    if (error instanceof Error && /cancel/i.test(error.message)) return null;
    throw error;
  }
}

export function restoreOfflineTracks(saved: Record<string, Track>) {
  const tracks: Record<string, Track> = {};
  for (const [id, track] of Object.entries(saved)) {
    if (track.assetId) {
      tracks[id] = track;
      continue;
    }
    let uri: string | null = null;
    try {
      uri = storage?.restore(track.uri, track.fileName!, track.offlineFolder ?? null) ?? null;
    } catch {
      // Keep the reference so an unmounted drive can reappear on a later scan.
    }
    tracks[id] = { ...track, uri: uri ?? track.uri, unavailable: !uri };
  }
  return tracks;
}

export function offlineFileName(track: Track) {
  const ext = /^\.?([a-z0-9]{1,10})$/i.exec(track.extension)?.[1]
    ?? /\.([a-z0-9]{1,10})$/i.exec(track.fileName ?? '')?.[1] ?? 'audio';
  const stem = (track.fileName?.replace(/\.[^./\\]+$/, '') || track.title)
    .replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').trim().replace(/^\.+|\.+$/g, '');
  return (Array.from(stem).slice(0, 60).join('') || 'Song ' + track.serverTrackId) + '.' + ext;
}

export async function downloadOfflineSong(track: Track, url: string, folder: OfflineFolder | null): Promise<Track> {
  const id = track.serverTrackId;
  if (!storage || !id || !Number.isSafeInteger(id)) throw new Error('Offline save unavailable');
  if (!folder && Platform.OS === 'android' && Platform.Version < 29) {
    const grant = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.WRITE_EXTERNAL_STORAGE);
    if (grant !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Storage permission required');
  }
  const name = offlineFileName(track);
  const extension = name.slice(name.lastIndexOf('.'));
  const temporary = new File(Paths.cache, 'mirelune-' + id + extension);
  try {
    await File.downloadFileAsync(url, temporary, { idempotent: true });
    const size = temporary.size;
    if (!size || (track.sizeBytes && track.sizeBytes > 0 && size !== track.sizeBytes)) {
      throw new Error('Incomplete download');
    }
    const saved = await storage.save(temporary.uri, name, folder?.token ?? null);
    return {
      id: 'dev:offline:' + id,
      source: 'device',
      uri: saved.uri,
      scanUri: saved.scanUri,
      offlineFolder: folder?.token,
      extension,
      fileName: saved.name,
      title: track.title,
      artist: track.artist,
      album: track.album,
      albumArtist: track.albumArtist,
      genre: track.genre,
      trackNumber: track.trackNumber,
      durationSeconds: track.durationSeconds,
      bitrate: track.bitrate,
      sampleRate: track.sampleRate,
      sizeBytes: size,
      creationTime: Date.now(),
    };
  } finally {
    // An interrupted Android download may leave a partial cache file.
    try {
      if (temporary.exists) temporary.delete();
    } catch {
      // Failure to clear the cache must not undo a published song.
    }
  }
}
