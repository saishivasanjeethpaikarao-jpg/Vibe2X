import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { ArtworkBackdrop } from '../player/ArtworkBackdrop';

type Props = {
  /** The cover to let read through the panel. Without it the panel is plain. */
  uri?: string | null;
  style?: object | object[];
  children?: React.ReactNode;
  accessibilityLabel?: string;
};

/**
 * A translucent panel with the song's own cover blurred behind it.
 *
 * The cover is drawn inside the panel rather than relying on a backdrop filter,
 * because a sheet here is an RN Modal: on Android that is a separate window and
 * a backdrop blur samples nothing. Drawing the art inside makes the panel look
 * the same everywhere, which is what a frosted surface needs to look like.
 */
export function FrostedPanel({ uri, style, children, accessibilityLabel }: Props) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.panel, style]}>
      {!!uri && (
        <View style={StyleSheet.absoluteFill} pointerEvents="none" accessible={false}>
          <ArtworkBackdrop uri={uri} />
          {/* Darkens the photo so text keeps its contrast, and lets the panel
              read as glass rather than as a photo with text on it. */}
          <View style={[StyleSheet.absoluteFill, styles.tint]} />
          <LinearGradient
            colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.03)', 'rgba(0,0,0,0.10)']}
            locations={[0, 0.35, 1]}
            style={StyleSheet.absoluteFill}
          />
        </View>
      )}
      {Platform.OS !== 'web' && (
        <BlurView intensity={28} tint="dark" experimentalBlurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} pointerEvents="none" />
      )}
      <View style={styles.highlight} pointerEvents="none" />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { overflow: 'hidden', backgroundColor: 'rgba(18,18,20,0.34)', borderTopWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.22)' },
  tint: { backgroundColor: 'rgba(10,10,12,0.30)' },
  highlight: { position: 'absolute', top: 0, left: 0, right: 0, height: StyleSheet.hairlineWidth, backgroundColor: 'rgba(255,255,255,0.28)' },
});
