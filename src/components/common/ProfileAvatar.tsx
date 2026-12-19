import React from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { User } from 'lucide-react-native';
import { COLORS, THEME } from '../../constants/theme';

/**
 * The user's photo as a circle, or a person glyph until one is picked.
 *
 * Every place the account is shown uses this, so the same picture follows him
 * from the home header to Settings.
 */
export const ProfileAvatar = React.memo(function ProfileAvatar({
  uri,
  size,
  accent,
}: {
  uri?: string | null;
  size: number;
  accent?: string;
}) {
  const frame = {
    width: size,
    height: size,
    borderRadius: size / 2,
  };
  if (uri) {
    return <Image source={{ uri }} style={[styles.base, frame]} accessibilityIgnoresInvertColors accessibilityLabel="Profile photo" />;
  }
  return (
    <View style={[styles.base, styles.empty, frame, accent ? { borderColor: accent } : null]}>
      <User color={COLORS.text.secondary} size={Math.round(size * 0.46)} />
    </View>
  );
});

const styles = StyleSheet.create({
  base: {
    backgroundColor: THEME.surface.interactive,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
