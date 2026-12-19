import React, { useState } from 'react';
import { Image, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Music2 } from 'lucide-react-native';
import { THEME } from '../../constants/theme';

/**
 * Artwork, with a deliberate fallback.
 *
 * A coloured tile where a cover should be reads as a broken image, so a missing
 * cover is a neutral music note on the app's own surface instead. The label is
 * kept for the accessible name only.
 */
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

  return (
    <View style={[styles.frame, style]} accessible={false} accessibilityLabel={label ? `${label} artwork` : undefined}>
      {!showImage && <Music2 size={iconSize} color={THEME.text.secondary} />}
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
});
