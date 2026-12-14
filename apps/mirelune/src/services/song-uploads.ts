import type { DocumentPickerAsset } from 'expo-document-picker';

import type { ServerDrive, Track } from '@/types/music';

export interface UploadSong {
  key: string;
  asset: DocumentPickerAsset;
  title: string;
  subtitle: string;
  duration?: number | null;
}

export function deviceSong(track: Track): UploadSong {
  const name = track.fileName || track.title + track.extension;
  return {
    key: track.uri,
    title: track.title,
    subtitle: track.artist,
    duration: track.durationSeconds,
    asset: {
      name,
      uri: track.uri,
      size: track.sizeBytes ?? undefined,
      lastModified: track.creationTime ?? 0,
    },
  };
}

export function pickedSong(asset: DocumentPickerAsset): UploadSong {
  return {
    key: asset.file ? JSON.stringify([asset.name, asset.size, asset.lastModified]) : asset.uri,
    title: asset.name,
    subtitle: 'From Files',
    asset,
  };
}

export function uploadDestinations(drives: ServerDrive[]) {
  // Older servers ignore the destination field and always upload to S3.
  return drives.filter(
    (drive) =>
      drive.readable && drive.writable && (drive.upload_path || drive.kind === 's3_bucket'),
  );
}

export function destinationPath(drive: ServerDrive) {
  return (drive.upload_path ?? drive.mount_path).replace(
    /^\/drives\/([a-z])\//i,
    (_, letter: string) => letter.toUpperCase() + ':/',
  );
}

export function selectionSize(songs: UploadSong[]) {
  return songs.reduce((sum, song) => sum + (song.asset.size ?? 0), 0);
}

// One request per file keeps memory bounded and makes partial failure retries unambiguous.
export async function sendSelection(
  songs: UploadSong[],
  send: (song: UploadSong, report: (percent: number) => void) => Promise<string | null>,
  onProgress: (index: number, percent: number) => void,
  signal: AbortSignal,
) {
  const sent = new Set<string>();
  const errors: string[] = [];
  for (const [index, song] of songs.entries()) {
    if (signal.aborted) break;
    onProgress(index, 0);
    try {
      const error = await send(song, (percent) => onProgress(index, percent));
      if (error) errors.push(song.asset.name + ' — ' + error);
      else sent.add(song.key);
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Connection lost. Please retry.');
      break;
    }
  }
  return { sent, errors };
}
