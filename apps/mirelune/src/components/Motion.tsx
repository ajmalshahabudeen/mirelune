import { useLayoutEffect, useRef } from 'react';
import {
  cubicBezier,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  ReduceMotion,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

const highlightDuration = 200;
const highlightEasing = cubicBezier(0.23, 1, 0.32, 1);
const highlightTiming = {
  duration: highlightDuration,
  easing: Easing.bezier(0.23, 1, 0.32, 1),
  reduceMotion: ReduceMotion.System,
};

export function useHighlightPosition(target: number, kind: 'row' | 'tab') {
  const position = useSharedValue(target);
  const previous = useRef(target);

  useLayoutEffect(() => {
    if (previous.current === target) return;
    const skip = kind === 'row' && previous.current !== 0 && target !== 0;
    previous.current = target;
    if (skip) {
      // A skipped row should stay invisible even when its offset changes sign.
      position.set(target);
      return;
    }
    scheduleOnUI(() => {
      'worklet';
      // If interrupted mid-entry, exit on the same side to avoid lighting up again.
      if (kind === 'row' && position.get() * target < 0) {
        position.set(withTiming(-target, highlightTiming, (finished) => {
          if (finished) position.set(target);
        }));
      } else {
        position.set(withTiming(target, highlightTiming));
      }
    });
  }, [kind, position, target]);

  return position;
}

export function useHighlightTransition() {
  const reduceMotion = useReducedMotion();
  return {
    transitionDuration: reduceMotion ? 0 : highlightDuration,
    transitionTimingFunction: highlightEasing,
  };
}

export const miniPlayerEntrance = FadeInDown.withInitialValues({ translateY: 20 })
  .springify().damping(20).stiffness(200);
export const queueEntrance = FadeInDown.withInitialValues({ translateY: 40 })
  .springify().damping(22).stiffness(210);
export const trackOptionsEntrance = FadeInDown.withInitialValues({ translateY: 36 })
  .springify().damping(22).stiffness(220);
export const permissionEntrance = FadeInUp.withInitialValues({ translateY: -10 })
  .springify().damping(18).stiffness(180);
export const scanningEntrance = FadeInUp.withInitialValues({ translateY: -8 }).duration(220);
export const scanProgressEntrance = FadeIn.withInitialValues({ opacity: 0.4 }).duration(300);

export function quickPickEntrance(index: number) {
  return FadeInDown.withInitialValues({ translateY: 8 }).duration(240).delay(index * 35);
}
