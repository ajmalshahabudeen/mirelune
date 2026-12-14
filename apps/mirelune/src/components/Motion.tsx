import { MotiView, type TransitionConfig } from 'moti';
import React, { type ComponentProps } from 'react';
import { cubicBezier, useReducedMotion } from 'react-native-reanimated';

const highlightEasing = cubicBezier(0.77, 0, 0.175, 1);

export function useHighlightTransition() {
  const reduceMotion = useReducedMotion();
  return {
    transitionDuration: reduceMotion ? 0 : 250,
    transitionTimingFunction: highlightEasing,
  };
}

type RawMotiViewProps = ComponentProps<typeof MotiView>;

export interface MotionViewProps extends Omit<RawMotiViewProps, 'transition'> {
  transition?: TransitionConfig;
}

export function MotionView({ transition, ...rest }: MotionViewProps) {
  return (
    <MotiView
      {...rest}
      transition={transition as RawMotiViewProps['transition']}
    />
  );
}
