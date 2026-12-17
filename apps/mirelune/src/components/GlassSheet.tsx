import React, {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import {
  type DimensionValue,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Modal,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { BlurSurface, useBlurOverlay } from '@/components/BlurOverlayHost';
import { Palette } from '@/constants/theme';

const OPEN_DURATION_MS = 240;
const CLOSE_DURATION_MS = 190;
const OPEN_EASING = Easing.out(Easing.cubic);
const CLOSE_EASING = Easing.in(Easing.cubic);

interface GlassSheetProps {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  closeDisabled?: boolean;
  height?: DimensionValue;
  maxHeight?: DimensionValue;
  keyboardAvoiding?: boolean;
  sheetStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

interface GlassSheetContentProps extends Omit<GlassSheetProps, 'onClosed'> {
  portalId: string;
  blurTarget: RefObject<ComponentRef<typeof View> | null> | null;
  onFinishClose: () => void;
}

function GlassSheetContent({
  portalId,
  blurTarget,
  visible,
  onClose,
  onFinishClose,
  closeDisabled = false,
  height,
  maxHeight = '92%',
  keyboardAvoiding = false,
  sheetStyle,
  children,
}: GlassSheetContentProps) {
  const overlay = useBlurOverlay();
  const { height: windowHeight } = useWindowDimensions();
  const reduceMotion = useReducedMotion();

  const translateY = useSharedValue(windowHeight);
  const backdropOpacity = useSharedValue(0);

  const enteredRef = useRef(false);
  const measuredHeightRef = useRef(0);
  const visibleRef = useRef(visible);
  const onCloseRef = useRef(onClose);
  const onFinishCloseRef = useRef(onFinishClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onFinishCloseRef.current = onFinishClose;
  }, [onFinishClose]);

  const handleClosedOnJS = useCallback(() => {
    if (visibleRef.current) return;
    enteredRef.current = false;
    onFinishCloseRef.current();
  }, []);

  useEffect(() => {
    if (!overlay || !visible || closeDisabled) return;
    overlay.store.registerBack(portalId, () => {
      onCloseRef.current();
    });
    return () => {
      overlay.store.unregisterBack(portalId);
    };
  }, [closeDisabled, overlay, portalId, visible]);

  useEffect(() => {
    visibleRef.current = visible;
    if (visible) {
      if (!enteredRef.current) return;
      if (reduceMotion) {
        backdropOpacity.set(1);
        translateY.set(0);
        return;
      }
      backdropOpacity.set(withTiming(1, { duration: OPEN_DURATION_MS, easing: OPEN_EASING }));
      translateY.set(withTiming(0, { duration: OPEN_DURATION_MS, easing: OPEN_EASING }));
      return;
    }

    if (!enteredRef.current || reduceMotion) {
      enteredRef.current = false;
      onFinishCloseRef.current();
      return;
    }

    const targetY = measuredHeightRef.current > 0 ? measuredHeightRef.current : windowHeight;
    backdropOpacity.set(withTiming(0, { duration: CLOSE_DURATION_MS, easing: CLOSE_EASING }));
    translateY.set(
      withTiming(targetY, { duration: CLOSE_DURATION_MS, easing: CLOSE_EASING }, (finished) => {
        if (finished) {
          scheduleOnRN(handleClosedOnJS);
        }
      }),
    );
  }, [backdropOpacity, handleClosedOnJS, reduceMotion, translateY, visible, windowHeight]);

  const handleSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight <= 0) return;
      measuredHeightRef.current = nextHeight;

      if (!enteredRef.current && visibleRef.current) {
        enteredRef.current = true;
        if (reduceMotion) {
          backdropOpacity.set(1);
          translateY.set(0);
          return;
        }
        // Start right below the viewport edge so the drawer glides up with zero bounce or flash.
        translateY.set(nextHeight);
        backdropOpacity.set(withTiming(1, { duration: OPEN_DURATION_MS, easing: OPEN_EASING }));
        translateY.set(withTiming(0, { duration: OPEN_DURATION_MS, easing: OPEN_EASING }));
      }
    },
    [backdropOpacity, reduceMotion, translateY],
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.get(),
  }));

  const animatedSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));

  const sheetBody = (
    <Animated.View
      onLayout={handleSheetLayout}
      style={[
        styles.sheet,
        height !== undefined ? { height } : { maxHeight },
        animatedSheetStyle,
        sheetStyle,
      ]}
    >
      <BlurSurface blurTarget={blurTarget} intensity={24} style={styles.sheetSurfaceRadius} />
      {children}
    </Animated.View>
  );

  return (
    <View
      pointerEvents={visible ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.container]}
    >
      <Animated.View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.backdropDim, backdropStyle]}
      />
      <Pressable
        accessibilityLabel="Close drawer"
        disabled={closeDisabled || !visible}
        style={StyleSheet.absoluteFill}
        onPress={onClose}
      />
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
          style={styles.keyboardWrap}
        >
          {sheetBody}
        </KeyboardAvoidingView>
      ) : (
        sheetBody
      )}
    </View>
  );
}

