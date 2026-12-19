import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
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
  /** The player darkens toward the transport; a list wants an even scrim. */
  scrim?: 'bottom' | 'even' | 'queue' | 'player';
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
export function ArtworkBackdrop({ uri, fallbackColor, scrim = 'bottom' }: Props) {
  const next = uri || null;
  const [settled, setSettled] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const requested = useRef(next);
  requested.current = next;
  const candidate = next && next !== settled && next !== failed ? next : null;

  useEffect(() => {
    opacity.setValue(0);
    setFailed(null);
    if (!next) setSettled(null);
    return () => opacity.stopAnimation();
  }, [next, opacity]);

  const blur = scrim === 'queue' ? 24 : BLUR;
  const cover = [styles.cover, Platform.OS === 'web' ? ({ filter: `blur(${blur}px)` } as object) : null];
  return (
    <View style={[StyleSheet.absoluteFill, styles.ground]} pointerEvents="none" accessible={false}>
      {fallbackColor && (
        <LinearGradient
          colors={[alpha(fallbackColor, 0.95), alpha(fallbackColor, 0.45), alpha(fallbackColor, 0)]}
          locations={[0, 0.45, 0.9]}
          style={StyleSheet.absoluteFill}
        />
      )}
      {settled && next && (
        <Image source={{ uri: settled }} style={cover} resizeMode="cover" blurRadius={blur} fadeDuration={0} accessible={false} />
      )}
      {candidate && (
        <Animated.View key={candidate} style={[StyleSheet.absoluteFill, { opacity }]}>
          <Image
            source={{ uri: candidate }} style={cover} resizeMode="cover" blurRadius={blur} fadeDuration={0} accessible={false}
            onLoad={() => {
              if (requested.current !== candidate) return;
              Animated.timing(opacity, { toValue: 1, duration: 420, useNativeDriver: Platform.OS !== 'web' }).start(({ finished }) => {
                if (finished && requested.current === candidate) setSettled(candidate);
              });
            }}
            onError={() => {
              if (requested.current !== candidate) return;
              setFailed(candidate);
              setSettled(null);
            }}
          />
        </Animated.View>
      )}
      {/* Protect both the header and transport; keep the middle open for art. */}
      <LinearGradient
        colors={scrim === 'player'
          ? ['rgba(0,0,0,0.74)', 'rgba(0,0,0,0.54)', 'rgba(0,0,0,0.38)', 'rgba(0,0,0,0.66)']
          : scrim === 'queue'
          ? ['rgba(7,7,13,0.56)', 'rgba(8,8,13,0.43)', 'rgba(6,6,12,0.50)']
          : scrim === 'even'
          ? ['rgba(0,0,0,0.42)', 'rgba(0,0,0,0.46)', 'rgba(0,0,0,0.52)']
          : ['rgba(0,0,0,0.78)', 'rgba(0,0,0,0.72)', 'rgba(0,0,0,0.46)', 'rgba(0,0,0,0.92)']}
        locations={scrim === 'player' ? [0, 0.2, 0.55, 1] : scrim === 'bottom' ? [0, 0.16, 0.42, 1] : [0, 0.44, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { backgroundColor: THEME.background.primary, overflow: 'hidden' },
  cover: {
    position: 'absolute',
    // Inset rather than centred with a transform: a percentage translate does
    // not resolve the same way on every platform, and a short cover would leave
    // the bottom of the screen black.
    left: `-${(OVERSIZE - 1) * 50}%`,
    width: `${OVERSIZE * 100}%`,
    top: `-${(OVERSIZE - 1) * 50}%`,
    height: `${OVERSIZE * 100}%`,
  },
});
