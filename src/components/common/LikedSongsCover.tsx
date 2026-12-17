import React from 'react';
import { View, StyleSheet, ViewStyle } from 'react-native';
import { Heart } from 'lucide-react-native';
import { THEME, SIZES } from '../../constants/theme';

interface LikedSongsCoverProps {
  size: number;
  style?: ViewStyle;
  empty?: boolean;
}

export function LikedSongsCover({ size, style, empty = false }: LikedSongsCoverProps) {
  return (
    <View
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius: SIZES.radius.sm,
        },
        style,
      ]}
    >
      <View style={styles.innerFrame} />
      <Heart
        size={size * 0.4}
        color={THEME.text.primary}
        fill={empty ? 'transparent' : THEME.text.primary}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    backgroundColor: THEME.surface.raised,
    alignItems: 'center',
    overflow: 'hidden',
  },
  innerFrame: {
    ...StyleSheet.absoluteFill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
});
