import type { Track } from '@/types/music';

/** A shuffled queue contains one playable entry per song, even after queue edits. */
export function uniqueTracks(tracks: Track[]): Track[] {
  const ids = new Set<string>();
  return tracks.filter((track) => {
    if (!track.uri || ids.has(track.id)) return false;
    ids.add(track.id);
    return true;
  });
}

/** Fisher–Yates over the remaining songs. An explicit song selection always plays first. */
export function shuffledTracks(tracks: Track[], first?: Track): Track[] {
  const rest = uniqueTracks(tracks).filter((track) => track.id !== first?.id);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first ? [first, ...rest] : rest;
}
