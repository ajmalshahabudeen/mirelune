import { Blobatar, MorphingBlobatar } from '@blobatar/react-native';
import type { Expression } from 'blobatar/expression';
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { AdminAuthColors } from '@/constants/theme';

interface UserBlobatarProps {
  seed: string;
  size?: number;
  animate?: boolean;
  expression?: Expression;
  title?: string;
  plain?: boolean;
}

export function UserBlobatar({
  seed,
  size = 52,
  animate = true,
  expression,
  title,
  plain = false,
}: UserBlobatarProps) {
  const reduceMotion = useReducedMotion();
  const safeSeed = seed.trim() || 'mirelune-guest';
  const shouldAnimate = animate && !reduceMotion;

  const breathe = useSharedValue(0);
  const floatPhase = useSharedValue(0);

  useEffect(() => {
    if (!shouldAnimate) {
      cancelAnimation(breathe);
      cancelAnimation(floatPhase);
      breathe.set(withTiming(0, { duration: 220 }));
      floatPhase.set(withTiming(0, { duration: 220 }));
      return;
    }

    breathe.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1450, easing: Easing.inOut(Easing.sin) }),
          withTiming(0, { duration: 1450, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        false,
      ),
    );
    floatPhase.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 1850, easing: Easing.inOut(Easing.sin) }),
          withTiming(-1, { duration: 1850, easing: Easing.inOut(Easing.sin) }),
        ),
        -1,
        true,
      ),
    );

    return () => {
      cancelAnimation(breathe);
      cancelAnimation(floatPhase);
    };
  }, [breathe, floatPhase, shouldAnimate]);

  const animStyle = useAnimatedStyle(() => {
    const b = breathe.get();
    const f = floatPhase.get();
    return {
      transform: [
        { translateY: f * -2.2 },
        { scaleX: 1 + b * 0.025 },
        { scaleY: 1 - b * 0.02 },
        { rotate: `${f * 2.2}deg` },
      ],
    };
  });

  return (
    <View
      style={[
        styles.frame,
        plain ? styles.framePlain : styles.frameCard,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
        },
      ]}
    >
      {shouldAnimate ? (
        <Animated.View style={[styles.inner, animStyle]}>
          <MorphingBlobatar
            name={safeSeed}
            size={size}
            expression={expression}
            title={title}
          />
        </Animated.View>
      ) : (
        <Blobatar
          name={safeSeed}
          size={size}
          expression={expression}
          title={title}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  frameCard: {
    overflow: 'hidden',
    backgroundColor: AdminAuthColors.cardInner,
    borderWidth: 1,
    borderColor: AdminAuthColors.border,
  },
  framePlain: {
    overflow: 'visible',
    backgroundColor: 'transparent',
  },
  inner: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
