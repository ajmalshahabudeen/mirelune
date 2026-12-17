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
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  type StyleProp,
  StyleSheet,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { BlurSurface, useBlurOverlay } from '@/components/BlurOverlayHost';
import { Palette } from '@/constants/theme';

const OPEN_DURATION_MS = 220;
const CLOSE_DURATION_MS = 170;
const OPEN_EASING = Easing.out(Easing.cubic);
const CLOSE_EASING = Easing.in(Easing.cubic);
const DIALOG_RADIUS = 22;

interface GlassDialogProps {
  visible: boolean;
  onClose: () => void;
  onClosed?: () => void;
  closeDisabled?: boolean;
  closeLabel?: string;
  maxWidth?: number;
  keyboardAvoiding?: boolean;
  cardStyle?: StyleProp<ViewStyle>;
  children: ReactNode;
}

interface GlassDialogContentProps extends Omit<GlassDialogProps, 'onClosed'> {
  portalId: string;
  blurTarget: RefObject<ComponentRef<typeof View> | null> | null;
  onFinishClose: () => void;
}

function GlassDialogContent({
  portalId,
  blurTarget,
  visible,
  onClose,
  onFinishClose,
  closeDisabled = false,
  closeLabel = 'Close dialog',
  maxWidth = 420,
  keyboardAvoiding = false,
  cardStyle,
  children,
}: GlassDialogContentProps) {
  const overlay = useBlurOverlay();
  const reduceMotion = useReducedMotion();

  const progress = useSharedValue(reduceMotion && visible ? 1 : 0);
  const enteredRef = useRef(false);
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
      enteredRef.current = true;
      if (reduceMotion) {
        progress.set(1);
        return;
      }
      progress.set(withTiming(1, { duration: OPEN_DURATION_MS, easing: OPEN_EASING }));
      return;
    }

    if (!enteredRef.current || reduceMotion) {
      enteredRef.current = false;
      onFinishCloseRef.current();
      return;
    }

    progress.set(
      withTiming(0, { duration: CLOSE_DURATION_MS, easing: CLOSE_EASING }, (finished) => {
        if (finished) {
          scheduleOnRN(handleClosedOnJS);
        }
      }),
    );
  }, [handleClosedOnJS, progress, reduceMotion, visible]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
  }));

  const animatedCardStyle = useAnimatedStyle(() => {
    const p = progress.get();
    return {
      opacity: p,
      transform: [{ scale: interpolate(p, [0, 1], [0.96, 1]) }],
    };
  });

  const dialogCard = (
    <Animated.View style={[styles.card, { maxWidth }, animatedCardStyle, cardStyle]}>
      <BlurSurface
        blurTarget={blurTarget}
        intensity={22}
        tintColor="rgba(0, 0, 0, 0.82)"
        borderRadius={DIALOG_RADIUS}
      />
      <View style={styles.cardContent}>{children}</View>
      <View pointerEvents="none" style={styles.cardBorderOverlay} />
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
        accessibilityLabel={closeLabel}
        disabled={closeDisabled || !visible}
        style={StyleSheet.absoluteFill}
        onPress={onClose}
      />
      {keyboardAvoiding ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          pointerEvents="box-none"
          style={styles.centerWrap}
        >
          {dialogCard}
        </KeyboardAvoidingView>
      ) : (
        <View pointerEvents="box-none" style={styles.centerWrap}>
          {dialogCard}
        </View>
      )}
    </View>
  );
}

function ModalFallbackDialog({
  visible,
  onClose,
  onClosed,
  closeDisabled,
  closeLabel,
  maxWidth,
  keyboardAvoiding,
  cardStyle,
  children,
}: GlassDialogProps) {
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
      <GlassDialogContent
        portalId="modal-fallback"
        blurTarget={null}
        visible={visible}
        onClose={onClose}
        onFinishClose={handleFinishClose}
        closeDisabled={closeDisabled}
        closeLabel={closeLabel}
        maxWidth={maxWidth}
        keyboardAvoiding={keyboardAvoiding}
        cardStyle={cardStyle}
      >
        {children}
      </GlassDialogContent>
    </Modal>
  );
}

/**
 * Centered black-tinted translucent glass dialog backed by BlurOverlayProvider.
 */
export function GlassDialog(props: GlassDialogProps) {
  const overlay = useBlurOverlay();
  const rawId = useId();
  const portalId = `glass-dialog-${rawId}`;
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
      <GlassDialogContent
        portalId={portalId}
        blurTarget={overlay.blurTarget}
        visible={props.visible}
        onClose={props.onClose}
        onFinishClose={handleFinishClose}
        closeDisabled={props.closeDisabled}
        closeLabel={props.closeLabel}
        maxWidth={props.maxWidth}
        keyboardAvoiding={props.keyboardAvoiding}
        cardStyle={props.cardStyle}
      >
        {props.children}
      </GlassDialogContent>,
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
    return <ModalFallbackDialog {...props} />;
  }

  return null;
}

const styles = StyleSheet.create({
  container: {
    zIndex: 60,
  },
  backdropDim: {
    backgroundColor: Palette.glassSheetBackdrop,
  },
  centerWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    borderRadius: DIALOG_RADIUS,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  cardContent: {
    zIndex: 1,
    padding: 18,
    gap: 14,
  },
  cardBorderOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    borderRadius: DIALOG_RADIUS,
    borderWidth: 1,
    borderColor: Palette.glassSheetBorder,
  },
});
