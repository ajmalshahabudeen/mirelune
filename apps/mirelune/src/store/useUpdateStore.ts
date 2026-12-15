import { create } from 'zustand';

import {
  cancelActiveUpdateDownload,
  downloadAndInstallUpdate,
  fetchLatestGitHubReleaseUpdate,
  getInstalledAppVersion,
  type AvailableAppUpdate,
  type UpdateDownloadProgress,
} from '@/services/app-updates';
import { useSettingsStore } from '@/store/useSettingsStore';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'installing'
  | 'error';

export interface CheckForUpdatesOptions {
  silent?: boolean;
  ignoreDismissed?: boolean;
}

export interface UpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  availableUpdate: AvailableAppUpdate | null;
  progress: UpdateDownloadProgress | null;
  lastCheckedAt: number | null;
  error: string | null;
  modalVisible: boolean;

  checkForUpdates: (options?: CheckForUpdatesOptions) => Promise<AvailableAppUpdate | null>;
  installAvailableUpdate: () => Promise<void>;
  cancelDownload: () => void;
  openModal: () => void;
  closeModal: (skipThisVersion?: boolean) => void;
}

let inFlightCheck: Promise<AvailableAppUpdate | null> | null = null;
let inFlightInstall: Promise<void> | null = null;

function describeUpdateError(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }
  return 'Could not check GitHub Releases for updates.';
}

export const useUpdateStore = create<UpdateState>()((set, get) => ({
  status: 'idle',
  currentVersion: getInstalledAppVersion(),
  availableUpdate: null,
  progress: null,
  lastCheckedAt: null,
  error: null,
  modalVisible: false,

  checkForUpdates: async (options) => {
    const silent = options?.silent ?? false;
    const ignoreDismissed = options?.ignoreDismissed ?? false;

    if (inFlightCheck) {
      return inFlightCheck;
    }

    const currentStatus = get().status;
    if (currentStatus === 'downloading' || currentStatus === 'installing') {
      return get().availableUpdate;
    }

    const task = (async (): Promise<AvailableAppUpdate | null> => {
      set({
        status: 'checking',
        error: silent ? get().error : null,
      });

      try {
        const { currentVersion, update } = await fetchLatestGitHubReleaseUpdate();
        const dismissedTag = useSettingsStore.getState().dismissedUpdateTag;

        if (!update) {
          set({
            status: 'up-to-date',
            currentVersion,
            availableUpdate: null,
            progress: null,
            lastCheckedAt: Date.now(),
            error: null,
          });
          return null;
        }

        const shouldPrompt = ignoreDismissed || dismissedTag !== update.tagName;
        set({
          status: 'available',
          currentVersion,
          availableUpdate: update,
          progress: null,
          lastCheckedAt: Date.now(),
          error: null,
          modalVisible: shouldPrompt ? true : get().modalVisible,
        });
        return update;
      } catch (error) {
        if (silent) {
          set({
            status: get().availableUpdate ? 'available' : 'idle',
          });
          return get().availableUpdate;
        }
        set({
          status: 'error',
          error: describeUpdateError(error),
        });
        return null;
      } finally {
        inFlightCheck = null;
      }
    })();

    inFlightCheck = task;
    return task;
  },

  installAvailableUpdate: async () => {
    if (inFlightInstall) {
      return inFlightInstall;
    }
    const update = get().availableUpdate;
    if (!update) return;

    const task = (async () => {
      set({
        status: 'downloading',
        progress: {
          bytesWritten: 0,
          totalBytes: update.apkSize ?? 0,
          ratio: 0,
        },
        error: null,
      });

      try {
        const outcome = await downloadAndInstallUpdate(
          update,
          (progress) => {
            set({ progress });
          },
          (stage) => {
            set({ status: stage });
          },
        );
        set({
          status: 'available',
          progress: null,
          error:
            outcome === 'canceled'
              ? 'Update installation was canceled.'
              : null,
        });
      } catch (error) {
        const message = describeUpdateError(error);
        const canceled = /cancel|abort/i.test(message);
        set({
          status: canceled ? 'available' : 'error',
          progress: null,
          error: canceled ? null : message,
        });
      } finally {
        inFlightInstall = null;
      }
    })();

    inFlightInstall = task;
    return task;
  },

  cancelDownload: () => {
    cancelActiveUpdateDownload();
  },

  openModal: () => {
    if (get().availableUpdate) {
      set({ modalVisible: true });
    }
  },

  closeModal: (skipThisVersion = false) => {
    const update = get().availableUpdate;
    if (skipThisVersion && update) {
      useSettingsStore.getState().setDismissedUpdateTag(update.tagName);
    }
    set({ modalVisible: false });
  },
}));
