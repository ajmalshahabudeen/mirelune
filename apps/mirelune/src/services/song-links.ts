import { normalizeArtist, normalizedSongTitle } from '@/services/download-duplicates';
import type { Track } from '@/types/music';

// Keep navigation payloads small. No file paths, account details or server URLs.
export function songLink(track: Track) {
  const params = new URLSearchParams({ title: track.title.trim(), artist: track.artist.trim() });
  if (track.durationSeconds && track.durationSeconds > 0) {
    params.set('ms', String(Math.round(track.durationSeconds * 1000)));
  }
  if (track.sizeBytes && track.sizeBytes > 0) params.set('bytes', String(track.sizeBytes));
  return 'mirelune://song?' + params.toString().replace(/\+/g, '%20');
}

export type SongParams = { title?: string; artist?: string; ms?: string; bytes?: string };

export function validSongParams(params: SongParams): params is SongParams & { title: string } {
  return (
    typeof params.title === 'string' &&
    !!params.title.trim() &&
    params.title.length <= 1024 &&
    (params.artist == null ||
      (typeof params.artist === 'string' && params.artist.length <= 1024)) &&
    [params.ms, params.bytes].every(
      (v) =>
        v == null ||
        (typeof v === 'string' &&
          /^\d+$/.test(v) &&
          Number.isSafeInteger(Number(v)) &&
          Number(v) > 0),
    )
  );
}

// Device and server IDs are only meaningful within their originating libraries.
export function findSharedSong(params: SongParams, local: Track[], server: Track[]) {
  if (!validSongParams(params)) return;
  const title = normalizedSongTitle(params.title);
  const artist = normalizeArtist(params.artist);
  const seconds = Number(params.ms) / 1000;
  let best: Track | undefined;
  let bestScore = 0;
  for (const tracks of [local, server]) {
    for (const track of tracks) {
      if (!track.uri || track.unavailable) continue;
      const candidate = normalizedSongTitle(track.title);
      const performer = normalizeArtist(track.artist);
      // A filename-only scanner may include the artist in the title.
      if (
        candidate !== title &&
        !(artist && candidate === artist + ' - ' + title) &&
        !(performer && title === performer + ' - ' + candidate)
      )
        continue;
      if (artist && performer && artist !== performer) continue;
      const timed = seconds > 0 && !!track.durationSeconds;
      if (timed && Math.abs(seconds - track.durationSeconds!) > 1) continue;
      const sameSize = Number(params.bytes) === track.sizeBytes;
      const sameArtist = !!artist && artist === performer;
      if (!sameArtist && !timed && !sameSize && (artist || performer)) continue;
      const score = 1 + Number(sameArtist) * 2 + Number(timed) + Number(sameSize) * 4;
      if (score > bestScore) {
        best = track;
        bestScore = score;
      }
    }
    if (best) return best;
  }
}

const supportedUrl = /^https?:\/\/(?:(?:(?:www|m|music)\.)?youtube\.com|youtu\.be)\//i;

export function sharedDownloadUrl(text: string) {
  const candidates = text.match(/https?:\/\/[^\s<>"'“”]+/gi) ?? [];
  for (const candidate of candidates) {
    const url = candidate.replace(/[.,;:!?)}\]…]+$/, '');
    if (url.length <= 2048 && supportedUrl.test(url)) return url;
  }
}

// Read only text and URLs. The downloader remains the authority on valid video/playlist IDs.
export function sharedContentPath(
  payloads: { value: string; shareType: string }[],
  receipt: number,
) {
  for (const { value, shareType } of payloads) {
    if (shareType !== 'url' && shareType !== 'text') continue;
    const song = value.match(/mirelune:\/\/song\?([^\s<>"']+)/i);
    if (song) {
      const raw = new URLSearchParams(song[1]);
      const params = new URLSearchParams();
      for (const key of ['title', 'artist', 'ms', 'bytes']) {
        const field = raw.get(key);
        if (field != null) params.set(key, field);
      }
      const songParams = Object.fromEntries(params);
      if (validSongParams(songParams)) return '/song?' + params.toString().replace(/\+/g, '%20');
    }
    const url = sharedDownloadUrl(value);
    if (url) return '/download?receipt=' + receipt + '&shared=' + encodeURIComponent(url);
  }
  return '/download?receipt=' + receipt + '&shared=unsupported';
}
