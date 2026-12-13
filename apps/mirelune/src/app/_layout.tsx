import 'react-native-reanimated';

import NetInfo from '@react-native-community/netinfo';
import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { AppState, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Palette } from '@/constants/theme';
import { audioEngine } from '@/services/audioEngine';
import {
  refreshBatteryDiagnostics,
  setupNotificationSystem,
  subscribeBatteryChanges,
  syncBackgroundTaskRegistration,
} from '@/services/backgroundTasks';
import { subscribeToMediaLibraryChanges } from '@/services/localScanner';
import { mobileRealtimeSync } from '@/services/realtime';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { useSettingsStore } from '@/store/useSettingsStore';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const hasHydrated = useSettingsStore((s) => s.hasHydrated);
  const autoScanLanOnOpen = useSettingsStore((s) => s.autoScanLanOnOpen);
  const backgroundSyncEnabled = useSettingsStore((s) => s.backgroundSyncEnabled);
  const activeUrl = useConnectionStore((s) => s.activeUrl);

  const bootStartedRef = useRef(false);
  const prevNetSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    if (Platform.OS === 'android') {
      try {
        NavigationBar.setStyle('light');
      } catch {
        // Ignore on unsupported Android/web environments
      }
    }
    void SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    if (!hasHydrated || bootStartedRef.current) return;
    bootStartedRef.current = true;

    void audioEngine.init();
    void setupNotificationSystem();
    void refreshBatteryDiagnostics();
    void useLibraryStore.getState().checkLocalPermissionAndScan();

    if (autoScanLanOnOpen) {
      void useConnectionStore.getState().connectAndScan();
    }
  }, [autoScanLanOnOpen, hasHydrated]);

  useEffect(() => {
    if (!hasHydrated) return;
    void syncBackgroundTaskRegistration(backgroundSyncEnabled);
  }, [backgroundSyncEnabled, hasHydrated]);

  useEffect(() => {
    if (activeUrl) {
      void useLibraryStore.getState().syncServerTracks();
      mobileRealtimeSync.connect(activeUrl);
    } else {
      mobileRealtimeSync.disconnect();
    }
    return () => {
      mobileRealtimeSync.disconnect();
    };
  }, [activeUrl]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const currentUrl = useConnectionStore.getState().activeUrl;
      if (nextState === 'active' && currentUrl) {
        mobileRealtimeSync.connect(currentUrl);
        void useConnectionStore.getState().refreshServerMeta();
      } else if (nextState === 'background') {
        mobileRealtimeSync.disconnect();
      }
    });
    return () => {
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    const unsubNet = NetInfo.addEventListener((state) => {
      const signature = `${state.type}:${String(state.isConnected)}`;
      if (prevNetSignatureRef.current === null) {
        prevNetSignatureRef.current = signature;
        return;
      }
      if (prevNetSignatureRef.current !== signature) {
        prevNetSignatureRef.current = signature;
        if (state.isConnected && useSettingsStore.getState().autoScanLanOnOpen) {
          void useConnectionStore.getState().connectAndScan();
        }
      }
    });

    const unsubBattery = subscribeBatteryChanges();
    const unsubMedia = subscribeToMediaLibraryChanges(() => {
      void useLibraryStore.getState().checkLocalPermissionAndScan({ force: true });
    });

    return () => {
      unsubNet();
      unsubBattery();
      unsubMedia();
    };
  }, [hasHydrated]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: Palette.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="player"
            options={{
              headerShown: false,
              presentation: 'modal',
              animation: 'slide_from_bottom',
            }}
          />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
});
