import { Ionicons } from '@expo/vector-icons';
import { BlurTargetView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React, {
  type ComponentProps,
  type ComponentRef,
  type ReactElement,
  type ReactNode,
  type RefObject,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { I18nManager, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BlurOverlayProvider, BlurSurface } from '@/components/BlurOverlayHost';
import { MiniPlayer } from '@/components/MiniPlayer';
import { useHighlightPosition } from '@/components/Motion';
import { Palette } from '@/constants/theme';

const TAB_ICONS: Record<
  string,
  {
    label: string;
    active: keyof typeof Ionicons.glyphMap;
    inactive: keyof typeof Ionicons.glyphMap;
  }
> = {
  index: { label: 'Home', active: 'home', inactive: 'home-outline' },
  search: { label: 'Search', active: 'search', inactive: 'search-outline' },
  library: { label: 'Library', active: 'library', inactive: 'library-outline' },
  settings: { label: 'Settings', active: 'settings', inactive: 'settings-outline' },
};

type CustomTabBarFn = NonNullable<ComponentProps<typeof Tabs>['tabBar']>;
type CustomTabBarProps = Parameters<CustomTabBarFn>[0];
type BlurTargetRef = RefObject<ComponentRef<typeof View> | null>;

class TabSceneTargetRegistry {
  private targets = new Map<string, BlurTargetRef>();
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  register(routeKey: string, targetRef: BlurTargetRef | null) {
    const prev = this.targets.get(routeKey) ?? null;
    if (prev === targetRef) return;
    if (targetRef) {
      this.targets.set(routeKey, targetRef);
    } else {
      this.targets.delete(routeKey);
    }
    this.listeners.forEach((listener) => listener());
  }

  getTarget(routeKey: string | undefined): BlurTargetRef | null {
    if (!routeKey) return null;
    return this.targets.get(routeKey) ?? null;
  }
}

function TabSceneSurface({
  routeKey,
  registry,
  children,
}: {
  routeKey: string;
  registry: TabSceneTargetRegistry;
  children: ReactNode;
}) {
  const targetRef = useRef<ComponentRef<typeof View> | null>(null);

  useLayoutEffect(() => {
    registry.register(routeKey, targetRef);
    return () => {
      registry.register(routeKey, null);
    };
  }, [registry, routeKey]);

  return (
    <BlurTargetView ref={targetRef} style={styles.sceneBlurTarget}>
      <View style={styles.sceneBlurCanvas}>{children}</View>
    </BlurTargetView>
  );
}

function MireluneTabBar({
  state,
  emitter,
  navigateToTab,
  sceneTargets,
}: CustomTabBarProps & { sceneTargets: TabSceneTargetRegistry }) {
  const insets = useSafeAreaInsets();
  const tabs = state.routes.filter((route) => TAB_ICONS[route.name]);
  const focusedRouteKey = state.routes[state.index]?.key;
  const activeIndex = tabs.findIndex((route) => route.key === focusedRouteKey);
  const sceneBlurTarget = useSyncExternalStore(
    sceneTargets.subscribe,
    () => sceneTargets.getTarget(focusedRouteKey),
    () => null,
  );
  const position = useHighlightPosition(I18nManager.isRTL ? -activeIndex : activeIndex, 'tab');
  const highlightStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${position.get() * 100}%` as const }],
  }));

  return (
    <View style={styles.dockWrapper} pointerEvents="box-none">
      <MiniPlayer blurTarget={sceneBlurTarget} />

      <View style={[styles.tabBarOuter, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        <BlurSurface
          blurTarget={sceneBlurTarget}
          intensity={22}
          tintColor="rgba(0, 0, 0, 0.82)"
        />
        <View pointerEvents="none" style={styles.tabBarTopBorder} />

        <View style={styles.tabRow}>
          {activeIndex >= 0 && (
            <Animated.View
              pointerEvents="none"
              style={[styles.highlightSlot, { width: `${100 / tabs.length}%` }, highlightStyle]}
            >
              <View style={[styles.iconPill, styles.iconPillActive]} />
            </Animated.View>
          )}
          {tabs.map((route, index) => {
            const config = TAB_ICONS[route.name];
            const focused = activeIndex === index;

            const onPress = () => {
              const event = emitter.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigateToTab(route.key);
              }
            };

            return (
              <Pressable
                key={route.key}
                accessibilityRole="button"
                accessibilityState={focused ? { selected: true } : {}}
                onPress={onPress}
                style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
              >
                <View style={styles.iconPill}>
                  <Ionicons
                    name={focused ? config.active : config.inactive}
                    size={21}
                    color={focused ? Palette.text : Palette.textSecondary}
                  />
                </View>
                <Text style={[styles.tabLabel, focused && styles.tabLabelActive]}>
                  {config.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

export default function TabsLayout() {
  const [sceneTargets] = useState(() => new TabSceneTargetRegistry());

  const renderSceneLayout = useCallback(
    ({ route, children }: { route: { key: string }; children: ReactElement }) => (
      <TabSceneSurface routeKey={route.key} registry={sceneTargets}>
        {children}
      </TabSceneSurface>
    ),
    [sceneTargets],
  );

  const renderTabBar = useCallback(
    (props: CustomTabBarProps) => <MireluneTabBar {...props} sceneTargets={sceneTargets} />,
    [sceneTargets],
  );

  return (
    <BlurOverlayProvider>
      <Tabs
        screenLayout={renderSceneLayout}
        tabBar={renderTabBar}
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: Palette.bg },
        }}
      >
        <Tabs.Screen name="index" options={{ title: 'Home' }} />
        <Tabs.Screen name="search" options={{ title: 'Search' }} />
        <Tabs.Screen name="library" options={{ title: 'Library' }} />
        <Tabs.Screen name="settings" options={{ title: 'Settings' }} />
      </Tabs>
    </BlurOverlayProvider>
  );
}

const styles = StyleSheet.create({
  sceneBlurTarget: {
    flex: 1,
  },
  sceneBlurCanvas: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
  dockWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  tabBarOuter: {
    overflow: 'hidden',
  },
  tabBarTopBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: Palette.glassSheetBorder,
    zIndex: 2,
  },
  tabRow: {
    zIndex: 1,
    flexDirection: 'row',
    marginTop: 8,
    marginHorizontal: 8,
  },
  highlightSlot: {
    position: 'absolute',
    start: 0,
    top: 2,
    alignItems: 'center',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  tabPressed: {
    opacity: 0.72,
  },
  iconPill: {
    width: 50,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconPillActive: {
    borderRadius: 999,
    backgroundColor: 'rgba(249, 78, 38, 0.2)',
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: Palette.textSecondary,
  },
  tabLabelActive: {
    color: Palette.text,
    fontWeight: '700',
  },
});
