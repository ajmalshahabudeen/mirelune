import { type ReactNode, useLayoutEffect, useRef } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  cubicBezier,
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  FadeOut,
  FadeOutDown,
  FadeOutUp,
  LayoutAnimationConfig,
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

const riseIn = FadeInDown.duration(220).easing(highlightTiming.easing);
const riseOut = FadeOutUp.duration(150).easing(highlightTiming.easing);
const returnIn = FadeInUp.duration(220).easing(highlightTiming.easing);
const returnOut = FadeOutDown.duration(150).easing(highlightTiming.easing);
// On web, custom initial values leave the entering view absolutely positioned.
if (Platform.OS !== 'web') {
  riseIn.withInitialValues({ translateY: 16 });
  riseOut.withTargetValues({ translateY: -12 });
  returnIn.withInitialValues({ translateY: -16 });
  returnOut.withTargetValues({ translateY: 12 });
}
const fadeIn = FadeIn.duration(150).reduceMotion(ReduceMotion.Never);
const fadeOut = FadeOut.duration(110).reduceMotion(ReduceMotion.Never);

export function playerEntrance(reduced: boolean) {
  return reduced ? fadeIn : riseIn;
}

// Let the sheet or screen handle its own first entrance and final dismissal.
// Only changes of contentKey animate the content inside it.
export function ContentTransition({
  contentKey,
  variant = 'track',
  style,
  children,
}: {
  contentKey: string;
  variant?: 'menu' | 'submenu' | 'track' | 'fade';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const fadeOnly = useReducedMotion() || variant === 'fade';
  return (
    <LayoutAnimationConfig skipEntering skipExiting>
      <Animated.View
        key={contentKey}
        entering={fadeOnly ? fadeIn : variant === 'menu' ? returnIn : riseIn}
        exiting={fadeOnly ? fadeOut : variant === 'submenu' ? returnOut : riseOut}
        style={style}
      >
        {children}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

export const permissionEntrance = FadeInUp.withInitialValues({ translateY: -10 })
  .springify().damping(18).stiffness(180);
export const scanningEntrance = FadeInUp.withInitialValues({ translateY: -8 }).duration(220);
export const scanProgressEntrance = FadeIn.withInitialValues({ opacity: 0.4 }).duration(300);

export function quickPickEntrance(index: number) {
  return FadeInDown.withInitialValues({ translateY: 8 })
    .duration(220)
    .delay(Math.min(index, 5) * 28);
}
