import { create } from 'zustand';

import { notifyPlaylistMutation } from '@/services/library-sync-bridge';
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
  applySyncedPlaylists: (playlists: UserPlaylist[], tracks: Record<string, Track>) => Promise<boolean>;
}

export const usePlaylistStore = create<PlaylistState>((set, get) => {
  async function waitUntilSettled(): Promise<boolean> {
    if (get().status === 'ready' && !get().saving) return true;
    if (get().status === 'error') return false;
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        unsub();
        resolve(get().status === 'ready' && !get().saving);
      }, 4000);
      const unsub = usePlaylistStore.subscribe((state) => {
        if (state.status === 'error') {
          clearTimeout(timeout);
          unsub();
          resolve(false);
        } else if (state.status === 'ready' && !state.saving) {
          clearTimeout(timeout);
          unsub();
          resolve(true);
        }
      });
    });
  }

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
      const ok = await save([playlist, ...get().playlists], songs);
      if (ok) {
        notifyPlaylistMutation({ kind: 'create', playlist, tracks: songs });
      }
      return ok;
    },
    renamePlaylist: async (id, name) => {
      if (!name.trim()) return false;
      const ok = await update(id, { name: name.trim() });
      if (ok) {
        const updated = get().playlists.find((pl) => pl.id === id);
        if (updated) notifyPlaylistMutation({ kind: 'rename', playlist: updated });
      }
      return ok;
    },
    deletePlaylist: async (id) => {
      const ok = await save(get().playlists.filter((pl) => pl.id !== id));
      if (ok) {
        notifyPlaylistMutation({ kind: 'delete', playlistId: id });
      }
      return ok;
    },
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
      const ok = await update(
        id,
        { trackIds: [...pl.trackIds, ...additions.map((t) => t.id)] },
        additions,
      );
      if (ok) {
        const updated = get().playlists.find((item) => item.id === id);
        if (updated) {
          notifyPlaylistMutation({ kind: 'addTracks', playlist: updated, added: additions });
        }
      }
      return ok;
    },
    removeDeletedTracks: async (ids) => {
      const affected = get().playlists.filter((pl) => pl.trackIds.some((id) => ids.has(id)));
      if (!affected.length) return true;
      const tracksSnapshot = { ...get().tracks };
      const ok = await save(
        get().playlists.map((pl) => ({
          ...pl,
          trackIds: pl.trackIds.filter((id) => !ids.has(id)),
        })),
      );
      if (ok) {
        const removedServerIds = [...ids].filter((id) => id.startsWith('srv:'));
        if (removedServerIds.length) {
          notifyPlaylistMutation({
            kind: 'bulkRemoveTracks',
            playlistIds: affected.map((pl) => pl.id),
            removedIds: removedServerIds,
            tracksSnapshot,
          });
        }
      }
      return ok;
    },
    removeTrackFromPlaylist: async (id, trackId, copies) => {
      const pl = get().playlists.find((item) => item.id === id);
      if (!pl) return false;
      const tracksSnapshot = { ...get().tracks };
      const removedIds = pl.trackIds.filter(
        (item) => item === trackId || copies?.get(item)?.id === trackId,
      );
      const ok = await update(id, {
        trackIds: pl.trackIds.filter((item) => item !== trackId && copies?.get(item)?.id !== trackId),
      });
      if (ok && removedIds.length) {
        const updated = get().playlists.find((item) => item.id === id);
        if (updated) {
          notifyPlaylistMutation({
            kind: 'removeTrack',
            playlist: updated,
            removedIds,
            tracksSnapshot,
          });
        }
      }
      return ok;
    },
    applySyncedPlaylists: async (playlists, incomingTracks) => {
      const ready = await waitUntilSettled();
      if (!ready) return false;
      const state = get();
      set({ saving: true, error: null });
      const tracks: Record<string, Track> = {};
      for (const pl of playlists) {
        for (const id of pl.trackIds) {
          const track = incomingTracks[id] ?? state.tracks[id];
          if (track) tracks[id] = track;
        }
      }
      try {
        await storage.setItem(key, JSON.stringify({ playlists, tracks }));
        set({ playlists, tracks, saving: false });
        return true;
      } catch {
        set({ saving: false, error: 'Could not save synced playlists on this device. Try again.' });
        return false;
      }
    },
  };
});
