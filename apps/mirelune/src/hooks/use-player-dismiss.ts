import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useRef } from 'react';
import { useWindowDimensions } from 'react-native';
import { usePanGesture } from 'react-native-gesture-handler';
import {
  cancelAnimation,
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { triggerHaptic } from '@/services/haptics';

// The mini player stays mounted under the transparent player route.
export const PlayerExpansionContext = createContext<SharedValue<number> | null>(null);
const expansionTiming = {
  duration: 220,
  easing: Easing.bezier(0.23, 1, 0.32, 1),
  reduceMotion: ReduceMotion.Never, // Only opacity is driven by this value in reduced motion.
};

export function usePlayerDismiss(enabled: boolean) {
  const router = useRouter();
  const navigation = useNavigation();
  const { height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const expansion = useContext(PlayerExpansionContext);
  useFocusEffect(useCallback(() => {
    expansion?.set(withTiming(1, expansionTiming));
    return () => expansion?.set(withTiming(0, expansionTiming));
  }, [expansion]));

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
      expansion?.set(1 - Math.min(1, Math.max(0, y / height)));
    },
    onDeactivate: ({ canceled, velocityY }) => {
      'worklet';
      if (dismissing.get()) return;
      const y = offset.get();
      const flick = y >= 24 && velocityY > 850;
      const pull = y >= height * 0.24 && velocityY > -250;
      if (canceled || !(pull || flick)) {
        expansion?.set(withTiming(1, expansionTiming));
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
      expansion?.set(withTiming(0, expansionTiming));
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

  const style = useAnimatedStyle(() => {
    const progress = Math.min(1, Math.max(0, offset.get() / height));
    return {
      transform: [{ translateY: reduced ? 0 : offset.get() }],
      opacity: 1 - (reduced ? Math.min(0.35, progress) : progress * 0.2),
    };
  });
  return { close, gesture, style };
}
