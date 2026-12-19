import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONTS, SIZES } from '../../constants/theme';
import { usePlayer } from '../../hooks/usePlayer';

/**
 * The offline / back-online bar, on every screen rather than only the player.
 *
 * It takes its own layout space above the navigator instead of floating over
 * it, so it never covers the first row of a list, and because it sits outside
 * the navigator it cannot push the mini player or the glass tab bar around.
 */
export function AppConnectionBar() {
  const { connectionBar } = usePlayer();
  const insets = useSafeAreaInsets();
  if (!connectionBar) return null;
  return (
    <View
      style={[styles.bar, { paddingTop: insets.top + 5 }]}
      accessibilityLiveRegion="polite"
      accessibilityLabel={connectionBar}
    >
      <Text style={styles.text}>{connectionBar}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: '#1C1D24',
    paddingBottom: 5,
    paddingHorizontal: SIZES.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: { color: '#F4F4F5', fontFamily: FONTS.medium, fontSize: 12 },
});
