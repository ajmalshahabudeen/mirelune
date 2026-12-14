import { useCallback, useEffect, useRef, useState } from 'react';

import {
  applyDownloadProgress,
  downloadError,
  downloadHistory,
  type DownloadHistory,
  type DownloadJob,
} from '@/services/music-downloads';
import { mobileRealtimeSync } from '@/services/realtime';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';

export function useDownloadHistory(server: string) {
  const connected = useConnectionStore((s) => s.wsStatus === 'connected');
  const [history, setHistory] = useState<DownloadHistory | null>(null);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(50);
  const pending = useRef<AbortController | null>(null);
  const lastSaved = useRef<string | null>(null);
  const active = history?.jobs.some((job) => !job.finished_at);

  const refresh = useCallback(async () => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    try {
      const result = await downloadHistory(server, limit, controller.signal);
      if (controller.signal.aborted) return;
      const saved = result.jobs.find((job) => job.status === 'completed');
      if (saved && saved.id !== lastSaved.current) {
        lastSaved.current = saved.id;
        if (useConnectionStore.getState().wsStatus !== 'connected') {
          void useLibraryStore.getState().syncServerTracks();
        }
      }
      setHistory(result);
      setError('');
    } catch (cause) {
      if (!controller.signal.aborted) setError(downloadError(cause));
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, [limit, server]);

  useEffect(() => {
    let timer = setTimeout(refresh, 0);
    const unsubscribe = mobileRealtimeSync.subscribeDownloads(({ type, data }) => {
      if (type === 'download.progress' && data.status !== 'completed' && data.status !== 'failed') {
        setHistory((current) => current && applyDownloadProgress(current, data));
        return;
      }
      // Reconcile on reconnect, queue changes, and terminal events, including other clients.
      clearTimeout(timer);
      timer = setTimeout(refresh, 200);
    });
    return () => {
      clearTimeout(timer);
      unsubscribe();
      pending.current?.abort();
    };
  }, [refresh]);

  useEffect(() => {
    if (!active && connected) return;
    const timer = setInterval(
      () => {
        if (!pending.current) void refresh();
      },
      connected ? 15000 : 4000,
    );
    return () => clearInterval(timer);
  }, [active, connected, refresh]);

  function queued(jobs: DownloadJob[]) {
    const ids = new Set(jobs.map((job) => job.id));
    setHistory((prev) => ({
      more: prev?.more ?? false,
      jobs: [...jobs, ...(prev?.jobs.filter((job) => !ids.has(job.id)) ?? [])],
    }));
    void refresh();
  }

  return {
    history,
    error,
    refresh,
    queued,
    loadMore: () => setLimit((n) => n + 50),
  };
}
