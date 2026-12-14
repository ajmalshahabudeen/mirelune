import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React, { type ComponentProps } from 'react';
import { I18nManager, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/MiniPlayer';
import { useHighlightTransition } from '@/components/Motion';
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

function MireluneTabBar({ state, emitter, navigateToTab }: CustomTabBarProps) {
  const insets = useSafeAreaInsets();
  const transition = useHighlightTransition();
  const tabs = state.routes.filter((route) => TAB_ICONS[route.name]);
  const activeIndex = tabs.indexOf(state.routes[state.index]);
  const offset = I18nManager.isRTL ? -activeIndex : activeIndex;

  return (
    <View style={styles.dockWrapper} pointerEvents="box-none">
      <MiniPlayer />

      <View style={[styles.tabBarOuter, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {Platform.OS !== 'web' ? (
          <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={styles.tabBarBackdrop} />

        <View style={styles.tabRow}>
          {activeIndex >= 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.highlightSlot,
                transition,
                {
                  width: `${100 / tabs.length}%`,
                  transform: [{ translateX: `${offset * 100}%` }],
                  transitionProperty: 'transform',
                },
              ]}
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
  return (
    <Tabs
      tabBar={(props) => <MireluneTabBar {...props} />}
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
  );
}

const styles = StyleSheet.create({
  dockWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  tabBarOuter: {
    overflow: 'hidden',
    borderTopWidth: 1,
    borderColor: Palette.border,
  },
  tabBarBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Palette.tabBar,
  },
  tabRow: {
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
