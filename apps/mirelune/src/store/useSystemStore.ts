import { BatteryState } from 'expo-battery';
import { create } from 'zustand';

export interface SystemState {
  batteryLevel: number;
  batteryState: BatteryState;
  lowPowerMode: boolean;
  batteryOptimizationEnabled: boolean | null;
  notificationPermissionGranted: boolean;
  backgroundTaskRegistered: boolean;

  setBatteryInfo: (info: {
    batteryLevel?: number;
    batteryState?: BatteryState;
    lowPowerMode?: boolean;
    batteryOptimizationEnabled?: boolean | null;
  }) => void;
  setNotificationPermissionGranted: (granted: boolean) => void;
  setBackgroundTaskRegistered: (registered: boolean) => void;
}

export const useSystemStore = create<SystemState>()((set) => ({
  batteryLevel: 1,
  batteryState: BatteryState.UNKNOWN,
  lowPowerMode: false,
  batteryOptimizationEnabled: null,
  notificationPermissionGranted: false,
  backgroundTaskRegistered: false,

  setBatteryInfo: (info) =>
    set((state) => ({
      batteryLevel: info.batteryLevel ?? state.batteryLevel,
      batteryState: info.batteryState ?? state.batteryState,
      lowPowerMode: info.lowPowerMode ?? state.lowPowerMode,
      batteryOptimizationEnabled:
        info.batteryOptimizationEnabled !== undefined
          ? info.batteryOptimizationEnabled
          : state.batteryOptimizationEnabled,
    })),
  setNotificationPermissionGranted: (notificationPermissionGranted) =>
    set({ notificationPermissionGranted }),
  setBackgroundTaskRegistered: (backgroundTaskRegistered) => set({ backgroundTaskRegistered }),
}));
