import ReconnectingWebSocket from 'partysocket/ws';

import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import type { ServerScanJob } from '@/types/music';

interface RealtimeServerEvent {
  id: string;
  type: string;
  source: string;
  ts: string;
  data: Record<string, unknown>;
}

function buildWebSocketUrl(baseHttpUrl: string): string {
  const clean = baseHttpUrl.trim().replace(/\/+$/, '');
  const wsBase = clean.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
  return `${wsBase}/ws?client=mobile`;
}

class MobileRealtimeSync {
  private socket: ReconnectingWebSocket | null = null;
  private currentBaseUrl: string | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  connect(baseUrl: string | null): void {
    const clean = baseUrl?.trim() || null;
    if (!clean) {
      this.disconnect();
      return;
    }
    if (this.currentBaseUrl === clean && this.socket) {
      return;
    }

    this.disconnect();
    this.currentBaseUrl = clean;

    const wsUrl = buildWebSocketUrl(clean);
    useConnectionStore.getState().setWsStatus('connecting');

    const socket = new ReconnectingWebSocket(wsUrl, [], {
      minReconnectionDelay: 1200,
      maxReconnectionDelay: 12000,
      connectionTimeout: 4500,
    });
    this.socket = socket;

    socket.addEventListener('open', () => {
      if (this.socket !== socket) return;
      useConnectionStore.getState().setWsStatus('connected');
    });

    socket.addEventListener('close', () => {
      if (this.socket !== socket) return;
      useConnectionStore.getState().setWsStatus('reconnecting');
    });

    socket.addEventListener('error', () => {
      if (this.socket !== socket) return;
      useConnectionStore.getState().setWsStatus('reconnecting');
    });

    socket.addEventListener('message', (msgEvent) => {
      if (this.socket !== socket || typeof msgEvent.data !== 'string') return;
      try {
        const ev = JSON.parse(msgEvent.data) as RealtimeServerEvent;
        if (!ev || typeof ev.type !== 'string') return;
        this.handleEvent(ev);
      } catch {
        // Ignore malformed frame
      }
    });
  }

  disconnect(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore socket close error
      }
      this.socket = null;
    }
    this.currentBaseUrl = null;
    useConnectionStore.getState().setWsStatus('disconnected');
  }

  private scheduleLibraryRefresh(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void useLibraryStore.getState().syncServerTracks();
      void useConnectionStore.getState().refreshServerMeta();
    }, 350);
  }

  private handleEvent(ev: RealtimeServerEvent): void {
    if (ev.type === 'heartbeat' || ev.type === 'pong') {
      return;
    }

    if (ev.type === 'hello') {
      const latestScan = ev.data.latest_scan as (Partial<ServerScanJob> & { id?: string }) | null;
      if (latestScan?.id) {
        useConnectionStore.getState().applyRealtimeScanUpdate(latestScan);
      }
      return;
    }

    if (ev.type === 'scan.progress' || ev.type === 'scan.status') {
      const patch = ev.data as Partial<ServerScanJob> & { job_id?: string };
      useConnectionStore.getState().applyRealtimeScanUpdate(patch);
      if (patch.status === 'completed' || patch.status === 'failed') {
        this.scheduleLibraryRefresh();
      }
      return;
    }

    if (
      ev.type === 'tracks.updated' ||
      ev.type === 'tracks.purged' ||
      ev.type === 'tracks.db_changed' ||
      ev.type === 'upload.completed' ||
      ev.type === 's3.updated'
    ) {
      this.scheduleLibraryRefresh();
    }
  }
}

export const mobileRealtimeSync = new MobileRealtimeSync();
