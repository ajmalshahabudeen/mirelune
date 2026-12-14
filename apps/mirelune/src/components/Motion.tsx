import { cubicBezier, FadeIn, FadeInDown, FadeInUp, useReducedMotion } from 'react-native-reanimated';

const highlightEasing = cubicBezier(0.77, 0, 0.175, 1);

export function useHighlightTransition() {
  const reduceMotion = useReducedMotion();
  return {
    transitionDuration: reduceMotion ? 0 : 250,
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
