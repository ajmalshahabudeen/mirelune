import { useReducedMotion, useSharedValue } from 'react-native-reanimated';

import NetInfo from '@react-native-community/netinfo';
import { NavigationBar } from 'expo-navigation-bar';
import { type ErrorBoundaryProps, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BlurOverlayProvider } from '@/components/BlurOverlayHost';
import { UpdateModal } from '@/components/UpdateModal';
import { Palette } from '@/constants/theme';
import { PlayerExpansionContext } from '@/hooks/use-player-dismiss';
import { audioEngine } from '@/services/audioEngine';
import {
  refreshBatteryDiagnostics,
  setupNotificationSystem,
  subscribeBatteryChanges,
  syncBackgroundTaskRegistration,
} from '@/services/backgroundTasks';
import { subscribeToMediaLibraryChanges } from '@/services/localScanner';
import { initializeLibrarySync, syncLibraryNow } from '@/services/library-sync';
import { mobileRealtimeSync } from '@/services/realtime';
import { cleanSharedFiles } from '@/services/song-sharing';
import { useAuthStore } from '@/store/useAuthStore';
import { useConnectionStore } from '@/store/useConnectionStore';
import { useLibraryStore } from '@/store/useLibraryStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useUpdateStore } from '@/store/useUpdateStore';

void SplashScreen.preventAutoHideAsync().catch(() => {});

export const unstable_settings = {
  anchor: '(tabs)',
};

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={styles.errorRoot}>
      <Text style={styles.errorTitle}>Mirelune encountered a startup error</Text>
      <Text numberOfLines={4} style={styles.errorMessage}>
        {error?.message || 'Unexpected error'}
      </Text>
      <Pressable onPress={() => void retry()} style={styles.retryBtn}>
        <Text style={styles.retryText}>Try Again</Text>
      </Pressable>
    </View>
  );
}

