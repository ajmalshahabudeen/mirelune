import { notifyRealtimeLibraryUpdate } from '@/services/library-sync-bridge';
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

const MIN_RETRY_DELAY_MS = 1500;
const MAX_RETRY_DELAY_MS = 15000;
const CONNECT_TIMEOUT_MS = 5000;

class MobileRealtimeSync {
  private downloadListeners = new Set<(event: RealtimeServerEvent) => void>();

  subscribeDownloads(listener: (event: RealtimeServerEvent) => void) {
    this.downloadListeners.add(listener);
    return () => {
      this.downloadListeners.delete(listener);
    };
  }

  private socket: WebSocket | null = null;
  private currentBaseUrl: string | null = null;
  private intentionalClose = false;
  private retryCount = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  connect(baseUrl: string | null): void {
    const clean = baseUrl?.trim() || null;
    if (!clean) {
      this.disconnect();
      return;
    }
    if (typeof WebSocket === 'undefined') {
      return;
    }
    if (this.currentBaseUrl === clean && (this.socket || this.reconnectTimer)) {
      return;
    }

    this.disconnect();
    this.currentBaseUrl = clean;
    this.intentionalClose = false;
    this.retryCount = 0;
    this.openSocket();
  }

  private openSocket(): void {
    const baseUrl = this.currentBaseUrl;
    if (!baseUrl || this.intentionalClose || typeof WebSocket === 'undefined') {
      return;
    }

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    let wsUrl: string;
    try {
      wsUrl = buildWebSocketUrl(baseUrl);
      if (!/^wss?:\/\//i.test(wsUrl)) {
        return;
      }
    } catch {
      return;
    }

    useConnectionStore.getState().setWsStatus(this.retryCount > 0 ? 'reconnecting' : 'connecting');

    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = socket;
    this.connectTimer = setTimeout(() => {
      if (this.socket !== socket) return;
      if (socket.readyState === WebSocket.CONNECTING) {
        try {
          socket.close();
        } catch {
          // Ignore close error on timed-out socket
        }
      }
    }, CONNECT_TIMEOUT_MS);

    socket.onopen = () => {
      if (this.socket !== socket || this.intentionalClose) return;
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.retryCount = 0;
      useConnectionStore.getState().setWsStatus('connected');
    };

    socket.onmessage = (msgEvent) => {
      if (this.socket !== socket || this.intentionalClose) return;
      if (typeof msgEvent?.data !== 'string') return;
      try {
        const ev = JSON.parse(msgEvent.data) as RealtimeServerEvent;
        if (!ev || typeof ev.type !== 'string') return;
        this.handleEvent(ev);
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onerror = () => {
      if (this.socket !== socket || this.intentionalClose) return;
      useConnectionStore.getState().setWsStatus('reconnecting');
    };

    socket.onclose = () => {
      if (this.connectTimer) {
        clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      if (this.socket !== socket) return;
      this.socket = null;
      if (this.intentionalClose) {
        useConnectionStore.getState().setWsStatus('disconnected');
        return;
      }
      useConnectionStore.getState().setWsStatus('reconnecting');
      if (this.retryCount === 0) void useConnectionStore.getState().checkServer();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.intentionalClose || !this.currentBaseUrl) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    const delay = Math.min(
      MAX_RETRY_DELAY_MS,
      Math.round(MIN_RETRY_DELAY_MS * Math.pow(1.4, this.retryCount)),
    );
    this.retryCount += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  disconnect(): void {
    this.intentionalClose = true;
    this.currentBaseUrl = null;
    this.retryCount = 0;

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }

    const active = this.socket;
    this.socket = null;
    if (active) {
      active.onopen = null;
      active.onmessage = null;
      active.onerror = null;
      active.onclose = null;
      try {
        active.close();
      } catch {
        // Ignore socket close error
      }
    }

    useConnectionStore.getState().setWsStatus('disconnected');
  }

  private scheduleLibraryRefresh(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void useLibraryStore.getState().syncServerTracks().catch(() => {});
      void useConnectionStore.getState().refreshServerMeta().catch(() => {});
    }, 350);
  }

  private handleEvent(ev: RealtimeServerEvent): void {
    if (ev.type === 'download.progress' || ev.type === 'downloads.updated' || ev.type === 'hello') {
      for (const listener of this.downloadListeners) listener(ev);
    }
    if (ev.type === 'heartbeat' || ev.type === 'pong') {
      return;
    }

    if (ev.type === 'hello') {
      // A folder may have changed while the app was backgrounded or disconnected.
      if (!useLibraryStore.getState().serverLoading) this.scheduleLibraryRefresh();
      notifyRealtimeLibraryUpdate();
      const latestScan = ev.data?.latest_scan as (Partial<ServerScanJob> & { id?: string }) | null;
      if (latestScan?.id) {
        useConnectionStore.getState().applyRealtimeScanUpdate(latestScan);
      }
      return;
    }

    if (
      ev.type === 'library.user_updated' ||
      (ev.type === 'db.changed' && ev.data?.table === 'user_library')
    ) {
      notifyRealtimeLibraryUpdate(ev.data?.user_id, ev.data?.client_id);
      return;
    }

    if (ev.type === 'scan.progress' || ev.type === 'scan.status') {
      const patch = (ev.data ?? {}) as Partial<ServerScanJob> & { job_id?: string };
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
