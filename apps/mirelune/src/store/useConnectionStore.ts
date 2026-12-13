import { create } from 'zustand';

import {
  fetchRecentServerScans,
  fetchServerDrives,
  probeServerHealth,
  triggerServerScan,
} from '@/services/api';
import { discoverServerConnection, normalizeServerUrl } from '@/services/discovery';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';
import type {
  ConnectionMode,
  ConnectionStatus,
  LanScanProgress,
  ServerDrive,
  ServerHealth,
  ServerScanJob,
  WsStatus,
} from '@/types/music';

export interface ConnectionState {
  status: ConnectionStatus;
  wsStatus: WsStatus;
  mode: ConnectionMode;
  activeUrl: string | null;
  localIp: string | null;
  networkType: string;
  isWifi: boolean;
  health: ServerHealth | null;
  drives: ServerDrive[];
  recentScans: ServerScanJob[];
  scanProgress: LanScanProgress | null;
  lastError: string | null;
  lastCheckedAt: number | null;
  remoteScanSubmitting: boolean;

  setWsStatus: (wsStatus: WsStatus) => void;
  applyRealtimeScanUpdate: (patch: Partial<ServerScanJob> & { job_id?: string }) => void;
  connectAndScan: (opts?: { forceLanScan?: boolean }) => Promise<string | null>;
  testAndSaveUrl: (rawUrl: string, kind: 'private' | 'public') => Promise<boolean>;
  refreshServerMeta: () => Promise<void>;
  dispatchRemoteDriveScan: (drivePaths?: string[]) => Promise<ServerScanJob | null>;
  disconnect: () => void;
}

let inFlightDiscovery: Promise<string | null> | null = null;

