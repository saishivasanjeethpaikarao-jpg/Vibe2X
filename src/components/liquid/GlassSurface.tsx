import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { SHADOWS, THEME } from '../../constants/theme';

type Props = {
  children?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  strength?: 'soft' | 'strong' | 'floating';
  blurIntensity?: number;
  accessibilityLabel?: string;
};

/** This palette uses solid tonal layers; art cannot bleed into controls. */
export const GlassSurface = React.memo(function GlassSurface({ children, style, strength = 'soft', accessibilityLabel }: Props) {
  return <View accessibilityLabel={accessibilityLabel} style={[
    styles.base, strength !== 'soft' && styles.strong, strength === 'floating' && SHADOWS.floating, style,
  ]}>{children}</View>;
});

const styles = StyleSheet.create({
  base: { overflow: 'hidden', backgroundColor: THEME.surface.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass },
  strong: { backgroundColor: THEME.surface.glassStrong },
});
