import * as BackgroundTask from 'expo-background-task';
import * as Battery from 'expo-battery';
import * as IntentLauncher from 'expo-intent-launcher';
import {
  AndroidImportance,
  getPermissionsAsync as getNotifPermissionsAsync,
  requestPermissionsAsync as requestNotifPermissionsAsync,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Linking, Platform } from 'react-native';

import { initializeLibrarySync, syncLibraryNow } from '@/services/library-sync';
import { useAuthStore } from '@/store/useAuthStore';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useSystemStore } from '@/store/useSystemStore';

export const MIRELUNE_BACKGROUND_SYNC_TASK = 'mirelune-background-library-sync';

if (Platform.OS !== 'web') {
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

if (!TaskManager.isTaskDefined(MIRELUNE_BACKGROUND_SYNC_TASK)) {
  TaskManager.defineTask(MIRELUNE_BACKGROUND_SYNC_TASK, async () => {
    try {
      const settings = useSettingsStore.getState();
      if (!settings.backgroundSyncEnabled) {
        return BackgroundTask.BackgroundTaskResult.Success;
      }

      if (Platform.OS !== 'web') {
        const power = await Battery.getPowerStateAsync().catch(() => null);
        if (power) {
          useSystemStore.getState().setBatteryInfo({
            batteryLevel: power.batteryLevel,
            batteryState: power.batteryState,
            lowPowerMode: power.lowPowerMode,
          });
          const criticallyLow =
            power.batteryLevel >= 0 &&
            power.batteryLevel < 0.15 &&
            power.batteryState !== Battery.BatteryState.CHARGING;
          if (power.lowPowerMode || criticallyLow) {
            return BackgroundTask.BackgroundTaskResult.Success;
          }
        }
      }

      initializeLibrarySync();
      const library = useLibraryStore.getState();
      await library.checkLocalPermissionAndScan();

      const connection = useConnectionStore.getState();
      const connectedUrl = await connection.connectAndScan();
      if (connectedUrl) {
        await library.syncServerTracks();
      }
      if (useAuthStore.getState().user) {
        await syncLibraryNow({ reason: 'startup' });
      }

      return BackgroundTask.BackgroundTaskResult.Success;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

export async function setupNotificationSystem(): Promise<boolean> {
  if (Platform.OS === 'web') {
    useSystemStore.getState().setNotificationPermissionGranted(false);
    return false;
  }

  try {
    if (Platform.OS === 'android') {
      await setNotificationChannelAsync('mirelune-sync', {
        name: 'Library & Connection Status',
        importance: AndroidImportance.LOW,
        vibrationPattern: [0],
        enableLights: false,
        enableVibrate: false,
        showBadge: false,
      });
    }

    const existing = await getNotifPermissionsAsync();
    let granted = existing.granted;
    if (!granted && existing.canAskAgain !== false) {
      const requested = await requestNotifPermissionsAsync();
      granted = requested.granted;
    }
    useSystemStore.getState().setNotificationPermissionGranted(granted);
    return granted;
  } catch {
    return false;
  }
}

export async function postStatusNotification(title: string, body: string): Promise<void> {
  if (Platform.OS === 'web') return;
  const granted = useSystemStore.getState().notificationPermissionGranted;
  if (!granted) return;

  try {
    await scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: false,
      },
      trigger: null,
    });
  } catch {
    // Non-fatal if OS suppresses local notification
  }
}

export async function refreshBatteryDiagnostics(): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const [power, optEnabled] = await Promise.all([
      Battery.getPowerStateAsync().catch(() => null),
      Platform.OS === 'android'
        ? Battery.isBatteryOptimizationEnabledAsync().catch(() => null)
        : Promise.resolve(null),
    ]);

    useSystemStore.getState().setBatteryInfo({
      batteryLevel: power?.batteryLevel ?? 1,
      batteryState: power?.batteryState ?? Battery.BatteryState.UNKNOWN,
      lowPowerMode: power?.lowPowerMode ?? false,
      batteryOptimizationEnabled: optEnabled,
    });
  } catch {
    // Ignore unsupported simulators
  }
}

export function subscribeBatteryChanges(): () => void {
  if (Platform.OS === 'web') return () => {};
  const subs = [
    Battery.addBatteryLevelListener(({ batteryLevel }) => {
      useSystemStore.getState().setBatteryInfo({ batteryLevel });
    }),
    Battery.addBatteryStateListener(({ batteryState }) => {
      useSystemStore.getState().setBatteryInfo({ batteryState });
    }),
    Battery.addLowPowerModeListener(({ lowPowerMode }) => {
      useSystemStore.getState().setBatteryInfo({ lowPowerMode });
    }),
  ];

  return () => {
    subs.forEach((sub) => sub.remove());
  };
}

export async function syncBackgroundTaskRegistration(enabled: boolean): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) {
      useSystemStore.getState().setBackgroundTaskRegistered(false);
      return false;
    }

    const alreadyRegistered = await TaskManager.isTaskRegisteredAsync(
      MIRELUNE_BACKGROUND_SYNC_TASK,
    );

    if (enabled) {
      if (!alreadyRegistered) {
        await BackgroundTask.registerTaskAsync(MIRELUNE_BACKGROUND_SYNC_TASK, {
          minimumInterval: 30,
        });
      }
      useSystemStore.getState().setBackgroundTaskRegistered(true);
      return true;
    }

    if (alreadyRegistered) {
      await BackgroundTask.unregisterTaskAsync(MIRELUNE_BACKGROUND_SYNC_TASK);
    }
    useSystemStore.getState().setBackgroundTaskRegistered(false);
    return false;
  } catch {
    useSystemStore.getState().setBackgroundTaskRegistered(false);
    return false;
  }
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync(
        IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS,
      );
      return;
    } catch {
      try {
        await IntentLauncher.startActivityAsync(
          IntentLauncher.ActivityAction.BATTERY_SAVER_SETTINGS,
        );
        return;
      } catch {
        // Fallback to app settings below
      }
    }
  }
  await Linking.openSettings();
}
