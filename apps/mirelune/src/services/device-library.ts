import type { Track, UserPlaylist } from '@/types/music';

// SDK 58's native AssetMapper returns milliseconds on both Android and iOS.
// expo-audio playback status and server tracks already use seconds.
export function deviceDurationSeconds(milliseconds: number | null): number | null {
  return milliseconds && Number.isFinite(milliseconds) && milliseconds > 0
    ? milliseconds / 1000
    : null;
}

const OTHER = 'other';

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

export function indexDeviceTracks(deviceTracks: Track[], disabledDeviceFolders: string[]) {
  const disabled = new Set(disabledDeviceFolders);
  const folders = new Map<string, DeviceFolder>();
  const localTracks: Track[] = [];
  const visibleDeviceIds = new Set<string>();
  for (const track of deviceTracks) {
    const path = deviceFolder(track.uri);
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
    if (folder.enabled) {
      localTracks.push(track);
      visibleDeviceIds.add(track.id);
    }
  }
  const deviceFolders = [...folders.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path),
  );
  // Bound the startup snapshot in AsyncStorage while keeping the full scan in memory.
  const cachedDeviceTracks = deviceTracks.length > 2500 ? deviceTracks.slice(0, 2500) : deviceTracks;
  return { deviceTracks, cachedDeviceTracks, disabledDeviceFolders, localTracks, visibleDeviceIds, deviceFolders };
}

export interface TrackVisibility {
  visibleDeviceIds: Set<string>;
  hiddenServerIds: Record<string, boolean>;
}

export function isTrackVisible(id: string, visibility: TrackVisibility) {
  return id.startsWith('dev:')
    ? visibility.visibleDeviceIds.has(id)
    : !visibility.hiddenServerIds[id];
}

export function visiblePlaylists(playlists: UserPlaylist[], visibility: TrackVisibility) {
  return playlists.map((playlist) => ({
    ...playlist,
    trackIds: playlist.trackIds.filter((id) => isTrackVisible(id, visibility)),
  }));
}
