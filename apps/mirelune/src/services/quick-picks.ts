import type { SourceFilter, Track, UserPlaylist } from '@/types/music';

export const QUICK_PICK_LIMIT = 12;
export const QUICK_PICK_ROWS = 3;

export type QuickPickCard =
  | {
      id: string;
      kind: 'liked';
      title: string;
      subtitle: string;
      tracks: Track[];
    }
  | {
      id: string;
      kind: 'recent';
      title: string;
      subtitle: string;
      tracks: Track[];
    }
  | {
      id: string;
      kind: 'playlist';
      title: string;
      subtitle: string;
      playlist: UserPlaylist;
      tracks: Track[];
    }
  | {
      id: string;
      kind: 'track';
      title: string;
      subtitle: string;
      track: Track;
    };

export interface BuildQuickPicksInput {
  filter: SourceFilter;
  filteredTracks: Track[];
  likedTracks: Track[];
  recentTracks: Track[];
  playlists: { playlist: UserPlaylist; tracks: Track[] }[];
  limit?: number;
}

function matchesFilter(track: Track, filter: SourceFilter, likedIds: Set<string>): boolean {
  if (filter === 'device') return track.source === 'device';
  if (filter === 'server') return track.source === 'server';
  if (filter === 'favorites') return likedIds.has(track.id);
  return true;
}

function formatSongCount(count: number): string {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

/**
 * Builds up to 12 Quick Pick cards combining Liked Songs, Recently Played,
 * user playlists, and deduplicated tracks for the active source filter.
 */
export function buildQuickPicks({
  filter,
  filteredTracks,
  likedTracks,
  recentTracks,
  playlists,
  limit = QUICK_PICK_LIMIT,
}: BuildQuickPicksInput): QuickPickCard[] {
  if (limit <= 0) return [];

  const likedIds = new Set(likedTracks.map((t) => t.id));
  const cards: QuickPickCard[] = [];

  const scopedLiked = likedTracks.filter((t) => matchesFilter(t, filter, likedIds));
  if (scopedLiked.length > 0 && cards.length < limit) {
    cards.push({
      id: 'qp-liked',
      kind: 'liked',
      title: 'Liked Songs',
      subtitle: formatSongCount(scopedLiked.length),
      tracks: scopedLiked,
    });
  }

  const scopedRecent = recentTracks.filter((t) => matchesFilter(t, filter, likedIds));
  if (scopedRecent.length > 0 && cards.length < limit) {
    cards.push({
      id: 'qp-recent',
      kind: 'recent',
      title: 'Recently Played',
      subtitle: formatSongCount(scopedRecent.length),
      tracks: scopedRecent,
    });
  }

  const scopedPlaylists = playlists
    .map(({ playlist, tracks }) => ({
      playlist,
      tracks: tracks.filter((t) => matchesFilter(t, filter, likedIds)),
    }))
    .filter((entry) => entry.tracks.length > 0);

  const primaryPlaylistCap = Math.min(4, scopedPlaylists.length);
  for (let i = 0; i < primaryPlaylistCap && cards.length < limit; i += 1) {
    const entry = scopedPlaylists[i];
    if (!entry) continue;
    cards.push({
      id: `qp-pl-${entry.playlist.id}`,
      kind: 'playlist',
      title: entry.playlist.name,
      subtitle: `Playlist · ${formatSongCount(entry.tracks.length)}`,
      playlist: entry.playlist,
      tracks: entry.tracks,
    });
  }

  const seenTrackIds = new Set<string>();
  for (const track of filteredTracks) {
    if (cards.length >= limit) break;
    if (seenTrackIds.has(track.id)) continue;
    seenTrackIds.add(track.id);
    cards.push({
      id: `qp-trk-${track.id}`,
      kind: 'track',
      title: track.title,
      subtitle: track.artist,
      track,
    });
  }

  for (let i = primaryPlaylistCap; i < scopedPlaylists.length && cards.length < limit; i += 1) {
    const entry = scopedPlaylists[i];
    if (!entry) continue;
    cards.push({
      id: `qp-pl-${entry.playlist.id}`,
      kind: 'playlist',
      title: entry.playlist.name,
      subtitle: `Playlist · ${formatSongCount(entry.tracks.length)}`,
      playlist: entry.playlist,
      tracks: entry.tracks,
    });
  }

  return cards;
}

/**
 * Splits Quick Pick cards into vertical columns for left/right horizontal scrolling.
 */
export function chunkQuickPickColumns(cards: QuickPickCard[]): QuickPickCard[][] {
  if (cards.length === 0) return [];
  const rows = cards.length <= 2 ? 1 : cards.length <= 4 ? 2 : QUICK_PICK_ROWS;
  const columns: QuickPickCard[][] = [];
  for (let i = 0; i < cards.length; i += rows) {
    columns.push(cards.slice(i, i + rows));
  }
  return columns;
}
