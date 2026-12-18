import React from 'react';
import { StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { COLORS } from '../../constants/theme';

/**
 * Fades the top edge of a scrolling list into the screen background.
 *
 * A list clips at its own top edge, which can cut a row of text in half right
 * under a header. The fade makes that edge read as deliberate instead of
 * broken. Purely visual: it never takes a touch.
 */
export const TopFade: React.FC<{ height?: number }> = ({ height = 20 }) => (
  <LinearGradient
    pointerEvents="none"
    colors={[COLORS.background, 'rgba(0,0,0,0)']}
    style={[styles.fade, { height }]}
  />
);

const styles = StyleSheet.create({
  fade: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 3 },
});
