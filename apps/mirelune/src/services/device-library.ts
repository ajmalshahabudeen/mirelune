import type { Track, UserPlaylist } from '@/types/music';
import { deviceMatcher } from './combined-tracks';

// SDK 58's native AssetMapper returns milliseconds on both Android and iOS.
// expo-audio playback status and server tracks already use seconds.
export function deviceDurationSeconds(milliseconds: number | null): number | null {
  return milliseconds && Number.isFinite(milliseconds) && milliseconds > 0
    ? milliseconds / 1000
    : null;
}

const OTHER = 'other';

export interface SongFilters {
  hideWhatsAppAudio: boolean;
  hideShortSongs: boolean;
  minimumSeconds: number;
}

export const defaultSongFilters: SongFilters = {
  hideWhatsAppAudio: true,
  hideShortSongs: true,
  minimumSeconds: 20,
};

export function passesSongFilters(track: Track, filters: SongFilters) {
  const seconds = track.durationSeconds;
  if (filters.hideShortSongs && seconds && seconds > 0 && seconds < filters.minimumSeconds) {
    return false;
  }
  if (!filters.hideWhatsAppAudio) return true;
  if (track.hasNoMedia || /^\.?opus$/i.test(track.extension)) return false;
  const path = track.filePath || deviceFolder(track.scanUri ?? track.uri);
  return !/(?:^|[/\\:])(?:\.nomedia|com\.whatsapp(?:\.w4b)?|whatsapp(?: business)?(?: audio| voice notes)?)(?:[/\\]|$)/i.test(path)
    && !/^(?:AUD|PTT)-\d{8}-WA\d+\.|\.opus$/i.test(track.fileName ?? '');
}

export function deviceFolder(uri: string): string {
  // MediaStore content IDs (e.g. .../audio/media/42) are not directory paths.
  const file = uri.match(/^(?:file:\/\/(?:localhost)?)?(\/[^?#]*)/i)?.[1];
  const document = uri.match(/^content:\/\/[^/]+\/.*?document\/([^?#]+)/i)?.[1];
  let path = file ?? document;
  if (!path) return OTHER;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Some local file names contain a literal percent sign.
  }
  const slash = path.lastIndexOf('/');
  if (slash < 0) return OTHER;
  return path.slice(0, slash) || '/';
}

export interface DeviceFolder {
  path: string;
  name: string;
  count: number;
  enabled: boolean;
}

export function indexDeviceTracks(
  deviceTracks: Track[],
  disabledDeviceFolders: string[],
  songFilters = defaultSongFilters,
  offlineTracks: Record<string, Track> = {},
) {
  const disabled = new Set(disabledDeviceFolders);
  const folders = new Map<string, DeviceFolder>();
  const localTracks: Track[] = [];
  const visibleDeviceIds = new Set<string>();
  // A save can reference an existing MediaStore asset. Never resurrect it from
  // the saved metadata if the asset disappeared on a later scan.
  const saved = Object.values(offlineTracks);
  const downloads = saved.filter((track) => !track.assetId && !track.unavailable);
  const paths = new Map(downloads.map((track) => [track.scanUri ?? track.uri, track]));
  const pending = new Map(downloads.filter((track) => !track.scanUri)
    .map((track) => [track.fileName, track]));
  const files = deviceTracks.filter((item) => {
    let copy = paths.get(item.uri);
    if (!copy && item.fileName) {
      const candidate = pending.get(item.fileName);
      if (candidate && (!candidate.durationSeconds || !item.durationSeconds ||
          Math.abs(item.durationSeconds - candidate.durationSeconds) <= 0.5)) {
        copy = candidate;
        pending.delete(item.fileName);
      }
    }
    if (!copy) return true;
    paths.set(copy.scanUri ?? copy.uri, { ...copy, scanUri: item.uri, hasNoMedia: item.hasNoMedia });
    return false;
  });
  for (const track of [...paths.values(), ...files]) {
    const path = deviceFolder(track.scanUri ?? track.uri);
    let folder = folders.get(path);
    if (!folder) {
      folder = {
        path,
        name: path === OTHER ? 'Other device audio' : path.split('/').pop() || 'Device root',
        enabled: !disabled.has(path),
        count: 0,
      };
      folders.set(path, folder);
    }
    folder.count++;
    if (folder.enabled && passesSongFilters(track, songFilters)) {
      localTracks.push(track);
      visibleDeviceIds.add(track.id);
    }
  }
  const deviceFolders = [...folders.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path),
  );
  // Bound the startup snapshot in AsyncStorage while keeping the full scan in memory.
  const cachedDeviceTracks = deviceTracks.length > 2500 ? deviceTracks.slice(0, 2500) : deviceTracks;
  const offlineCopies = new Map<string, Track>();
  const byId = new Map(localTracks.map((track) => [track.id, track]));
  for (const [id, track] of Object.entries(offlineTracks)) {
    const copy = byId.get(track.id);
    if (copy) offlineCopies.set(id, copy);
  }
  const matchOffline = deviceMatcher([...offlineCopies.values()]);
  return {
    deviceTracks, cachedDeviceTracks, disabledDeviceFolders, localTracks, visibleDeviceIds,
    deviceFolders, songFilters, offlineTracks, offlineCopies, matchOffline,
  };
}

export interface TrackVisibility {
  visibleDeviceIds: Set<string>;
  hiddenServerIds: Record<string, boolean>;
  serverUrl: string | null;
  songFilters: SongFilters;
  offlineCopies: Map<string, Track>;
  matchOffline: ReturnType<typeof deviceMatcher>;
}

export function isTrackVisible(track: Track, visibility: TrackVisibility) {
  if (track.source === 'device') return visibility.visibleDeviceIds.has(track.id);
  return !!visibility.serverUrl && !visibility.hiddenServerIds[track.id]
    && !visibility.offlineCopies.has(track.id) && !visibility.matchOffline(track)
    && passesSongFilters(track, visibility.songFilters);
}

export function playableTrack(track: Track, visibility: TrackVisibility) {
  const copy = visibility.offlineCopies.get(track.id);
  if (copy) return copy;
  return isTrackVisible(track, visibility) ? track : undefined;
}

export function visiblePlaylists(
  playlists: UserPlaylist[],
  visibility: TrackVisibility,
  tracks: Record<string, Track> = {},
) {
  return playlists.map((playlist) => ({
    ...playlist,
    trackIds: [...new Set(playlist.trackIds.flatMap((id) => {
      const copy = visibility.offlineCopies.get(id);
      if (copy) return copy.id;
      if (id.startsWith('sync:')) return [];
      if (id.startsWith('dev:')) return visibility.visibleDeviceIds.has(id) ? id : [];
      if (!visibility.serverUrl || visibility.hiddenServerIds[id]) return [];
      return !tracks[id] || isTrackVisible(tracks[id], visibility) ? id : [];
    }))],
  }));
}
