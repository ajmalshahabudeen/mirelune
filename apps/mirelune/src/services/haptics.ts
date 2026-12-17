import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

import { useSettingsStore } from '@/store/useSettingsStore';

export type HapticKind = 'light' | 'medium';

/**
 * Triggers a light or medium tactile impact when haptic feedback is enabled in Settings.
 */
export function triggerHaptic(kind: HapticKind = 'light'): void {
  if (Platform.OS === 'web') return;
  if (!useSettingsStore.getState().hapticsEnabled) return;
  if (typeof Haptics.impactAsync !== 'function') return;

  const style =
    kind === 'medium'
      ? Haptics.ImpactFeedbackStyle?.Medium
      : Haptics.ImpactFeedbackStyle?.Light;

  void Haptics.impactAsync(style).catch(() => {});
}
