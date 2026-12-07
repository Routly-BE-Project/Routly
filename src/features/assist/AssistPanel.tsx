import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  SlideInDown,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isOverlay } from '../../../modules/routly-assist';

import { closeOverlay } from './assistActions';
import { cm, GradientButton, GradientFill, RBadge, T } from './closeModeUi';

const PANEL_RADIUS = 30;
const BORDER = 2;
/** Swipe the panel down this far (or fast) to dismiss. */
const DISMISS_DY = 90;

/**
 * Close mode's floating panel over whatever is behind (dimmed when the native side made the
 * window see-through): 2 px brand-gradient border pulsing slowly, swipe down or tap outside
 * to dismiss. Holds no data. Layout per CLOSE_MODE_SPEC.md §3.
 */
export function AssistPanel({
  header,
  compact = false,
  above,
  children,
}: {
  /** The header row; default: badge + "Routly"; null when the children bring their own. */
  header?: ReactNode;
  /** Answer / hand-off screens: tighter padding and gaps. */
  compact?: boolean;
  /** A card floating above the panel (Unlock to book). */
  above?: ReactNode;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const [overlay] = useState(isOverlay);

  const dragY = useSharedValue(0);
  const pan = Gesture.Pan()
    .activeOffsetY(12)
    .onUpdate((e) => {
      dragY.value = Math.max(0, e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > DISMISS_DY || e.velocityY > 900) runOnJS(closeOverlay)();
      else dragY.value = withSpring(0);
    });
  const panelDrag = useAnimatedStyle(() => ({ transform: [{ translateY: dragY.value }] }));

  // Slow pulse of the gradient border (2.4 s).
  const pulse = useSharedValue(0.55);
  useEffect(() => {
    pulse.value = withRepeat(
      withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [pulse]);
  const glow = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <GestureHandlerRootView style={styles.root}>
      <Pressable
        style={[StyleSheet.absoluteFill, overlay ? styles.dim : styles.opaque]}
        onPress={closeOverlay}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      {above && (
        <View style={[styles.above, { top: insets.top + 72 }]} pointerEvents="box-none">
          {above}
        </View>
      )}
      <KeyboardAvoidingView style={styles.bottom} behavior="padding" pointerEvents="box-none">
        <GestureDetector gesture={pan}>
          <Animated.View
            entering={SlideInDown.duration(320).easing(Easing.out(Easing.cubic))}
            style={[styles.panelWrap, { marginBottom: insets.bottom + 16 }, panelDrag]}
          >
            <Animated.View style={[StyleSheet.absoluteFill, glow]} pointerEvents="none">
              <GradientFill radius={PANEL_RADIUS} stops={[cm.teal, cm.blue, cm.violet, cm.teal]} />
            </Animated.View>
            <View style={[styles.panel, compact ? styles.panelCompact : styles.panelRoomy]}>
              {header === undefined ? (
                <View style={styles.header}>
                  <RBadge />
                  <T size={14} weight="medium" color={cm.textMuted}>
                    Routly
                  </T>
                </View>
              ) : (
                header
              )}
              {children}
            </View>
          </Animated.View>
        </GestureDetector>
      </KeyboardAvoidingView>
    </GestureHandlerRootView>
  );
}

/** A message the overlay can't resolve itself, with the way into the app. */
export function OpenRoutlyNotice({ text, onOpen }: { text: string; onOpen: () => void }) {
  return (
    <View style={styles.notice}>
      <T size={16} weight="medium" color={cm.textSoft}>
        {text}
      </T>
      <GradientButton label="Open Routly" onPress={onOpen} style={styles.openApp} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  dim: { backgroundColor: cm.scrim },
  opaque: { backgroundColor: cm.background },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  above: { position: 'absolute', left: 20, right: 20 },
  panelWrap: { marginHorizontal: 10, padding: BORDER, borderRadius: PANEL_RADIUS },
  panel: { backgroundColor: cm.panel, borderRadius: PANEL_RADIUS - BORDER },
  panelRoomy: { paddingTop: 22, paddingHorizontal: 20, paddingBottom: 20, gap: 18 },
  panelCompact: { paddingTop: 18, paddingHorizontal: 16, paddingBottom: 16, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  notice: { gap: 14 },
  openApp: { alignSelf: 'flex-start', paddingHorizontal: 22 },
});