export const useConnectionStore = create<ConnectionState>()((set, get) => ({
  status: 'idle',
  wsStatus: 'disconnected',
  mode: 'offline',
  activeUrl: null,
  localIp: null,
  networkType: 'unknown',
  isWifi: false,
  health: null,
  drives: [],
  recentScans: [],
  scanProgress: null,
  lastError: null,
  lastCheckedAt: null,
  remoteScanSubmitting: false,

  setWsStatus: (wsStatus) => set({ wsStatus }),

  applyRealtimeScanUpdate: (patch) =>
    set((state) => {
      const id = patch.id ?? patch.job_id;
      if (!id) return state;
      const idx = state.recentScans.findIndex((item) => item.id === id);
      if (idx === -1) {
        const created: ServerScanJob = {
          id,
          status: patch.status ?? 'running',
          drives_requested: patch.drives_requested ?? [],
          drives_scanned: patch.drives_scanned ?? [],
          files_found: patch.files_found ?? 0,
          tracks_indexed: patch.tracks_indexed ?? 0,
          errors_skipped: patch.errors_skipped ?? 0,
          error_message: patch.error_message ?? null,
          created_at: patch.created_at ?? new Date().toISOString(),
          started_at: patch.started_at ?? null,
          finished_at: patch.finished_at ?? null,
        };
        return { recentScans: [created, ...state.recentScans].slice(0, 6) };
      }
      const next = [...state.recentScans];
      next[idx] = { ...next[idx]!, ...patch, id };
      return { recentScans: next };
    }),

  connectAndScan: async (opts) => {
    if (inFlightDiscovery && !opts?.forceLanScan) {
      return inFlightDiscovery;
    }

    const runner = (async (): Promise<string | null> => {
      try {
        const settings = useSettingsStore.getState();
        const lowPowerMode = useSystemStore.getState().lowPowerMode;

        set({
          status: 'scanning',
          lastError: null,
          scanProgress: {
            scanned: 0,
            total: 1,
            phase: `Probing Mirelune server on :${settings.serverPort}...`,
          },
        });

        const result = await discoverServerConnection({
          port: settings.serverPort,
          privateServerUrl: settings.privateServerUrl,
          publicServerUrl: settings.publicServerUrl,
          preference: settings.connectionPreference,
          scanLan: opts?.forceLanScan ? true : settings.autoScanLanOnOpen,
          lowPowerMode,
          onProgress: (scanProgress) => set({ scanProgress }),
        });

        if (result.connected && result.url) {
          if (result.mode === 'lan') {
            settings.setPrivateServerUrl(result.url);
          }
          set({
            status: 'connected',
            mode: result.mode,
            activeUrl: result.url,
            localIp: result.localIp,
            networkType: result.networkType,
            isWifi: result.isWifi,
            health: result.health,
            scanProgress: null,
            lastError: null,
            lastCheckedAt: Date.now(),
          });
          void get().refreshServerMeta();
          return result.url;
        }

        set({
          status: 'offline',
          mode: 'offline',
          activeUrl: null,
          localIp: result.localIp,
          networkType: result.networkType,
          isWifi: result.isWifi,
          health: null,
          drives: [],
          scanProgress: null,
          lastError: result.error,
          lastCheckedAt: Date.now(),
        });
        return null;
      } catch (error) {
        set({
          status: 'offline',
          mode: 'offline',
          activeUrl: null,
          health: null,
          drives: [],
          scanProgress: null,
          lastError: error instanceof Error ? error.message : 'Network discovery error',
          lastCheckedAt: Date.now(),
        });
        return null;
      }
    })();

    inFlightDiscovery = runner;
    try {
      return await runner;
    } finally {
      if (inFlightDiscovery === runner) {
        inFlightDiscovery = null;
      }
    }
  },

  testAndSaveUrl: async (rawUrl, kind) => {
    const settings = useSettingsStore.getState();
    const normalized = normalizeServerUrl(rawUrl, settings.serverPort);
    if (!normalized) {
      if (kind === 'public') settings.setPublicServerUrl('');
      else settings.setPrivateServerUrl('');
      return false;
    }

    set({
      status: 'scanning',
      lastError: null,
      scanProgress: {
        scanned: 0,
        total: 1,
        phase: `Testing ${kind} server ${normalized}...`,
        currentHost: normalized,
      },
    });

    const health = await probeServerHealth(normalized, 3500);
    if (kind === 'public') {
      settings.setPublicServerUrl(normalized);
    } else {
      settings.setPrivateServerUrl(normalized);
    }

    if (health) {
      set({
        status: 'connected',
        mode: kind === 'public' ? 'public' : 'lan',
        activeUrl: normalized,
        health,
        scanProgress: null,
        lastError: null,
        lastCheckedAt: Date.now(),
      });
      void get().refreshServerMeta();
      return true;
    }

    set({
      status: get().activeUrl ? 'connected' : 'offline',
      scanProgress: null,
      lastError: `Could not reach Mirelune FastAPI at ${normalized}`,
      lastCheckedAt: Date.now(),
    });
    return false;
  },

  refreshServerMeta: async () => {
    const url = get().activeUrl;
    if (!url) return;
    try {
      const [health, drives, recentScans] = await Promise.all([
        probeServerHealth(url, 3000),
        fetchServerDrives(url).catch(() => []),
        fetchRecentServerScans(url, 6).catch(() => []),
      ]);
      if (health) {
        set({ health, drives, recentScans, lastCheckedAt: Date.now() });
      }
    } catch {
      // Keep existing state when transient refresh fails
    }
  },

  dispatchRemoteDriveScan: async (drivePaths) => {
    const url = get().activeUrl;
    if (!url) return null;
    set({ remoteScanSubmitting: true });
    try {
      const job = await triggerServerScan(url, drivePaths);
      await get().refreshServerMeta();
      return job;
    } catch {
      return null;
    } finally {
      set({ remoteScanSubmitting: false });
    }
  },

  disconnect: () => {
    set({
      status: 'offline',
      wsStatus: 'disconnected',
      mode: 'offline',
      activeUrl: null,
      health: null,
      drives: [],
      scanProgress: null,
    });
  },
}));
