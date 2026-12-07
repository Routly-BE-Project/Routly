import { useEffect, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  SlideInDown,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import { PressableBox } from '@/components/routly/PressableBox';
import { RText } from '@/components/routly/RText';
import { colors, fonts, radius } from '@/theme/routly';

import { isOverlay } from '../../../modules/routly-assist';

import { closeOverlay } from './assistActions';

const PANEL_RADIUS = 24;
const GLOW = 3;
/** Swipe the panel down this far (or fast) to dismiss. */
const DISMISS_DY = 90;

const AnimatedRect = Animated.createAnimatedComponent(Rect);

/**
 * Close mode's floating panel over whatever is behind (dimmed when the native side made the
 * window see-through): Routly brand line, swipe down or tap outside to dismiss. Holds no data.
 */
export function AssistPanel({
  listening = false,
  subtitle,
  children,
}: {
  listening?: boolean;
  /** Next to the brand, e.g. "from your current location". */
  subtitle?: string;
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

  return (
    <GestureHandlerRootView style={styles.root}>
      <Pressable
        style={[StyleSheet.absoluteFill, overlay ? styles.dim : styles.opaque]}
        onPress={closeOverlay}
        accessibilityRole="button"
        accessibilityLabel="Close"
      />
      <KeyboardAvoidingView style={styles.bottom} behavior="padding" pointerEvents="box-none">
        <GestureDetector gesture={pan}>
          <Animated.View
            entering={SlideInDown.duration(320).easing(Easing.out(Easing.cubic))}
            style={[styles.panelWrap, { marginBottom: insets.bottom + 12 }, panelDrag]}
          >
            <Glow listening={listening} />
            <View style={styles.panel}>
              <View style={styles.grabber} />
              <View style={styles.brand}>
                <View style={styles.brandDot} />
                <RText variant="body" size={13} family={fonts.extrabold} color={colors.primary}>
                  Routly
                </RText>
                {subtitle && (
                  <RText variant="caption" size={12}>
                    · {subtitle}
                  </RText>
                )}
              </View>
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
      <RText variant="body" family={fonts.semibold}>
        {text}
      </RText>
      <PressableBox
        onPress={onOpen}
        accessibilityRole="button"
        style={styles.openApp}
        pressedStyle={styles.pressed}
      >
        <RText variant="body" family={fonts.extrabold} color={colors.textOnPrimary}>
          Open Routly
        </RText>
      </PressableBox>
    </View>
  );
}

/** Routly gradient along the panel edge, gently pulsing; stronger while the mic listens. */
function Glow({ listening }: { listening: boolean }) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pulse = useSharedValue(0);
  useEffect(() => {
    pulse.value = 0;
    pulse.value = withRepeat(
      withTiming(1, { duration: listening ? 650 : 1800, easing: Easing.inOut(Easing.sin) }),
      -1,
      true,
    );
  }, [listening, pulse]);
  const low = listening ? 0.45 : 0.35;
  const high = listening ? 1 : 0.75;
  const width = listening ? 2 : 1;
  const props = useAnimatedProps(() => ({
    strokeOpacity: low + (high - low) * pulse.value,
    strokeWidth: GLOW + width * pulse.value,
  }));
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
    >
      {size.w > 0 && (
        <Svg width={size.w} height={size.h}>
          <Defs>
            <LinearGradient id="routlyGlow" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.primary} />
              <Stop offset="1" stopColor={colors.accent} />
            </LinearGradient>
          </Defs>
          <AnimatedRect
            x={GLOW}
            y={GLOW}
            width={size.w - GLOW * 2}
            height={size.h - GLOW * 2}
            rx={PANEL_RADIUS}
            fill="none"
            stroke="url(#routlyGlow)"
            animatedProps={props}
          />
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  dim: { backgroundColor: 'rgba(0,0,0,0.4)' },
  opaque: { backgroundColor: colors.background },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  panelWrap: { marginHorizontal: 12, padding: GLOW },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: PANEL_RADIUS,
    padding: 16,
    gap: 12,
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brandDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  notice: { gap: 10 },
  openApp: {
    alignSelf: 'flex-start',
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  pressed: { opacity: 0.8 },
});
