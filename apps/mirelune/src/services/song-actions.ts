import { isAxiosError } from 'axios';
import { Asset } from 'expo-media-library';
import { Platform } from 'react-native';

import { buildStreamUrl, createApiClient } from '@/services/api';
import { isTrackVisible } from '@/services/device-library';
import { removeOfflineSong } from '@/services/offline-songs';
import { usePlaylistStore } from '@/store/playlist-store';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { Track } from '@/types/music';

interface DeleteResult {
  deleted_ids: number[];
  errors: { id: number; error: string }[];
}

export function isDeletionCode(code: string) {
  return /^[1-6]{6}$/.test(code) && new Set(code).size === 6;
}

export async function deleteSongs(songs: Track[], code: string) {
  const library = useLibraryStore.getState();
  const remote = songs.filter((song) => song.source === 'server');
  const local = songs.filter((song) => song.source === 'device');
  const removed: Track[] = [];
  const failures: string[] = [];
  const currentFiles = new Map(library.localTracks.map((track) => [track.id, track]));
  const changed = local.some((song) => {
    const current = currentFiles.get(song.id);
    return !current || current.uri !== song.uri || current.assetId !== song.assetId ||
      current.fileName !== song.fileName;
  });
  if (changed || songs.some((song) => !isTrackVisible(song, library) || library.savingOffline.has(song.id))) {
    throw new Error('The selection changed. Review the songs and try again.');
  }
  if (remote.length) {
    if (!isDeletionCode(code)) throw new Error('Use each digit from 1 to 6 once.');
    const url = library.serverUrl;
    if (!url || remote.some((song) => !song.serverTrackId || !song.filePath ||
        song.uri !== buildStreamUrl(url, song.serverTrackId))) {
      throw new Error('Server changed. Refresh the library and select the songs again.');
    }
    // Check authorization before any device file is touched in a mixed selection.
    try {
      const { data } = await createApiClient(url, 120000).post<DeleteResult>('/api/tracks/delete', {
        code,
        tracks: remote.map((track) => ({ id: track.serverTrackId, file_path: track.filePath })),
      });
      const deleted = new Set(data.deleted_ids);
      const errors = new Map(data.errors.map(({ id, error }) => [id, error]));
      for (const song of remote) {
        if (deleted.has(song.serverTrackId!)) removed.push(song);
        else failures.push(song.title + ' — ' + (errors.get(song.serverTrackId!) ?? 'Server deletion failed'));
      }
    } catch (error) {
      void library.syncServerTracks();
      const detail = isAxiosError(error) && error.response?.data?.detail;
      throw new Error(typeof detail === 'string' ? detail : 'Could not confirm server deletion. Refresh and retry.');
    }
  }

  const assets = local.filter((song) => song.assetId);
  let deviceCanceled = false;
  if (assets.length) {
    try {
      // Older Android providers swallow individual failures in bulk deletes.
      if (Platform.OS === 'android' && Platform.Version < 30) {
        for (const song of assets) {
          await new Asset(song.assetId!).delete();
          removed.push(song);
        }
      } else {
        // Stay within the platform's limit for one MediaStore confirmation.
        for (let i = 0; i < assets.length; i += 1000) {
          const batch = assets.slice(i, i + 1000);
          await Asset.delete(batch.map((song) => new Asset(song.assetId!)));
          removed.push(...batch);
        }
      }
    } catch {
      deviceCanceled = true;
      failures.push('Device deletion canceled or denied.');
    }
  }
  for (const song of local) {
    if (deviceCanceled || song.assetId) continue;
    try {
      await removeOfflineSong(song);
      removed.push(song);
    } catch {
      failures.push(song.title + ' — Could not remove the saved file.');
    }
  }
  if (removed.length) {
    library.forgetDeleted(removed);
    const cleaned = await usePlaylistStore.getState().removeDeletedTracks(new Set(removed.map((t) => t.id)));
    if (!cleaned) failures.push('Could not update saved playlists.');
  }
  if (local.length) {
    void library.checkLocalPermissionAndScan({ force: true }).catch(() => {
      useLibraryStore.setState({ localError: 'Could not refresh device songs. Check media access.' });
    });
  }
  return { removed, failures };
}

export async function saveSongsOffline(songs: Track[], report: (current: number, total: number) => void) {
  const remote = songs.filter((song) => song.source === 'server');
  const failed: Track[] = [];
  for (const [i, track] of remote.entries()) {
    report(i + 1, remote.length);
    try {
      await useLibraryStore.getState().saveOffline(track);
      const state = useLibraryStore.getState();
      if (!state.offlineCopies.has(track.id) && !state.matchOffline(track)) failed.push(track);
    } catch {
      failed.push(track);
    }
  }
  return failed;
}
