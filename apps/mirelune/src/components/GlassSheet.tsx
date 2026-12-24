import {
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
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Platform,
  Pressable,
  type ScrollViewProps as RNScrollViewProps,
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
  type LayoutAnimationFunction,
  LinearTransition,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import { BlurSurface, useBlurOverlay } from '@/components/BlurOverlayHost';
import { Palette } from '@/constants/theme';

const OPEN_DURATION_MS = 240;
const CLOSE_DURATION_MS = 190;
const SNAP_BACK_DURATION_MS = 210;
const OPEN_EASING = Easing.out(Easing.cubic);
const CLOSE_EASING = Easing.in(Easing.cubic);
const SHEET_FAIL_OFFSET_X: [number, number] = [-24, 24];

// Lay out the new panel at its natural size once. Move its top edge from
// the previous position without stretching the artwork, text or controls.
const slideSheet: LayoutAnimationFunction = ({ currentOriginY, targetOriginY }) => {
  'worklet';
  return {
    initialValues: { transform: [{ translateY: currentOriginY - targetOriginY }] },
    animations: {
      transform: [{ translateY: withTiming(0, {
        duration: OPEN_DURATION_MS,
        easing: Easing.bezier(0.32, 0.72, 0, 1),
      }) }],
    },
  };
};
const sheetLayout = Platform.OS === 'web'
  ? LinearTransition.duration(OPEN_DURATION_MS).easing(Easing.bezier(0.32, 0.72, 0, 1))
  : slideSheet;

interface GlassSheetScrollContextValue {
  activeScrollCount: SharedValue<number>;
  reportScrollOffset: (scrollId: string, offsetY: number) => void;
  clearScrollOffset: (scrollId: string) => void;
}

// Keep PanGesture in its own context so worklet closures inside SheetScrollView never capture
// the gesture object (which carries a non-copyable WorkletEventHandler and freezes relations).
const GlassSheetPanContext = createContext<PanGesture | undefined>(undefined);
const GlassSheetScrollContext = createContext<GlassSheetScrollContextValue | null>(null);

type SheetScrollViewProps = Omit<ComponentProps<typeof GHScrollView>, 'onBegin' | 'onFinalize'>;

/**
 * ScrollView inside a GlassSheet that coordinates vertical scrolling with intelligent
 * sheet drag-to-dismiss: scrolls normally when scrolled down or swiping up, and hands off
 * smoothly to dragging the sheet closed once at the top.
 */
export function SheetScrollView({
  onScroll,
  simultaneousWith,
  scrollEventThrottle = 16,
  bounces = false,
  overScrollMode = 'never',
  ...rest
}: SheetScrollViewProps) {
  const scrollId = useId();
  const panGesture = useContext(GlassSheetPanContext);
  const scrollCtx = useContext(GlassSheetScrollContext);
  const activeScrollCount = scrollCtx?.activeScrollCount;
  const reportScrollOffset = scrollCtx?.reportScrollOffset;
  const clearScrollOffset = scrollCtx?.clearScrollOffset;
  const touchActiveSV = useSharedValue(false);

  const mergedSimultaneous = useMemo(() => {
    if (!panGesture) return simultaneousWith;
    if (!simultaneousWith) return panGesture;
    return Array.isArray(simultaneousWith)
      ? [panGesture, ...simultaneousWith]
      : [panGesture, simultaneousWith];
  }, [panGesture, simultaneousWith]);

  const handleBegin = useCallback(() => {
    'worklet';
    if (activeScrollCount && !touchActiveSV.get()) {
      touchActiveSV.set(true);
      activeScrollCount.set(activeScrollCount.get() + 1);
    }
  }, [activeScrollCount, touchActiveSV]);

  const handleFinalize = useCallback(() => {
    'worklet';
    if (activeScrollCount && touchActiveSV.get()) {
      touchActiveSV.set(false);
      activeScrollCount.set(Math.max(0, activeScrollCount.get() - 1));
    }
  }, [activeScrollCount, touchActiveSV]);

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      reportScrollOffset?.(scrollId, event.nativeEvent.contentOffset.y);
      onScroll?.(event);
    },
    [onScroll, reportScrollOffset, scrollId],
  );

  useEffect(() => {
    if (!clearScrollOffset && !activeScrollCount) return;
    return () => {
      clearScrollOffset?.(scrollId);
      if (activeScrollCount) {
        scheduleOnUI(() => {
          'worklet';
          if (touchActiveSV.get()) {
            touchActiveSV.set(false);
            activeScrollCount.set(Math.max(0, activeScrollCount.get() - 1));
          }
        });
      }
    };
  }, [activeScrollCount, clearScrollOffset, scrollId, touchActiveSV]);

  return (
    <GHScrollView
      {...rest}
      bounces={bounces}
      overScrollMode={overScrollMode}
      scrollEventThrottle={scrollEventThrottle}
      disableReanimated={false}
      disallowInterruption={false}
      yieldsToContinuousGestures
      simultaneousWith={mergedSimultaneous}
      onBegin={handleBegin}
      onFinalize={handleFinalize}
      onScroll={handleScroll}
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
  const renderScrollComponent = useCallback(
    (scrollProps: RNScrollViewProps) => <SheetScrollView {...scrollProps} />,
    [],
  );

  return (
    <RNFlatList
      {...rest}
      bounces={bounces}
      overScrollMode={overScrollMode}
      scrollEventThrottle={scrollEventThrottle}
      renderScrollComponent={renderScrollComponent}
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
  animateContentChanges?: boolean;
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
  animateContentChanges = false,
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
  const activeScrollCountSV = useSharedValue(0);
  const dragEngagedSV = useSharedValue(false);
  const dragBaseYSV = useSharedValue(0);
  const lastVelocityYSV = useSharedValue(0);
  const dismissingByDragSV = useSharedValue(false);

  const enteredRef = useRef(false);
  const measuredHeightRef = useRef(0);
  const visibleRef = useRef(visible);
  const prevVisibleRef = useRef(visible);
  const scrollOffsetsRef = useRef(new Map<string, number>());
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

  const panConfig = useMemo(
    () => ({
      activeOffsetY: 8,
      failOffsetX: SHEET_FAIL_OFFSET_X,
      onBegin: () => {
        'worklet';
        if (dismissingByDragSV.get()) return;
        dragEngagedSV.set(false);
        dragBaseYSV.set(0);
        lastVelocityYSV.set(0);
      },
      onUpdate: (event: { translationY: number; changeY: number; velocityY: number }) => {
        'worklet';
        if (dismissingByDragSV.get() || !visibleSV.get()) return;
        lastVelocityYSV.set(event.velocityY);
        const sheetH = measuredHeightSV.get() > 0 ? measuredHeightSV.get() : windowHeightSV.get();

        if (!dragEngagedSV.get()) {
          if (activeScrollCountSV.get() > 0) {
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
      onDeactivate: (event: { velocityY: number }) => {
        'worklet';
        lastVelocityYSV.set(event.velocityY);
      },
      onFinalize: () => {
        'worklet';
        const wasEngaged = dragEngagedSV.get();
        dragEngagedSV.set(false);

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
    }),
    [
      activeScrollCountSV,
      backdropOpacity,
      closeDisabledSV,
      dismissingByDragSV,
      dragBaseYSV,
      dragEngagedSV,
      handleClosedOnJS,
      lastVelocityYSV,
      measuredHeightSV,
      notifyDragCloseOnJS,
      reduceMotionSV,
      scrollOffsetSV,
      translateY,
      visibleSV,
      windowHeightSV,
    ],
  );

  const panGesture = usePanGesture(panConfig);

  const reportScrollOffset = useCallback(
    (scrollId: string, offsetY: number) => {
      scrollOffsetsRef.current.set(scrollId, offsetY);
      let maxOffset = 0;
      for (const value of scrollOffsetsRef.current.values()) {
        if (value > maxOffset) maxOffset = value;
      }
      scrollOffsetSV.set(maxOffset);
    },
    [scrollOffsetSV],
  );

  const clearScrollOffset = useCallback(
    (scrollId: string) => {
      if (!scrollOffsetsRef.current.delete(scrollId)) return;
      let maxOffset = 0;
      for (const value of scrollOffsetsRef.current.values()) {
        if (value > maxOffset) maxOffset = value;
      }
      scrollOffsetSV.set(maxOffset);
    },
    [scrollOffsetSV],
  );

  const scrollContextValue = useMemo<GlassSheetScrollContextValue>(
    () => ({
      activeScrollCount: activeScrollCountSV,
      reportScrollOffset,
      clearScrollOffset,
    }),
    [activeScrollCountSV, clearScrollOffset, reportScrollOffset],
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
    const justOpened = visible && !prevVisibleRef.current;
    prevVisibleRef.current = visible;
    visibleRef.current = visible;
    visibleSV.set(visible);

    if (visible) {
      dismissingByDragSV.set(false);
      if (justOpened) {
        scrollOffsetsRef.current.clear();
        scrollOffsetSV.set(0);
        activeScrollCountSV.set(0);
      }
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
    activeScrollCountSV,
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

  const size = height !== undefined ? { height } : { maxHeight };
  const resize = animateContentChanges && !reduceMotion && height === undefined;
  const extendGlass = resize && Platform.OS !== 'web';
  const surface = <BlurSurface blurTarget={blurTarget} intensity={24} borderTopRadius={24} />;
  const draggableSheet = (
    <GestureDetector gesture={panGesture}>
      <Animated.View
        onLayout={handleSheetLayout}
        style={[
          styles.sheet,
          resize ? styles.resizingSheet : size,
          animatedSheetStyle,
          sheetStyle,
        ]}
      >
        {extendGlass ? (
          // Keep the glass behind the departing rows when the new panel is shorter.
          <View pointerEvents="none" style={[styles.surface, { height: windowHeight }]}>
            {surface}
          </View>
        ) : surface}
        <GlassSheetPanContext.Provider value={panGesture}>
          <GlassSheetScrollContext.Provider value={scrollContextValue}>
            {children}
          </GlassSheetScrollContext.Provider>
        </GlassSheetPanContext.Provider>
        <View
          pointerEvents="none"
          style={[styles.sheetBorderOverlay, extendGlass && { height: windowHeight }]}
        />
      </Animated.View>
    </GestureDetector>
  );

  // Keep the drag transform independent of the panel transition.
  const sheetBody = resize ? (
    <Animated.View layout={sheetLayout} style={size}>
      {draggableSheet}
    </Animated.View>
  ) : draggableSheet;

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
  animateContentChanges,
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
        animateContentChanges={animateContentChanges}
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
        animateContentChanges={props.animateContentChanges}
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
  resizingSheet: {
    flexShrink: 1,
    overflow: Platform.OS === 'web' ? 'hidden' : 'visible',
  },
  surface: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    overflow: 'hidden',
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
