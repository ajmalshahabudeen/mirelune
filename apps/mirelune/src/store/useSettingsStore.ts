import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import {
  DEFAULT_ADMIN_PORT,
  normalizeAdminServerUrl,
} from '@/services/admin-urls';
import {
  DEFAULT_SERVER_PORT,
  normalizeLanServerUrl,
  normalizePublicServerUrl,
} from '@/services/discovery';
import type { OfflineFolder } from '@/services/offline-songs';
import type { ConnectionPreference } from '@/types/music';

export interface SettingsState {
  hasHydrated: boolean;
  serverPort: number;
  adminPort: number;
  privateServerUrl: string;
  publicServerUrl: string;
  adminServerUrl: string;
  connectionPreference: ConnectionPreference;
  autoScanLanOnOpen: boolean;
  backgroundSyncEnabled: boolean;
  streamOnCellular: boolean;
  streamTimeoutSeconds: number;
  hapticsEnabled: boolean;
  permissionBannerDismissed: boolean;
  autoCheckUpdates: boolean;
  dismissedUpdateTag: string | null;
  offlineFolder: OfflineFolder | null;
  setOfflineFolder: (folder: OfflineFolder | null) => void;

  setHasHydrated: (hydrated: boolean) => void;
  setServerPort: (port: number) => void;
  setAdminPort: (port: number) => void;
  setPrivateServerUrl: (url: string) => void;
  setPublicServerUrl: (url: string) => void;
  setAdminServerUrl: (url: string) => void;
  setConnectionPreference: (pref: ConnectionPreference) => void;
  setAutoScanLanOnOpen: (enabled: boolean) => void;
  setBackgroundSyncEnabled: (enabled: boolean) => void;
  setStreamOnCellular: (enabled: boolean) => void;
  setStreamTimeoutSeconds: (seconds: number) => void;
  setHapticsEnabled: (enabled: boolean) => void;
  setPermissionBannerDismissed: (dismissed: boolean) => void;
  setAutoCheckUpdates: (enabled: boolean) => void;
  setDismissedUpdateTag: (tag: string | null) => void;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      hasHydrated: false,
      serverPort: DEFAULT_SERVER_PORT,
      adminPort: DEFAULT_ADMIN_PORT,
      privateServerUrl: '',
      publicServerUrl: '',
      adminServerUrl: '',
      connectionPreference: 'auto',
      autoScanLanOnOpen: true,
      backgroundSyncEnabled: true,
      streamOnCellular: true,
      streamTimeoutSeconds: 20,
      hapticsEnabled: false,
      permissionBannerDismissed: false,
      autoCheckUpdates: true,
      dismissedUpdateTag: null,
      offlineFolder: null,
      setOfflineFolder: (offlineFolder) => set({ offlineFolder }),

      setHasHydrated: (hasHydrated) => set({ hasHydrated }),
      setServerPort: (port) => {
        const clamped = Number.isFinite(port) && port > 0 && port <= 65535 ? Math.floor(port) : DEFAULT_SERVER_PORT;
        set({ serverPort: clamped });
      },
      setAdminPort: (port) => {
        const clamped = Number.isFinite(port) && port > 0 && port <= 65535 ? Math.floor(port) : DEFAULT_ADMIN_PORT;
        set({ adminPort: clamped });
      },
      setPrivateServerUrl: (url) =>
        set({ privateServerUrl: normalizeLanServerUrl(url, get().serverPort) }),
      setPublicServerUrl: (url) =>
        set({ publicServerUrl: normalizePublicServerUrl(url) }),
      setAdminServerUrl: (url) =>
        set({ adminServerUrl: url.trim() ? normalizeAdminServerUrl(url, get().adminPort) : '' }),
      setConnectionPreference: (connectionPreference) => set({ connectionPreference }),
      setAutoScanLanOnOpen: (autoScanLanOnOpen) => set({ autoScanLanOnOpen }),
      setBackgroundSyncEnabled: (backgroundSyncEnabled) => set({ backgroundSyncEnabled }),
      setStreamOnCellular: (streamOnCellular) => set({ streamOnCellular }),
      setStreamTimeoutSeconds: (seconds) =>
        set({ streamTimeoutSeconds: Math.max(5, Math.min(60, Math.round(seconds))) }),
      setHapticsEnabled: (hapticsEnabled) => set({ hapticsEnabled }),
      setPermissionBannerDismissed: (permissionBannerDismissed) => set({ permissionBannerDismissed }),
      setAutoCheckUpdates: (autoCheckUpdates) => set({ autoCheckUpdates }),
      setDismissedUpdateTag: (dismissedUpdateTag) => set({ dismissedUpdateTag }),
    }),
    {
      name: 'mirelune-settings-v1',
      version: 1,
      migrate: (persisted, version) => {
        const saved = (persisted as Partial<SettingsState> | undefined) ?? {};
        if (version < 1) {
          return {
            ...saved,
            hapticsEnabled: false,
          };
        }
        return saved;
      },
      storage: createJSONStorage(() => AsyncStorage, {
        reviver: (key, value) =>
          key === 'publicServerUrl' && typeof value === 'string'
            ? normalizePublicServerUrl(value)
            : value,
      }),
      partialize: (state) => ({
        serverPort: state.serverPort,
        adminPort: state.adminPort,
        privateServerUrl: state.privateServerUrl,
        publicServerUrl: state.publicServerUrl,
        adminServerUrl: state.adminServerUrl,
        connectionPreference: state.connectionPreference,
        autoScanLanOnOpen: state.autoScanLanOnOpen,
        backgroundSyncEnabled: state.backgroundSyncEnabled,
        streamOnCellular: state.streamOnCellular,
        streamTimeoutSeconds: state.streamTimeoutSeconds,
        hapticsEnabled: state.hapticsEnabled,
        permissionBannerDismissed: state.permissionBannerDismissed,
        autoCheckUpdates: state.autoCheckUpdates,
        dismissedUpdateTag: state.dismissedUpdateTag,
        offlineFolder: state.offlineFolder,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
