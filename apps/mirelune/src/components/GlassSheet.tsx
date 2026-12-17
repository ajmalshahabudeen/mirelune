import React, {
  type ComponentProps,
  type ComponentRef,
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  type DimensionValue,
  FlatList as RNFlatList,
  type FlatListProps as RNFlatListProps,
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
import {
  GestureDetector,
  type PanGesture,
  ScrollView as GHScrollView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  type SharedValue,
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
const SNAP_BACK_DURATION_MS = 210;
const OPEN_EASING = Easing.out(Easing.cubic);
const CLOSE_EASING = Easing.in(Easing.cubic);

interface GlassSheetDragContextValue {
  panGesture: PanGesture;
  scrollOffset: SharedValue<number>;
  inScrollable: SharedValue<boolean>;
}

const GlassSheetDragContext = createContext<GlassSheetDragContextValue | null>(null);

/**
 * ScrollView inside a GlassSheet that coordinates vertical scrolling with intelligent
 * sheet drag-to-dismiss: scrolls normally when scrolled down or swiping up, and hands off
 * smoothly to dragging the sheet closed once at the top.
 */
export function SheetScrollView({
  onScroll,
  scrollEventThrottle = 16,
  bounces = false,
  overScrollMode = 'never',
  ...rest
}: ComponentProps<typeof GHScrollView>) {
  const dragCtx = useContext(GlassSheetDragContext);

  useEffect(() => {
    if (!dragCtx) return;
    dragCtx.scrollOffset.set(0);
    return () => {
      dragCtx.inScrollable.set(false);
      dragCtx.scrollOffset.set(0);
    };
  }, [dragCtx]);

  return (
    <GHScrollView
      {...rest}
      bounces={bounces}
      overScrollMode={overScrollMode}
      scrollEventThrottle={scrollEventThrottle}
      disableReanimated={false}
      disallowInterruption={false}
      yieldsToContinuousGestures
      simultaneousWith={dragCtx?.panGesture}
      onBegin={() => {
        'worklet';
        if (dragCtx) {
          dragCtx.inScrollable.set(true);
        }
      }}
      onFinalize={() => {
        'worklet';
        if (dragCtx) {
          dragCtx.inScrollable.set(false);
        }
      }}
      onScroll={(event) => {
        if (dragCtx) {
          dragCtx.scrollOffset.set(event.nativeEvent.contentOffset.y);
        }
        onScroll?.(event);
      }}
    />
  );
}

/**
 * FlatList inside a GlassSheet backed by SheetScrollView for coordinated drag-to-dismiss.
 */
export function SheetFlatList<ItemT>({
  bounces = false,
  overScrollMode = 'never',
  scrollEventThrottle = 16,
  ...rest
}: Omit<RNFlatListProps<ItemT>, 'renderScrollComponent'>) {
  return (
    <RNFlatList
      {...rest}
      bounces={bounces}
      overScrollMode={overScrollMode}
      scrollEventThrottle={scrollEventThrottle}
      renderScrollComponent={(scrollProps) => <SheetScrollView {...scrollProps} />}
    />
  );
}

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
  const windowHeightSV = useSharedValue(windowHeight);
  const measuredHeightSV = useSharedValue(0);
  const visibleSV = useSharedValue(visible);
  const closeDisabledSV = useSharedValue(closeDisabled);
  const reduceMotionSV = useSharedValue(reduceMotion);

  const scrollOffsetSV = useSharedValue(0);
  const inScrollableSV = useSharedValue(false);
  const dragEngagedSV = useSharedValue(false);
  const dragBaseYSV = useSharedValue(0);
  const lastVelocityYSV = useSharedValue(0);
  const dismissingByDragSV = useSharedValue(false);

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

  useEffect(() => {
    windowHeightSV.set(windowHeight);
  }, [windowHeight, windowHeightSV]);

  useEffect(() => {
    closeDisabledSV.set(closeDisabled);
  }, [closeDisabled, closeDisabledSV]);

  useEffect(() => {
    reduceMotionSV.set(reduceMotion);
  }, [reduceMotion, reduceMotionSV]);

  const handleClosedOnJS = useCallback(() => {
    dismissingByDragSV.set(false);
    if (visibleRef.current) return;
    enteredRef.current = false;
    onFinishCloseRef.current();
  }, [dismissingByDragSV]);

  const notifyDragCloseOnJS = useCallback(() => {
    onCloseRef.current();
  }, []);

  const panGesture = usePanGesture({
    activeOffsetY: 8,
    failOffsetX: [-24, 24],
    onBegin: () => {
      'worklet';
      if (dismissingByDragSV.get()) return;
      dragEngagedSV.set(false);
      dragBaseYSV.set(0);
      lastVelocityYSV.set(0);
    },
    onUpdate: (event) => {
      'worklet';
      if (dismissingByDragSV.get() || !visibleSV.get()) return;
      lastVelocityYSV.set(event.velocityY);
      const sheetH = measuredHeightSV.get() > 0 ? measuredHeightSV.get() : windowHeightSV.get();

      if (!dragEngagedSV.get()) {
        if (inScrollableSV.get()) {
          // Wait until the inner scroll reaches the top and the user pulls downward.
          if (scrollOffsetSV.get() > 2 || event.changeY <= 0) {
            return;
          }
        } else if (event.translationY <= 2) {
          return;
        }
        dragEngagedSV.set(true);
        dragBaseYSV.set(event.translationY);
      }

      const rawDelta = event.translationY - dragBaseYSV.get();
      const resistedY = closeDisabledSV.get()
        ? Math.max(0, rawDelta * 0.22)
        : Math.max(0, rawDelta);

      const clampedY = Math.min(sheetH, resistedY);
      translateY.set(clampedY);
      backdropOpacity.set(Math.max(0, Math.min(1, 1 - clampedY / Math.max(sheetH, 1))));
    },
    onDeactivate: (event) => {
      'worklet';
      lastVelocityYSV.set(event.velocityY);
    },
    onFinalize: () => {
      'worklet';
      const wasEngaged = dragEngagedSV.get();
      dragEngagedSV.set(false);
      inScrollableSV.set(false);

      if (!wasEngaged || dismissingByDragSV.get()) return;

      const sheetH = measuredHeightSV.get() > 0 ? measuredHeightSV.get() : windowHeightSV.get();
      const currentY = translateY.get();
      const velocityY = lastVelocityYSV.get();
      const projectedY = currentY + velocityY * 0.18;

      const shouldDismiss =
        !closeDisabledSV.get() &&
        ((velocityY > 650 && currentY > 12) ||
          currentY > sheetH * 0.32 ||
          (projectedY > sheetH * 0.45 && velocityY > 150));

      if (shouldDismiss) {
        dismissingByDragSV.set(true);
        scheduleOnRN(notifyDragCloseOnJS);

        const remaining = Math.max(0, sheetH - currentY);
        const speed = Math.max(velocityY, 950);
        const duration = reduceMotionSV.get()
          ? 0
          : Math.max(105, Math.min(210, Math.round((remaining / speed) * 1000)));

        backdropOpacity.set(withTiming(0, { duration, easing: CLOSE_EASING }));
        translateY.set(
          withTiming(sheetH, { duration, easing: Easing.out(Easing.quad) }, (finished) => {
            if (finished) {
              scheduleOnRN(handleClosedOnJS);
            }
          }),
        );
      } else {
        const duration = reduceMotionSV.get() ? 0 : SNAP_BACK_DURATION_MS;
        backdropOpacity.set(withTiming(1, { duration, easing: OPEN_EASING }));
        translateY.set(withTiming(0, { duration, easing: OPEN_EASING }));
      }
    },
  });

  const dragContextValue = useMemo<GlassSheetDragContextValue>(
    () => ({
      panGesture,
      scrollOffset: scrollOffsetSV,
      inScrollable: inScrollableSV,
    }),
    [inScrollableSV, panGesture, scrollOffsetSV],
  );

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
    visibleSV.set(visible);

    if (visible) {
      dismissingByDragSV.set(false);
      scrollOffsetSV.set(0);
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

    if (dismissingByDragSV.get()) {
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
  }, [
    backdropOpacity,
    dismissingByDragSV,
    handleClosedOnJS,
    reduceMotion,
    scrollOffsetSV,
    translateY,
    visible,
    visibleSV,
    windowHeight,
  ]);

  const handleSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight <= 0) return;
      measuredHeightRef.current = nextHeight;
      measuredHeightSV.set(nextHeight);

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
    [backdropOpacity, measuredHeightSV, reduceMotion, translateY],
  );

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.get(),
  }));

  const animatedSheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.get() }],
  }));

  const sheetBody = (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        onLayout={handleSheetLayout}
        style={[
          styles.sheet,
          height !== undefined ? { height } : { maxHeight },
          animatedSheetStyle,
          sheetStyle,
        ]}
      >
        <BlurSurface blurTarget={blurTarget} intensity={24} borderTopRadius={24} />
        <GlassSheetDragContext.Provider value={dragContextValue}>
          {children}
        </GlassSheetDragContext.Provider>
        <View pointerEvents="none" style={styles.sheetBorderOverlay} />
      </Animated.View>
    </GestureDetector>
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
 * Smooth, draggable bottom drawer backed by BlurOverlayProvider and coordinated scroll handoff.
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
  },
  sheetBorderOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
});
