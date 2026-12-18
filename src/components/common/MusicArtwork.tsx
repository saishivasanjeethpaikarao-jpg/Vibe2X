import React, { useState } from 'react';
import { Image, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Music2 } from 'lucide-react-native';
import { FONTS, THEME } from '../../constants/theme';

/**
 * Artwork, with a deliberate fallback.
 *
 * When there is no cover, a flat grey frame with a music note reads as an image
 * that failed to load. Given a label, this instead draws the item's initial on
 * a colour seeded from its name, so the same song, artist, album or language
 * gets the same mark every time and the gap looks designed rather than broken.
 */
function seededColor(seed: string): string {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) | 0;
  }
  const hue = Math.abs(hash) % 360;
  // Deep and desaturated: it sits next to near-black without shouting.
  return `hsl(${hue}, 26%, 22%)`;
}

function initialOf(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  const first = Array.from(trimmed)[0];
  return first.toUpperCase();
}

export function MusicArtwork({
  uri,
  style,
  iconSize = 30,
  label,
}: {
  uri?: string;
  style: StyleProp<ViewStyle>;
  iconSize?: number;
  /** What this artwork stands for; drives the fallback letter and colour. */
  label?: string;
}) {
  const [failedUri, setFailedUri] = useState<string>();
  const showImage = !!uri && failedUri !== uri;
  const initial = label ? initialOf(label) : '';

  return (
    <View
      style={[styles.frame, !showImage && label ? { backgroundColor: seededColor(label) } : null, style]}
      accessible={false}
    >
      {!showImage && (
        initial
          ? <Text style={[styles.initial, { fontSize: Math.max(12, iconSize * 0.9) }]} numberOfLines={1}>
              {initial}
            </Text>
          : <Music2 size={iconSize} color={THEME.text.secondary} />
      )}
      {showImage && (
        <Image
          source={{ uri }}
          resizeMode="cover"
          style={StyleSheet.absoluteFill}
          onError={() => setFailedUri(uri)}
          accessible={false}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    backgroundColor: THEME.surface.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initial: {
    color: THEME.text.primary,
    fontFamily: FONTS.medium,
    opacity: 0.92,
  },
});
