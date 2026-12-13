import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Tabs } from 'expo-router';
import React, { type ComponentProps } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MiniPlayer } from '@/components/MiniPlayer';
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

  return (
    <View style={styles.dockWrapper} pointerEvents="box-none">
      <MiniPlayer />

      <View style={[styles.tabBarOuter, { paddingBottom: Math.max(insets.bottom, 8) }]}>
        {Platform.OS !== 'web' ? (
          <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />
        ) : null}
        <View style={styles.tabBarBackdrop} />

        <View style={styles.tabRow}>
          {state.routes.map((route, index) => {
            const config = TAB_ICONS[route.name];
            if (!config) return null;
            const focused = state.index === index;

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
                <View style={[styles.iconPill, focused && styles.iconPillActive]}>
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
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 2,
  },
  tabPressed: {
    opacity: 0.72,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  iconPillActive: {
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
