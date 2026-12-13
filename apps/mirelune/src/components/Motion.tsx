import { MotiView, type TransitionConfig } from 'moti';
import React, { type ComponentProps } from 'react';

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
