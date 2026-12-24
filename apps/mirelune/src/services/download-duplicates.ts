import { buildStreamUrl } from '@/services/api';
import { deviceMatcher } from '@/services/combined-tracks';
import type { TrackVisibility } from '@/services/device-library';
import type { DownloadJob, PreviewSong } from '@/services/music-downloads';
import type { Track } from '@/types/music';

const DURATION_TOLERANCE_SECONDS = 1.5;
const YT_VIDEO_ID_SUFFIX_RE = /\s*\[[A-Za-z0-9_-]{11}\]$/;
const TRACK_NUMBER_PREFIX_RE = /^\d{1,3}[\s._-]+(?=\S)/;
const YT_NOISE_TAG_RE =
  /\s*[\(\[]\s*(?:official(?:\s+(?:music|lyric))?\s+(?:video|audio|visualizer)|music\s+video|lyric\s+video|lyrics?|audio|visualizer|hd|4k)\s*[\)\]]\s*/gi;
const ARTIST_TOPIC_SUFFIX_RE = /\s*-\s*topic$/i;
const ARTIST_SEPARATORS = [' - ', ' — ', ' – '] as const;
const GENERIC_ARTISTS = new Set(['', 'unknown artist', 'device audio', 'youtube']);

export type DuplicateLocation = 'device' | 'server' | 'both';

export interface DuplicateMatch {
  location: DuplicateLocation;
  deviceTrack?: Track;
  serverTrack?: Track;
}

export function normalizeCompareTitle(value?: string | null): string {
  if (!value) return '';
  return value.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
}

function stripExtension(fileName?: string | null): string {
  return fileName ? fileName.replace(/\.[^./\\]+$/, '') : '';
}

function extractVideoIdFromFileName(fileName?: string | null): string | null {
  const stem = stripExtension(fileName).trim();
  const match = /\s*\[([A-Za-z0-9_-]{11})\]$/.exec(stem);
  return match?.[1] ?? null;
}

function stripYouTubeNoise(title: string): string {
  let next = title;
  let prev = '';
  while (next !== prev) {
    prev = next;
    next = next.replace(YT_NOISE_TAG_RE, ' ').trim();
  }
  return next;
}

export function normalizeArtist(artist?: string | null): string {
  const clean = normalizeCompareTitle(artist).replace(ARTIST_TOPIC_SUFFIX_RE, '').trim();
  return GENERIC_ARTISTS.has(clean) ? '' : clean;
}

export function normalizedSongTitle(title: string): string {
  return normalizeCompareTitle(title.replace(YT_VIDEO_ID_SUFFIX_RE, ''));
}

function buildTrackTitleKeys(track: Track): string[] {
  const keys = new Set<string>();
  const add = (raw?: string | null) => {
    const clean = normalizeCompareTitle(raw);
    if (clean) keys.add(clean);
    if (raw) {
      const denoised = normalizeCompareTitle(stripYouTubeNoise(raw));
      if (denoised) keys.add(denoised);
    }
  };

  const titleNoId = (track.title ?? '').replace(YT_VIDEO_ID_SUFFIX_RE, '');
  add(track.title);
  add(titleNoId);

  const stem = stripExtension(track.fileName);
  const stemNoId = stem.replace(YT_VIDEO_ID_SUFFIX_RE, '');
  add(stem);
  add(stemNoId);
  add(stemNoId.replace(TRACK_NUMBER_PREFIX_RE, ''));

  const artist = normalizeArtist(track.artist);
  const baseTitle = normalizeCompareTitle(stripYouTubeNoise(titleNoId));
  if (artist && baseTitle) {
    add(`${artist} - ${baseTitle}`);
    add(`${artist} — ${baseTitle}`);
    add(`${artist} – ${baseTitle}`);
  }

  return [...keys];
}

function buildPreviewTitleKeys(song: PreviewSong): string[] {
  const keys = new Set<string>();
  const addVariants = (raw: string) => {
    const clean = normalizeCompareTitle(raw);
    if (!clean) return;
    keys.add(clean);
    const denoised = normalizeCompareTitle(stripYouTubeNoise(raw));
    if (denoised) keys.add(denoised);
  };

  addVariants(song.title);

  const songArtist = normalizeArtist(song.artist);
  if (songArtist) {
    for (const current of [...keys]) {
      for (const sep of ARTIST_SEPARATORS) {
        const prefix = `${songArtist}${sep}`;
        if (current.startsWith(prefix)) {
          const stripped = current.slice(prefix.length).trim();
          if (stripped) keys.add(stripped);
        }
      }
      if (!ARTIST_SEPARATORS.some((sep) => current.includes(sep))) {
        keys.add(`${songArtist} - ${current}`);
      }
    }
  }

  return [...keys];
}

