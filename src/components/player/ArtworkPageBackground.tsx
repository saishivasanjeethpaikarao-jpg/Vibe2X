import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ArtworkBackdrop } from './ArtworkBackdrop';
import { useArtworkTint } from '../../hooks/useArtworkTint';

/**
 * The page background: the song's own cover, blurred, with the sampled tint
 * layered over it.
 *
 * One component so the player and Settings cannot drift apart. The scrim inside
 * the backdrop is what keeps text readable over a bright poster; the tint adds
 * the song's colour on top of the photo rather than replacing it.
 */
export function ArtworkPageBackground({ uri, scrim = 'even' }: { uri?: string | null; scrim?: 'bottom' | 'even' | 'queue' | 'player' }) {
  const tint = useArtworkTint(uri);
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
      <ArtworkBackdrop uri={uri} fallbackColor={tint} scrim={scrim} />
      <View style={[StyleSheet.absoluteFill, styles.tint]} />
    </View>
  );
}

const styles = StyleSheet.create({
  // A wash of the song's colour over the photo: enough to feel like the cover,
  // light enough that the blurred image still reads through it.
  tint: { backgroundColor: 'rgba(9, 9, 12, 0.18)' },
});
