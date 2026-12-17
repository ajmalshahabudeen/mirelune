import { BlurTargetView, BlurView } from 'expo-blur';
import React, {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { BackHandler, Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { Palette } from '@/constants/theme';

interface PortalEntry {
  id: string;
  element: ReactNode;
}

interface BackEntry {
  id: string;
  handler: () => void;
}

class OverlayPortalStore {
  private entries: PortalEntry[] = [];
  private backStack: BackEntry[] = [];
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getEntries = () => this.entries;

  upsert = (id: string, element: ReactNode) => {
    const idx = this.entries.findIndex((item) => item.id === id);
    if (idx === -1) {
      this.entries = [...this.entries, { id, element }];
    } else {
      const next = [...this.entries];
      next[idx] = { id, element };
      this.entries = next;
    }
    this.emit();
  };

  remove = (id: string) => {
    if (!this.entries.some((item) => item.id === id)) return;
    this.entries = this.entries.filter((item) => item.id !== id);
    this.emit();
  };

  registerBack = (id: string, handler: () => void) => {
    const filtered = this.backStack.filter((item) => item.id !== id);
    this.backStack = [...filtered, { id, handler }];
  };

  unregisterBack = (id: string) => {
    this.backStack = this.backStack.filter((item) => item.id !== id);
  };

  handleHardwareBack = () => {
    const top = this.backStack.at(-1);
    if (!top) return false;
    top.handler();
    return true;
  };

  private emit() {
    this.listeners.forEach((listener) => listener());
  }
}

export interface BlurOverlayContextValue {
  blurTarget: RefObject<ComponentRef<typeof View> | null>;
  store: OverlayPortalStore;
}

const BlurOverlayContext = createContext<BlurOverlayContextValue | null>(null);

export function useBlurOverlay(): BlurOverlayContextValue | null {
  return useContext(BlurOverlayContext);
}

function OverlayOutlet({ store }: { store: OverlayPortalStore }) {
  const entries = useSyncExternalStore(store.subscribe, store.getEntries, store.getEntries);

  useEffect(() => {
    if (entries.length === 0) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', store.handleHardwareBack);
    return () => sub.remove();
  }, [entries.length, store]);

  if (entries.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {entries.map((entry) => (
        <React.Fragment key={entry.id}>{entry.element}</React.Fragment>
      ))}
    </View>
  );
}

export function BlurOverlayProvider({ children }: { children: ReactNode }) {
  const blurTarget = useRef<ComponentRef<typeof View> | null>(null);
  const [store] = useState(() => new OverlayPortalStore());

  const contextValue = useMemo<BlurOverlayContextValue>(
    () => ({ blurTarget, store }),
    [store],
  );

  return (
    <BlurOverlayContext.Provider value={contextValue}>
      <View style={styles.hostRoot}>
        <BlurTargetView ref={blurTarget} style={styles.hostRoot}>
          {/* Keep a real dark View inside BlurTargetView so Android Dimezis BlurView never samples a white decorView background. */}
          <View style={styles.blurTargetCanvas}>{children}</View>
        </BlurTargetView>
        <OverlayOutlet store={store} />
      </View>
    </BlurOverlayContext.Provider>
  );
}

interface BlurSurfaceProps {
  blurTarget?: RefObject<ComponentRef<typeof View> | null> | null;
  intensity?: number;
  tintColor?: string;
  borderRadius?: number;
  borderTopRadius?: number;
}

/**
 * Translucent dark obsidian backdrop with a subtle native blur effect across Android, iOS, and Web.
 */
export function BlurSurface({
  blurTarget,
  intensity = 24,
  tintColor = Palette.glassSheet,
  borderRadius,
  borderTopRadius,
}: BlurSurfaceProps) {
  const radiusStyle: ViewStyle | undefined =
    borderRadius != null
      ? { borderRadius }
      : borderTopRadius != null
        ? { borderTopLeftRadius: borderTopRadius, borderTopRightRadius: borderTopRadius }
        : undefined;

  const showBlur = Platform.OS === 'web' || Boolean(blurTarget);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {showBlur ? (
        <BlurView
          intensity={intensity}
          tint="systemChromeMaterialDark"
          blurMethod={blurTarget ? 'dimezisBlurView' : 'none'}
          blurTarget={blurTarget ?? undefined}
          style={[StyleSheet.absoluteFill, radiusStyle]}
        />
      ) : null}
      <View style={[StyleSheet.absoluteFill, radiusStyle, { backgroundColor: tintColor }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  hostRoot: {
    flex: 1,
  },
  blurTargetCanvas: {
    flex: 1,
    backgroundColor: Palette.bg,
  },
});
