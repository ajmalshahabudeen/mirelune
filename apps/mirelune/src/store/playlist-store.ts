import { create } from 'zustand';

import storage from '@/services/playlist-storage';
import type { Track, UserPlaylist } from '@/types/music';

const key = 'mirelune-playlists-v1';

interface PlaylistData {
  playlists: UserPlaylist[];
  tracks: Record<string, Track>;
}

interface PlaylistState extends PlaylistData {
  status: 'loading' | 'ready' | 'error';
  saving: boolean;
  error: string | null;
  load: (legacy?: UserPlaylist[]) => Promise<void>;
  createPlaylist: (name: string, track?: Track | Track[]) => Promise<boolean>;
  renamePlaylist: (id: string, name: string) => Promise<boolean>;
  deletePlaylist: (id: string) => Promise<boolean>;
  addTrackToPlaylist: (id: string, track: Track) => Promise<boolean>;
  addTracksToPlaylist: (id: string, songs: Track[], copies?: Map<string, Track>) => Promise<boolean>;
  removeDeletedTracks: (ids: Set<string>) => Promise<boolean>;
  removeTrackFromPlaylist: (id: string, trackId: string, copies?: Map<string, Track>) => Promise<boolean>;
}

export const usePlaylistStore = create<PlaylistState>((set, get) => {
  // Commit the membership and its offline metadata in the same SQLite write.
  async function save(playlists: UserPlaylist[], added: Track[] = []) {
    const state = get();
    if (state.status !== 'ready' || state.saving) return false;
    set({ saving: true, error: null });
    const tracks: Record<string, Track> = {};
    const incoming = new Map(added.map((track) => [track.id, track]));
    for (const playlist of playlists) {
      for (const id of playlist.trackIds) {
        const track = incoming.get(id) ?? state.tracks[id];
        if (track) tracks[id] = track;
      }
    }
    try {
      await storage.setItem(key, JSON.stringify({ playlists, tracks }));
      set({ playlists, tracks, saving: false });
      return true;
    } catch {
      set({ saving: false, error: 'Could not save playlists on this device. Try again.' });
      return false;
    }
  }

  function update(id: string, changes: Partial<UserPlaylist>, tracks?: Track[]) {
    return save(
      get().playlists.map((pl) =>
        pl.id === id ? { ...pl, ...changes, updatedAt: Date.now() } : pl,
      ),
      tracks,
    );
  }

  return {
    playlists: [],
    tracks: {},
    status: 'loading',
    saving: false,
    error: null,
    load: async (legacy = get().playlists) => {
      set({ status: 'loading', error: null, playlists: legacy });
      try {
        const saved = await storage.getItem(key);
        const data: PlaylistData =
          saved === null ? { playlists: legacy, tracks: {} } : JSON.parse(saved);
        if (!Array.isArray(data.playlists) || !data.tracks) {
          throw new Error('Invalid playlist data');
        }
        if (saved === null && legacy.length) await storage.setItem(key, JSON.stringify(data));
        set({ playlists: data.playlists, tracks: data.tracks, status: 'ready' });
      } catch {
        set({ status: 'error', error: 'Could not open playlists on this device.' });
      }
    },
    createPlaylist: async (name, track) => {
      if (!name.trim()) return false;
      const songs = Array.isArray(track) ? track : track ? [track] : [];
      const now = Date.now();
      const playlist: UserPlaylist = {
        id: `pl-${now}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim(),
        trackIds: [...new Set(songs.map((song) => song.id))],
        createdAt: now,
        updatedAt: now,
      };
      return save([playlist, ...get().playlists], songs);
    },
    renamePlaylist: async (id, name) => {
      if (!name.trim()) return false;
      return update(id, { name: name.trim() });
    },
    deletePlaylist: (id) => save(get().playlists.filter((pl) => pl.id !== id)),
    addTrackToPlaylist: (id, track) => get().addTracksToPlaylist(id, [track]),
    addTracksToPlaylist: async (id, songs, copies) => {
      const pl = get().playlists.find((item) => item.id === id);
      if (!pl) return false;
      const included = new Set(pl.trackIds.map((key) => copies?.get(key)?.id ?? key));
      const additions = songs.filter((song) => {
        if (included.has(song.id)) return false;
        included.add(song.id);
        return true;
      });
      if (!additions.length) return true;
      return update(id, { trackIds: [...pl.trackIds, ...additions.map((t) => t.id)] }, additions);
    },
    removeDeletedTracks: async (ids) => {
      if (!get().playlists.some((pl) => pl.trackIds.some((id) => ids.has(id)))) return true;
      return save(get().playlists.map((pl) => ({
        ...pl, trackIds: pl.trackIds.filter((id) => !ids.has(id)),
      })));
    },
    removeTrackFromPlaylist: async (id, trackId, copies) => {
      const pl = get().playlists.find((item) => item.id === id);
      if (!pl) return false;
      return update(id, {
        trackIds: pl.trackIds.filter((item) => item !== trackId && copies?.get(item)?.id !== trackId),
      });
    },
  };
});
