import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { VibeGlyphProps } from '../brand/VibeGlyph';
import { MOTION, THEME } from '../../constants/theme';

/**
 * The bar is glass, not a panel: whatever scrolls behind it shows through a
 * blurred, slightly dimmed layer, and the dimming is what keeps the labels and
 * the active tab readable over a white or bright cover.
 */
export function LiquidTabBarBackground() {
  return (
    <View style={styles.background}>
      <BlurView tint="dark" intensity={70} style={StyleSheet.absoluteFill} />
      <View style={styles.scrim} pointerEvents="none" />
    </View>
  );
}

export function LiquidTabIcon({
  Icon,
  color,
  focused,
}: {
  Icon: React.ComponentType<VibeGlyphProps>;
  color: string;
  focused: boolean;
}) {
  const active = useSharedValue(focused ? 1 : 0);
  const reducedMotion = useReducedMotion();

  useEffect(() => {
    active.value = withTiming(focused ? 1 : 0, {
      duration: reducedMotion ? 0 : MOTION.duration.standard,
      easing: MOTION.easing.out,
    });
  }, [active, focused, reducedMotion]);

  const indicatorStyle = useAnimatedStyle(() => ({
    opacity: active.value,
    transform: [{ scaleX: 0.74 + active.value * 0.26 }],
  }));

  return (
    <View style={styles.iconWrap}>
      <Animated.View style={[styles.indicator, indicatorStyle]} />
      <View style={styles.glyph}><Icon color={color} size={22} strokeWidth={focused ? 2.5 : 2} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  background: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: 'transparent',
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(9, 9, 12, 0.42)',
  },
  iconWrap: {
    width: 46,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
  },
  glyph: { zIndex: 1, alignItems: 'center', justifyContent: 'center' },
  indicator: {
    position: 'absolute',
    width: 42,
    height: 28,
    borderRadius: 14,
    backgroundColor: THEME.surface.signal,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.signal,
  },
});