function validDuration(seconds: number | null | undefined): number | null {
  return seconds != null && Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function durationsMatch(songDuration: number | null | undefined, trackDuration: number | null | undefined): boolean {
  const a = validDuration(songDuration);
  const b = validDuration(trackDuration);
  if (a === null || b === null) return false;
  return Math.abs(a - b) <= DURATION_TOLERANCE_SECONDS;
}

interface SourceIndex {
  byTitle: Map<string, Track[]>;
  byVideoId: Map<string, Track>;
}

function buildSourceIndex(tracks: Track[]): SourceIndex {
  const byTitle = new Map<string, Track[]>();
  const byVideoId = new Map<string, Track>();

  for (const track of tracks) {
    const videoId = extractVideoIdFromFileName(track.fileName);
    if (videoId && !byVideoId.has(videoId)) {
      byVideoId.set(videoId, track);
    }
    for (const key of buildTrackTitleKeys(track)) {
      const bucket = byTitle.get(key);
      if (bucket) bucket.push(track);
      else byTitle.set(key, [track]);
    }
  }

  return { byTitle, byVideoId };
}

function findSourceMatch(song: PreviewSong, index: SourceIndex): Track | undefined {
  const songDuration = validDuration(song.duration);
  const keys = buildPreviewTitleKeys(song);

  if (songDuration !== null) {
    for (const key of keys) {
      const match = index.byTitle
        .get(key)
        ?.find((track) => durationsMatch(songDuration, track.durationSeconds));
      if (match) return match;
    }
    return undefined;
  }

  // If the flat YouTube entry omitted duration, only match an explicit [videoId] download.
  return index.byVideoId.get(song.id);
}

/**
 * Builds an O(N)-indexed duplicate checker comparing analyzed song titles and
 * durations against both on-device and server tracks.
 */
export function createDuplicateChecker(deviceTracks: Track[], serverTracks: Track[]) {
  const deviceIndex = buildSourceIndex(deviceTracks);
  const serverIndex = buildSourceIndex(serverTracks);

  return (song: PreviewSong): DuplicateMatch | null => {
    const deviceTrack = findSourceMatch(song, deviceIndex);
    const serverTrack = findSourceMatch(song, serverIndex);
    if (!deviceTrack && !serverTrack) return null;

    const location: DuplicateLocation =
      deviceTrack && serverTrack ? 'both' : deviceTrack ? 'device' : 'server';
    return { location, deviceTrack, serverTrack };
  };
}

export function duplicateLocationLabel(location: DuplicateLocation): string {
  if (location === 'both') return 'On device & server';
  return location === 'device' ? 'On device' : 'On server';
}

export function buildPlaylistDuplicateSummary(
  songs: PreviewSong[],
  duplicatesById: Map<string, DuplicateMatch>,
) {
  const duplicateSongs: PreviewSong[] = [];
  const newSongs: PreviewSong[] = [];
  let deviceCount = 0;
  let serverCount = 0;

  for (const song of songs) {
    const match = duplicatesById.get(song.id);
    if (match) {
      duplicateSongs.push(song);
      if (match.location === 'device' || match.location === 'both') deviceCount += 1;
      if (match.location === 'server' || match.location === 'both') serverCount += 1;
    } else {
      newSongs.push(song);
    }
  }

  return {
    duplicateSongs,
    newSongs,
    deviceCount,
    serverCount,
  };
}

export interface ResolveHistoryTrackOptions {
  serverUrl: string;
  serverTracksById: Map<number, Track>;
  matchDeviceTrack: ReturnType<typeof deviceMatcher>;
  visibility: TrackVisibility;
  serverSyncChecked: boolean;
}

/**
 * Resolves a completed job to the same library track for playback, likes and playlists.
 */
export function resolveDownloadHistoryTrack(
  job: DownloadJob,
  {
    serverUrl,
    serverTracksById,
    matchDeviceTrack,
    visibility,
    serverSyncChecked,
  }: ResolveHistoryTrackOptions,
): Track | null {
  if (job.status !== 'completed' || job.track_id == null) return null;
  const serverId = `srv:${job.track_id}`;

  const offlineCopy = visibility.offlineCopies.get(serverId);
  if (offlineCopy && visibility.visibleDeviceIds.has(offlineCopy.id)) {
    return offlineCopy;
  }

  if (visibility.hiddenServerIds[serverId]) {
    return null;
  }

  const liveServerTrack = serverTracksById.get(job.track_id);
  if (liveServerTrack) {
    const matchedDevice =
      visibility.matchOffline(liveServerTrack) ?? matchDeviceTrack(liveServerTrack);
    if (matchedDevice && visibility.visibleDeviceIds.has(matchedDevice.id)) {
      return matchedDevice;
    }
    return liveServerTrack;
  }

  // If the server catalog already synced after observing this job and it is absent,
  // it was removed from the server library.
  if (serverSyncChecked) {
    return null;
  }

  const album =
    job.destination === 's3'
      ? 'S3 Cloud Storage'
      : job.destination === 'storage'
        ? 'Server Storage'
        : job.destination === 'root'
          ? 'Server Disk'
          : `Drive ${job.destination.toUpperCase()}`;

  return {
    id: serverId,
    source: 'server',
    title: job.title,
    artist: job.artist?.trim() || 'Unknown Artist',
    album,
    durationSeconds: null,
    extension: '.m4a',
    uri: buildStreamUrl(serverUrl, job.track_id),
    artworkUrl: null,
    serverTrackId: job.track_id,
    storageBackend: job.destination === 's3' ? 's3' : 'local',
    driveKey: job.destination,
    updatedAt: job.finished_at,
  };
}