function ModalFallbackSheet({
  visible,
  onClose,
  onClosed,
  closeDisabled,
  height,
  maxHeight,
  keyboardAvoiding,
  sheetStyle,
  children,
}: GlassSheetProps) {
  const [modalMounted, setModalMounted] = useState(visible);

  if (visible && !modalMounted) {
    setModalMounted(true);
  }

  const handleFinishClose = useCallback(() => {
    setModalMounted(false);
    onClosed?.();
  }, [onClosed]);

  if (!modalMounted) return null;

  return (
    <Modal
      visible={modalMounted}
      transparent
      animationType="none"
      onRequestClose={() => {
        if (!closeDisabled) onClose();
      }}
    >
      <GlassSheetContent
        portalId="modal-fallback"
        blurTarget={null}
        visible={visible}
        onClose={onClose}
        onFinishClose={handleFinishClose}
        closeDisabled={closeDisabled}
        height={height}
        maxHeight={maxHeight}
        keyboardAvoiding={keyboardAvoiding}
        sheetStyle={sheetStyle}
      >
        {children}
      </GlassSheetContent>
    </Modal>
  );
}

/**
 * Smooth bottom drawer backed by the screen's BlurOverlayProvider and a non-overshooting Reanimated timing slide.
 */
export function GlassSheet(props: GlassSheetProps) {
  const overlay = useBlurOverlay();
  const rawId = useId();
  const portalId = `glass-sheet-${rawId}`;
  const activeRef = useRef(false);
  const onClosedRef = useRef(props.onClosed);

  useEffect(() => {
    onClosedRef.current = props.onClosed;
  }, [props.onClosed]);

  const handleFinishClose = useCallback(() => {
    activeRef.current = false;
    overlay?.store.remove(portalId);
    onClosedRef.current?.();
  }, [overlay, portalId]);

  useEffect(() => {
    if (!overlay) return;
    if (props.visible) {
      activeRef.current = true;
    }
    if (!activeRef.current) return;

    overlay.store.upsert(
      portalId,
      <GlassSheetContent
        portalId={portalId}
        blurTarget={overlay.blurTarget}
        visible={props.visible}
        onClose={props.onClose}
        onFinishClose={handleFinishClose}
        closeDisabled={props.closeDisabled}
        height={props.height}
        maxHeight={props.maxHeight}
        keyboardAvoiding={props.keyboardAvoiding}
        sheetStyle={props.sheetStyle}
      >
        {props.children}
      </GlassSheetContent>,
    );
  });

  useEffect(() => {
    if (!overlay) return;
    return () => {
      activeRef.current = false;
      overlay.store.remove(portalId);
    };
  }, [overlay, portalId]);

  if (!overlay) {
    return <ModalFallbackSheet {...props} />;
  }

  return null;
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'flex-end',
    zIndex: 50,
  },
  keyboardWrap: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropDim: {
    backgroundColor: Palette.glassSheetBackdrop,
  },
  sheet: {
    overflow: 'hidden',
    backgroundColor: 'transparent',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
  sheetSurfaceRadius: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
});
