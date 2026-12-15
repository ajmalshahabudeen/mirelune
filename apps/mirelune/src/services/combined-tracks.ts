import type { Track } from '@/types/music';

// The device scanner parses names from filenames while the server reads tags.
// Compare both names and allow sub-second differences between the two decoders.
function names(track: Track) {
  return [track.title, track.fileName?.replace(/\.[^./\\]+$/, '')]
    .map((name) => name?.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase())
    .filter((name): name is string => !!name);
}

function duration(track: Track) {
  const seconds = track.durationSeconds;
  return seconds && seconds > 0 && Number.isFinite(seconds) ? seconds : null;
}

/** Use the same match for uploads, offline saves and combined lists. */
export function deviceMatcher(tracks: Track[]) {
  const local = new Map<string, Track[]>();
  for (const track of tracks) {
    if (track.source !== 'device') continue;
    const seconds = duration(track);
    if (!seconds) continue;
    for (const name of names(track)) {
      const matches = local.get(name);
      if (matches) matches.push(track);
      else local.set(name, [track]);
    }
  }

  return (track: Track): Track | undefined => {
    if (!local.size || track.source !== 'server') return;
    const seconds = duration(track);
    if (!seconds) return;
    for (const name of names(track)) {
      const match = local.get(name)?.find((item) => Math.abs(item.durationSeconds! - seconds) <= 0.5);
      if (match) return match;
    }
  };
}

/** Only collapse cross-source matches within this view. Stored IDs stay intact. */
export function preferDeviceTracks(tracks: Track[]): Track[] {
  const match = deviceMatcher(tracks);
  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    return !match(track);
  });
}

export function mergeUnifiedTracks(local: Track[], server: Track[]) {
  return preferDeviceTracks([...server, ...local]);
}
