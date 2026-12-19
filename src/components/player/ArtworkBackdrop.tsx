import React, { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { THEME } from '../../constants/theme';

/** Heavy enough that text sits on it, light enough that the photo still reads. */
const BLUR = 60;
/** The cover is drawn larger than the screen so the blur never shows an edge. */
const OVERSIZE = 1.35;

type Props = {
  /** The cover to sit behind the screen. */
  uri?: string | null;
  /** Used only when there is no cover, so a missing one gives a clean ground. */
  fallbackColor?: string | null;
};

function alpha(hex: string, value: number): string {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return `rgba(0,0,0,${value})`;
  const int = parseInt(match[1], 16);
  return `rgba(${(int >> 16) & 255},${(int >> 8) & 255},${int & 255},${value})`;
}

/**
 * The song's own cover, blurred, behind the whole screen.
 *
 * Two layers so a track change cross-fades rather than cuts, a dark gradient
 * toward the bottom so the transport and the text keep their contrast against a
 * bright poster, and the sampled colour only when there is no cover at all.
 */
export function ArtworkBackdrop({ uri, fallbackColor }: Props) {
  const [layers, setLayers] = useState<{ current: string | null; previous: string | null }>({
    current: uri ?? null,
    previous: null,
  });
  const fade = useSharedValue(1);
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  useEffect(() => {
    const next = uri ?? null;
    if (next === layers.current) return;
    setLayers((old) => ({ current: next, previous: old.current }));
    fade.value = 0;
    fade.value = withTiming(1, { duration: 420 });
  }, [uri, layers.current, fade]);

  const cover = [styles.cover, Platform.OS === 'web' ? ({ filter: `blur(${BLUR}px)` } as object) : null];

  return (
    <View style={[StyleSheet.absoluteFill, styles.ground]} pointerEvents="none" accessible={false}>
      {layers.previous ? (
        <Image source={{ uri: layers.previous }} style={cover} blurRadius={BLUR} accessible={false} />
      ) : null}
      {layers.current ? (
        <Animated.View style={[StyleSheet.absoluteFill, fadeStyle]}>
          <Image source={{ uri: layers.current }} style={cover} blurRadius={BLUR} accessible={false} />
          <BlurView intensity={55} tint="dark" experimentalBlurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
        </Animated.View>
      ) : fallbackColor ? (
        <LinearGradient
          colors={[alpha(fallbackColor, 0.95), alpha(fallbackColor, 0.45), alpha(fallbackColor, 0)]}
          locations={[0, 0.45, 0.9]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {/* Keeps white text and the transport readable over a bright cover. */}
      <LinearGradient
        colors={['rgba(0,0,0,0.28)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.92)']}
        locations={[0, 0.52, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { backgroundColor: THEME.background.primary, overflow: 'hidden' },
  cover: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: `${OVERSIZE * 100}%`,
    height: `${OVERSIZE * 100}%`,
    transform: [{ translateX: '-50%' }, { translateY: '-50%' }],
  },
});
