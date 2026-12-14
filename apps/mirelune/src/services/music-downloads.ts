import { isAxiosError } from 'axios';

import { createApiClient } from './api';

export interface PreviewSong {
  id: string;
  title: string;
  artist: string | null;
  duration: number | null;
}

export interface DownloadPreview {
  preview_id: string;
  kind: 'playlist' | 'single';
  title: string | null;
  songs: PreviewSong[];
  skipped: number;
}

export interface DownloadJob {
  id: string;
  title: string;
  artist: string | null;
  destination: string;
  status: 'queued' | 'downloading' | 'processing' | 'saving' | 'completed' | 'failed';
  progress: number;
  error: string | null;
  finished_at: string | null;
  track_id: number | null;
}

export interface DownloadHistory {
  jobs: DownloadJob[];
  more: boolean;
}

export async function analyzeMusic(server: string, url: string, signal: AbortSignal) {
  const { data } = await createApiClient(server, 120000).post<DownloadPreview>(
    '/api/downloads/analyze',
    { url: url.trim() },
    { signal },
  );
  return data;
}

export async function queueMusic(server: string, preview: DownloadPreview, selected: Set<string>) {
  const { data } = await createApiClient(server, 60000).post<{ jobs: DownloadJob[] }>(
    '/api/downloads',
    {
      preview_id: preview.preview_id,
      video_ids: preview.songs.filter((song) => selected.has(song.id)).map((song) => song.id),
    },
  );
  return data.jobs;
}

export async function downloadHistory(server: string, limit: number, signal: AbortSignal) {
  const client = createApiClient(server);
  const jobs = new Map<string, DownloadJob>();
  const pageSize = 1000;
  let more = false;
  for (let offset = 0; offset < limit; offset += pageSize) {
    const { data } = await client.get<DownloadHistory>('/api/downloads', {
      params: { limit: Math.min(pageSize, limit - offset), offset },
      signal,
    });
    for (const job of data.jobs) jobs.set(job.id, job);
    more = data.more;
    if (!more) break;
  }
  return { jobs: [...jobs.values()], more };
}

export function downloadError(error: unknown) {
  const detail = isAxiosError(error) && error.response?.data?.detail;
  return typeof detail === 'string'
    ? detail
    : 'Could not reach the downloader. Check your server and try again.';
}

export function applyDownloadProgress(history: DownloadHistory, data: Record<string, unknown>) {
  const { id, progress, status } = data;
  if (
    typeof progress !== 'number' ||
    !Number.isFinite(progress) ||
    (status !== 'downloading' && status !== 'processing' && status !== 'saving')
  )
    return history;

  return {
    ...history,
    jobs: history.jobs.map((job): DownloadJob =>
      job.id === id && !job.finished_at && progress >= job.progress
        ? { ...job, progress: Math.min(99, progress), status }
        : job,
    ),
  };
}
