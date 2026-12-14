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

/** Only collapse cross-source matches within this view. Stored IDs stay intact. */
export function preferDeviceTracks(tracks: Track[]): Track[] {
  const local = new Map<string, number[]>();
  for (const track of tracks) {
    if (track.source !== 'device') continue;
    const seconds = duration(track);
    if (!seconds) continue;
    for (const name of names(track)) {
      const lengths = local.get(name);
      if (lengths) lengths.push(seconds);
      else local.set(name, [seconds]);
    }
  }

  const seen = new Set<string>();
  return tracks.filter((track) => {
    if (seen.has(track.id)) return false;
    seen.add(track.id);
    if (!local.size || track.source !== 'server') return true;
    const seconds = duration(track);
    if (!seconds) return true;
    return !names(track).some((name) =>
      local.get(name)?.some((length) => Math.abs(length - seconds) <= 0.5),
    );
  });
}

export function mergeUnifiedTracks(local: Track[], server: Track[]) {
  return preferDeviceTracks([...server, ...local]);
}
