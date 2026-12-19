import React from 'react';
import { StyleSheet, View } from 'react-native';
import { THEME } from '../../constants/theme';
import { VibeGlyph } from './VibeGlyph';
import { useTheme } from '../../theme/ThemeProvider';

export const TrackMark = React.memo(function TrackMark({ trackId, large = false }: { trackId: string; large?: boolean }) {
  const theme = useTheme();
  return <View style={[styles.frame, large && styles.large]} pointerEvents="none" accessible={false}>
    <VibeGlyph name="track" seed={trackId} color={theme.accent} size={large ? 26 : 16} strokeWidth={large ? 1.8 : 1.65} />
  </View>;
});

const styles = StyleSheet.create({
  frame: { height: 24, width: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 8,
    backgroundColor: THEME.surface.signal, borderColor: THEME.border.signal, borderWidth: StyleSheet.hairlineWidth },
  large: { width: 44, height: 42, borderRadius: 13 },
});
