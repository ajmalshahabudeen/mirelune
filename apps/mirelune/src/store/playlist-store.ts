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
  createPlaylist: (name: string, track?: Track) => Promise<boolean>;
  renamePlaylist: (id: string, name: string) => Promise<boolean>;
  deletePlaylist: (id: string) => Promise<boolean>;
  addTrackToPlaylist: (id: string, track: Track) => Promise<boolean>;
  removeTrackFromPlaylist: (id: string, trackId: string, copies?: Map<string, Track>) => Promise<boolean>;
}

export const usePlaylistStore = create<PlaylistState>((set, get) => {
  // Commit the membership and its offline metadata in the same SQLite write.
  async function save(playlists: UserPlaylist[], added?: Track) {
    const state = get();
    if (state.status !== 'ready' || state.saving) return false;
    set({ saving: true, error: null });
    const tracks: Record<string, Track> = {};
    for (const playlist of playlists) {
      for (const id of playlist.trackIds) {
        const track = added?.id === id ? added : state.tracks[id];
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

  function update(id: string, changes: Partial<UserPlaylist>, track?: Track) {
    return save(
      get().playlists.map((pl) =>
        pl.id === id ? { ...pl, ...changes, updatedAt: Date.now() } : pl,
      ),
      track,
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
      const now = Date.now();
      const playlist: UserPlaylist = {
        id: `pl-${now}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim(),
        trackIds: track ? [track.id] : [],
        createdAt: now,
        updatedAt: now,
      };
      return save([playlist, ...get().playlists], track);
    },
    renamePlaylist: async (id, name) => {
      if (!name.trim()) return false;
      return update(id, { name: name.trim() });
    },
    deletePlaylist: (id) => save(get().playlists.filter((pl) => pl.id !== id)),
    addTrackToPlaylist: async (id, track) => {
      const pl = get().playlists.find((item) => item.id === id);
      if (!pl || pl.trackIds.includes(track.id)) return false;
      return update(id, { trackIds: [...pl.trackIds, track.id] }, track);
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