export default function RootLayout() {
  const reduceMotion = useReducedMotion();
  const playerExpansion = useSharedValue(0);
  const hasHydrated = useSettingsStore((s) => s.hasHydrated);
  const autoScanLanOnOpen = useSettingsStore((s) => s.autoScanLanOnOpen);
  const backgroundSyncEnabled = useSettingsStore((s) => s.backgroundSyncEnabled);
  const activeUrl = useConnectionStore((s) => s.activeUrl);

  const bootStartedRef = useRef(false);
  const prevNetSignatureRef = useRef<string | null>(null);

  useEffect(
    () =>
      useLibraryStore.subscribe((library, previous) => {
        if (
          library.visibleDeviceIds !== previous.visibleDeviceIds ||
          library.serverUrl !== previous.serverUrl ||
          library.hiddenServerIds !== previous.hiddenServerIds
        ) {
          audioEngine.filterQueue(library);
        }
      }),
    [],
  );

  useEffect(() => {
    initializeLibrarySync();
    if (Platform.OS === 'android') {
      try {
        void Promise.resolve(NavigationBar.setStyle('light')).catch(() => {});
      } catch {
        // Ignore on unsupported Android/web environments
      }
    }
    void SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    if (!hasHydrated || bootStartedRef.current) return;
    bootStartedRef.current = true;
    initializeLibrarySync();
    cleanSharedFiles();

    void audioEngine.init().catch(() => {});
    void setupNotificationSystem().catch(() => {});
    void refreshBatteryDiagnostics().catch(() => {});
    void useLibraryStore
      .getState()
      .checkLocalPermissionAndScan()
      .catch(() => {});

    let scanTimer: ReturnType<typeof setTimeout> | null = null;
    if (autoScanLanOnOpen) {
      // Let initial render and splash transition complete before opening LAN scan sockets.
      scanTimer = setTimeout(() => {
        void useConnectionStore
          .getState()
          .connectAndScan()
          .catch(() => {});
      }, 250);
    }

    let updateTimer: ReturnType<typeof setTimeout> | null = null;
    if (Platform.OS !== 'web' && useSettingsStore.getState().autoCheckUpdates) {
      updateTimer = setTimeout(() => {
        void useUpdateStore
          .getState()
          .checkForUpdates({ silent: true })
          .catch(() => {});
      }, 1200);
    }

    let authTimer: ReturnType<typeof setTimeout> | null = null;
    authTimer = setTimeout(() => {
      void useAuthStore
        .getState()
        .refreshSession()
        .catch(() => {});
    }, 550);

    return () => {
      if (scanTimer) {
        clearTimeout(scanTimer);
      }
      if (updateTimer) {
        clearTimeout(updateTimer);
      }
      if (authTimer) {
        clearTimeout(authTimer);
      }
    };
  }, [autoScanLanOnOpen, hasHydrated]);

  useEffect(() => {
    if (!hasHydrated) return;
    void syncBackgroundTaskRegistration(backgroundSyncEnabled).catch(() => {});
  }, [backgroundSyncEnabled, hasHydrated]);

  useEffect(() => {
    try {
      if (activeUrl) {
        void useLibraryStore
          .getState()
          .syncServerTracks()
          .catch(() => {});
        void useAuthStore
          .getState()
          .refreshSession()
          .catch(() => {});
        mobileRealtimeSync.connect(activeUrl);
      } else {
        mobileRealtimeSync.disconnect();
      }
    } catch {
      // Ignore realtime connect setup errors
    }
    return () => {
      try {
        mobileRealtimeSync.disconnect();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [activeUrl]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      const currentUrl = useConnectionStore.getState().activeUrl;
      if (nextState === 'active' && currentUrl) {
        try {
          mobileRealtimeSync.connect(currentUrl);
        } catch {
          // Ignore reconnect errors
        }
        void useConnectionStore
          .getState()
          .refreshServerMeta()
          .catch(() => {});
        if (useAuthStore.getState().user) {
          void syncLibraryNow({ reason: 'resume' });
        }
      } else if (nextState === 'active') {
        void useConnectionStore.getState().checkServer();
        if (useAuthStore.getState().user) {
          void syncLibraryNow({ reason: 'resume' });
        }
      } else if (nextState === 'background') {
        try {
          mobileRealtimeSync.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      }
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void useConnectionStore.getState().checkServer();
    }, 30000);
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

  useEffect(() => {
    if (!hasHydrated) return;
    let unsubNet: (() => void) | null = null;
    try {
      unsubNet = NetInfo.addEventListener((state) => {
        const signature = `${state.type}:${String(state.isConnected)}`;
        if (state.isConnected === false) {
          useConnectionStore.getState().disconnect();
        }
        if (prevNetSignatureRef.current === null) {
          prevNetSignatureRef.current = signature;
          return;
        }
        if (prevNetSignatureRef.current !== signature) {
          prevNetSignatureRef.current = signature;
          if (state.isConnected && useSettingsStore.getState().autoScanLanOnOpen) {
            void useConnectionStore
              .getState()
              .connectAndScan()
              .catch(() => {});
          } else if (state.isConnected) {
            void useConnectionStore.getState().checkServer();
          }
          if (state.isConnected && useAuthStore.getState().user) {
            void syncLibraryNow({ reason: 'reconnect' });
          }
        }
      });
    } catch {
      unsubNet = null;
    }

    const unsubBattery = subscribeBatteryChanges();
    const unsubMedia = subscribeToMediaLibraryChanges(() => {
      void useLibraryStore
        .getState()
        .checkLocalPermissionAndScan({ force: true })
        .catch(() => {});
    });

    return () => {
      unsubNet?.();
      unsubBattery();
      unsubMedia();
    };
  }, [hasHydrated]);

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style="light" />
        <BlurOverlayProvider>
          <PlayerExpansionContext value={playerExpansion}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: Palette.bg },
              }}
            >
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="upload" options={{ headerShown: false }} />
              <Stack.Screen name="download" options={{ headerShown: false }} />
              <Stack.Screen
                name="auth/index"
                options={{ headerShown: false, animation: 'slide_from_bottom' }}
              />
              <Stack.Screen
                name="auth/login"
                options={{ headerShown: false, animation: 'slide_from_right' }}
              />
              <Stack.Screen
                name="auth/register"
                options={{ headerShown: false, animation: 'slide_from_right' }}
              />
              <Stack.Screen
                name="player"
                options={{
                  headerShown: false,
                  presentation: 'transparentModal',
                  contentStyle: { backgroundColor: 'transparent' },
                  gestureEnabled: false,
                  animation: reduceMotion ? 'fade' : 'fade_from_bottom',
                  animationDuration: reduceMotion ? 150 : 260,
                }}
              />
            </Stack>
          </PlayerExpansionContext>
          <UpdateModal />
        </BlurOverlayProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  errorRoot: {
    flex: 1,
    backgroundColor: Palette.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 12,
  },
  errorTitle: {
    color: Palette.text,
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
  },
  errorMessage: {
    color: Palette.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
  retryBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 999,
    backgroundColor: Palette.primary,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
});
