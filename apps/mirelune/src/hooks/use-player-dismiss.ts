import { useNavigation, useRouter } from 'expo-router';
import { useCallback, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { triggerHaptic } from '@/services/haptics';

export function usePlayerDismiss(enabled: boolean) {
  const router = useRouter();
  const navigation = useNavigation();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const offset = useSharedValue(0);
  const origin = useSharedValue(0);
  const dismissing = useSharedValue(false);
  const closed = useRef(false);
  const close = useCallback(() => {
    // Hardware Back or the chevron may have won the race with the spring.
    if (closed.current || !navigation.isFocused()) return;
    closed.current = true;
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  }, [navigation, router]);

  const gesture = usePanGesture({
    enabled,
    maxPointers: 1,
    activeOffsetY: 12,
    failOffsetY: -10,
    failOffsetX: [-18, 18],
    onActivate: () => {
      'worklet';
      if (dismissing.get()) return;
      cancelAnimation(offset);
      origin.set(offset.get());
    },
    onUpdate: ({ translationY }) => {
      'worklet';
      if (dismissing.get()) return;
      const y = origin.get() + translationY;
      offset.set(y < 0 ? (y * height * 0.55) / (height - 0.55 * y) : y);
    },
    onDeactivate: ({ canceled, velocityY }) => {
      'worklet';
      if (dismissing.get()) return;
      const y = offset.get();
      const flick = y >= 24 && velocityY > 850;
      const pull = y >= height * 0.24 && velocityY > -250;
      if (canceled || !(pull || flick)) {
        offset.set(
          withSpring(0, {
            duration: 400,
            dampingRatio: 0.8,
            velocity: velocityY,
            overshootClamping: true,
          }),
        );
        return;
      }

      dismissing.set(true);
      scheduleOnRN(triggerHaptic, 'light');
      if (reduced) {
        scheduleOnRN(close);
        return;
      }
      offset.set(
        withSpring(
          height,
          {
            duration: 300,
            dampingRatio: 0.8,
            velocity: velocityY,
            overshootClamping: true,
          },
          (finished) => {
            if (finished) scheduleOnRN(close);
          },
        ),
      );
    },
  });

  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? 0 : offset.get() }],
    opacity: reduced ? 1 - Math.min(0.35, Math.max(0, offset.get() / height)) : 1,
  }));
  return { close, gesture, style };
}
