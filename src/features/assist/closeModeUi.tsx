import { useEffect, useId, useState, type ReactNode } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { PressableBox } from '@/components/routly/PressableBox';
import { fontFamilies } from '@/theme/tokens';

/** Close mode tokens (docs/design/routly-close-mode-design/CLOSE_MODE_SPEC.md §5). */
export const cm = {
  background: '#0B1220',
  scrim: 'rgba(5,8,14,0.45)',
  panel: 'rgba(16,20,30,0.96)',
  surface: '#18202D',
  surfaceAlt: '#151C27',
  chipBg: '#1E2635',
  pickBg: '#0F1B24',
  border: '#2A3647',
  text: '#F2F5F7',
  textSoft: '#C9D3DE',
  textChip: '#DCE4EC',
  textMuted: '#9AA7B6',
  textFaint: '#8794A3',
  textHint: '#7E8B9A',
  badge: '#0A7468',
  badgeText: '#E9FFF9',
  teal: '#3FD3B4',
  tealSoft: '#7FE6CF',
  tealChipBg: '#0F2A2A',
  blue: '#4C8DFF',
  violet: '#A970FF',
  onGradient: '#06121A',
  danger: '#FF8A80',
} as const;

export const GRADIENT = [cm.teal, cm.blue, cm.violet] as const;

type Weight = keyof typeof fontFamilies;

/** Text in Inter (close mode's type). */
export function T({
  size = 14,
  weight = 'regular',
  color = cm.text,
  style,
  ...rest
}: TextProps & { size?: number; weight?: Weight; color?: string; style?: StyleProp<TextStyle> }) {
  return (
    <Text style={[{ fontFamily: fontFamilies[weight], fontSize: size, color }, style]} {...rest} />
  );
}

/**
 * A gradient filling its parent (absolutely positioned), with rounded corners.
 * `stops`: the three brand colours (borders) or teal → blue (buttons).
 */
export function GradientFill({
  radius,
  stops = GRADIENT,
  diagonal = 0.6,
}: {
  radius: number;
  stops?: readonly string[];
  /** y2 of the gradient line: 0 is horizontal, 1 is 45°. */
  diagonal?: number;
}) {
  const id = `cmg${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  // Measured, not "100%": react-native-svg keeps its first size when the parent grows.
  const [size, setSize] = useState({ w: 0, h: 0 });
  return (
    <View
      style={StyleSheet.absoluteFill}
      pointerEvents="none"
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
      }}
    >
      {size.w > 0 && (
        <Svg width={size.w} height={size.h}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="1" y2={diagonal}>
              {stops.map((c, i) => (
                <Stop key={c + i} offset={i / Math.max(1, stops.length - 1)} stopColor={c} />
              ))}
            </LinearGradient>
          </Defs>
          <Rect
            x="0"
            y="0"
            width={size.w}
            height={size.h}
            rx={radius}
            ry={radius}
            fill={`url(#${id})`}
          />
        </Svg>
      )}
    </View>
  );
}

/** Teal → blue pill (the primary action). */
export function GradientButton({
  label,
  onPress,
  height = 46,
  icon,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  height?: number;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const content = (
    <>
      <GradientFill radius={height / 2} stops={[cm.teal, cm.blue]} diagonal={1} />
      <T size={15} weight="bold" color={cm.onGradient}>
        {label}
      </T>
      {icon}
    </>
  );
  const box = [styles.gradientButton, { height, borderRadius: height / 2 }, style];
  // Inside a pressable card the card handles the tap.
  if (!onPress) return <View style={box}>{content}</View>;
  return (
    <PressableBox
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={box}
      pressedStyle={styles.pressed}
    >
      {content}
    </PressableBox>
  );
}

/** Plain dark pill (Back). */
export function GhostButton({
  label,
  onPress,
  style,
}: {
  label: string;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <PressableBox
      onPress={onPress}
      accessibilityRole="button"
      style={[styles.ghost, style]}
      pressedStyle={styles.pressed}
    >
      <T size={14} weight="semibold" color={cm.textChip}>
        {label}
      </T>
    </PressableBox>
  );
}

/** The Routly "R" badge. */
export function RBadge({ size = 28 }: { size?: number }) {
  return (
    <View
      style={[styles.badge, { width: size, height: size, borderRadius: Math.round(size / 3.1) }]}
    >
      <T size={size > 26 ? 15 : 14} weight="bold" color={cm.badgeText}>
        R
      </T>
    </View>
  );
}

/** Suggestion / choice chip. */
export function CmChip({
  label,
  detail,
  icon,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  detail?: string;
  icon?: ReactNode;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <PressableBox
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (detail ? `${label}, ${detail}` : label)}
      style={styles.chip}
      pressedStyle={styles.pressed}
    >
      <View style={styles.chipRow}>
        {icon}
        <T size={13} weight="medium" color={cm.textChip} numberOfLines={1}>
          {label}
        </T>
      </View>
      {detail && (
        <T size={11} color={cm.textFaint} numberOfLines={1}>
          {detail}
        </T>
      )}
    </PressableBox>
  );
}

