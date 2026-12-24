import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform, Share } from 'react-native';

import { buildStreamUrl } from '@/services/api';
import { offlineFileName } from '@/services/offline-songs';
import { songLink } from '@/services/song-links';
import type { Track } from '@/types/music';

export async function shareSongLink(track: Track) {
  const link = songLink(track);
  if (Platform.OS === 'web') {
    await navigator.share({ title: track.title, text: link });
    return;
  }
  await Share.share(Platform.OS === 'ios' ? { url: link } : { title: track.title, message: link });
}

// Android may return from the chooser before the recipient reads the file.
// Keep successful shares in cache for a day, separate from permanent offline saves.
export function cleanSharedFiles() {
  if (Platform.OS === 'web') return;
  try {
    const root = new Directory(Paths.cache, 'song-shares');
    if (!root.exists) return;
    for (const entry of root.list()) {
      if (entry instanceof Directory && Number(entry.name) < Date.now() - 86400000) {
        entry.delete();
      }
    }
  } catch {
    // The OS can also reclaim cache files at any time.
  }
}

const audioTypes: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  aiff: 'audio/aiff',
  wma: 'audio/x-ms-wma',
  amr: 'audio/amr',
  mid: 'audio/midi',
};

export async function shareSongFile(
  track: Track,
  server: string | null,
  signal: AbortSignal,
  progress: (percent: number) => void,
) {
  if (Platform.OS === 'web' || !(await Sharing.isAvailableAsync())) {
    throw new Error('File sharing is unavailable on this device.');
  }
  const folder = new Directory(Paths.cache, 'song-shares', String(Date.now()));
  const file = new File(folder, offlineFileName(track));
  folder.create({ intermediates: true });
  try {
    if (track.source === 'server') {
      const id = track.serverTrackId;
      if (
        !server ||
        !id ||
        !Number.isSafeInteger(id) ||
        id < 1 ||
        track.uri !== buildStreamUrl(server, id)
      ) {
        throw new Error('Reconnect to the song’s server and try again.');
      }
      await File.downloadFileAsync(track.uri, file, {
        signal,
        onProgress: ({ bytesWritten, totalBytes }) => {
          if (totalBytes > 0 && !signal.aborted) {
            progress(Math.min(100, Math.round((bytesWritten / totalBytes) * 100)));
          }
        },
      });
    } else {
      await new File(track.uri).copy(file);
    }
    if (signal.aborted) throw new Error('Sharing cancelled.');
    if (!file.size || (track.sizeBytes && track.sizeBytes > 0 && file.size !== track.sizeBytes)) {
      throw new Error('Could not prepare the entire audio file.');
    }
    const ext = file.name.split('.').pop()!.toLowerCase();
    await Sharing.shareAsync(file.uri, {
      dialogTitle: 'Share ' + track.title,
      ...(Platform.OS === 'android' && { mimeType: audioTypes[ext] ?? 'audio/*' }),
    });
  } catch (error) {
    try {
      folder.delete();
    } catch {
      // A failed transfer may already have been cleaned up.
    }
    throw error;
  }
}
