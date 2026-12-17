import { expect, test } from 'bun:test';

import {
  QUICK_PICK_LIMIT,
  buildQuickPicks,
  chunkQuickPickColumns,
} from '../src/services/quick-picks';

function makeTrack(index, source = 'device') {
  return {
    id: `${source === 'device' ? 'dev' : 'srv'}:${index}`,
    source,
    title: `Track ${index}`,
    artist: `Artist ${index}`,
    album: `Album ${index}`,
    durationSeconds: 180,
    extension: '.mp3',
    uri: source === 'device' ? `file:///track-${index}.mp3` : `http://localhost/track-${index}`,
  };
}

function makePlaylist(id, name, tracks) {
  return {
    playlist: {
      id,
      name,
      trackIds: tracks.map((t) => t.id),
      createdAt: 1000,
      updatedAt: 1000,
    },
    tracks,
  };
}

test('buildQuickPicks combines Liked Songs, Recently Played, Playlists, and tracks up to 12 cards', () => {
  const tracks = Array.from({ length: 16 }, (_, idx) => makeTrack(idx + 1));
  const likedTracks = tracks.slice(0, 3);
  const recentTracks = tracks.slice(3, 7);
  const playlists = [
    makePlaylist('pl-1', 'Chill Mix', tracks.slice(0, 4)),
    makePlaylist('pl-2', 'Late Night', tracks.slice(4, 8)),
  ];

  const cards = buildQuickPicks({
    filter: 'all',
    filteredTracks: tracks,
    likedTracks,
    recentTracks,
    playlists,
  });

  expect(cards).toHaveLength(QUICK_PICK_LIMIT);
  expect(cards[0].kind).toBe('liked');
  expect(cards[0].title).toBe('Liked Songs');
  expect(cards[1].kind).toBe('recent');
  expect(cards[1].title).toBe('Recently Played');
  expect(cards[2].kind).toBe('playlist');
  expect(cards[2].title).toBe('Chill Mix');
  expect(cards[3].kind).toBe('playlist');
  expect(cards[3].title).toBe('Late Night');
  expect(cards.slice(4).every((card) => card.kind === 'track')).toBe(true);
});

test('buildQuickPicks scopes liked, recent, and playlists to active device/server filter', () => {
  const dev1 = makeTrack(1, 'device');
  const srv1 = makeTrack(2, 'server');
  const srv2 = makeTrack(3, 'server');

  const cards = buildQuickPicks({
    filter: 'device',
    filteredTracks: [dev1],
    likedTracks: [srv1],
    recentTracks: [dev1, srv2],
    playlists: [
      makePlaylist('pl-srv', 'Server Only', [srv1]),
      makePlaylist('pl-mixed', 'Mixed', [srv1, dev1]),
    ],
  });

  expect(cards.map((card) => [card.kind, card.title])).toEqual([
    ['recent', 'Recently Played'],
    ['playlist', 'Mixed'],
    ['track', 'Track 1'],
  ]);
  expect(cards[0].tracks.map((t) => t.id)).toEqual(['dev:1']);
  expect(cards[1].tracks.map((t) => t.id)).toEqual(['dev:1']);
});

test('buildQuickPicks fills up to 12 with extra playlists when there are fewer tracks', () => {
  const tracks = [makeTrack(1), makeTrack(2)];
  const playlists = Array.from({ length: 9 }, (_, idx) =>
    makePlaylist(`pl-${idx + 1}`, `Playlist ${idx + 1}`, tracks),
  );

  const cards = buildQuickPicks({
    filter: 'all',
    filteredTracks: tracks,
    likedTracks: tracks,
    recentTracks: tracks,
    playlists,
  });

  expect(cards).toHaveLength(12);
  expect(cards.filter((card) => card.kind === 'playlist')).toHaveLength(8);
  expect(cards.filter((card) => card.kind === 'track')).toHaveLength(2);
});

test('chunkQuickPickColumns groups 12 cards into 4 horizontal columns of 3 rows', () => {
  const tracks = Array.from({ length: 12 }, (_, idx) => makeTrack(idx + 1));
  const cards = buildQuickPicks({
    filter: 'all',
    filteredTracks: tracks,
    likedTracks: [],
    recentTracks: [],
    playlists: [],
  });

  const columns = chunkQuickPickColumns(cards);
  expect(columns).toHaveLength(4);
  expect(columns.every((col) => col.length === 3)).toBe(true);

  expect(chunkQuickPickColumns(cards.slice(0, 2))).toHaveLength(2);
  expect(chunkQuickPickColumns(cards.slice(0, 4))).toHaveLength(2);
  expect(chunkQuickPickColumns(cards.slice(0, 4))[0]).toHaveLength(2);
});