/** Small info chip (mode, distance, ETA, priority). */
export function InfoChip({ label, accent = false }: { label: string; accent?: boolean }) {
  return (
    <View style={[styles.infoChip, accent && styles.infoChipAccent]}>
      <T size={12} color={accent ? cm.tealSoft : cm.textSoft}>
        {label}
      </T>
    </View>
  );
}

// --- Glyphs the app's icon set doesn't have (24×24, stroked).

const GLYPHS = {
  lock: 'M7 11V8a5 5 0 0 1 10 0v3 M5 11h14v10H5Z',
  keyboard: 'M3 6h18v12H3Z M7 10h.01M11 10h.01M15 10h.01M7 14h10',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3Z M5 11a7 7 0 0 0 14 0 M12 18v3',
  stop: 'M8 8h8v8H8Z',
  arrow: 'M5 12h14M13 6l6 6-6 6',
} as const;

export function Glyph({
  name,
  size = 18,
  color = cm.text,
  strokeWidth = 2,
}: {
  name: keyof typeof GLYPHS;
  size?: number;
  color?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d={GLYPHS[name]}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

// --- Waveform: 16 bars in the gradient colours, moving with the voice level.

const BAR_HEIGHTS = [10, 18, 28, 36, 24, 14, 30, 36, 20, 12, 26, 34, 22, 16, 28, 12];
const BAR_COLORS = [cm.teal, cm.blue, cm.violet];

/**
 * `level` 0..1 (mic volume, smoothed). Each bar breathes on its own phase; its height
 * follows the level, so silence is a low ripple and speech fills the bars.
 */
export function Waveform({ level }: { level: SharedValue<number> }) {
  const phase = useSharedValue(0);
  useEffect(() => {
    phase.value = withRepeat(withTiming(1, { duration: 1000, easing: Easing.linear }), -1, false);
  }, [phase]);
  return (
    <View
      style={styles.wave}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {BAR_HEIGHTS.map((h, i) => (
        <Bar key={i} index={i} height={h} phase={phase} level={level} />
      ))}
    </View>
  );
}

function Bar({
  index,
  height,
  phase,
  level,
}: {
  index: number;
  height: number;
  phase: SharedValue<number>;
  level: SharedValue<number>;
}) {
  const delay = (index % 5) * 0.12;
  const style = useAnimatedStyle(() => {
    const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (phase.value + delay));
    const amp = interpolate(level.value, [0, 1], [0.25, 1]);
    return { transform: [{ scaleY: 0.3 + 0.7 * wave * amp }] };
  });
  return (
    <Animated.View
      style={[styles.bar, { height, backgroundColor: BAR_COLORS[index % 3] }, style]}
    />
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.8 },
  gradientButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    overflow: 'hidden',
  },
  ghost: {
    height: 48,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: cm.border,
    backgroundColor: cm.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: { backgroundColor: cm.badge, alignItems: 'center', justifyContent: 'center' },
  chip: {
    maxWidth: '100%',
    minHeight: 40,
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: cm.border,
    backgroundColor: cm.surface,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  infoChip: {
    borderRadius: 12,
    backgroundColor: cm.chipBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  infoChipAccent: { backgroundColor: cm.tealChipBg },
  wave: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 36,
  },
  bar: { width: 4, borderRadius: 2 },
});
