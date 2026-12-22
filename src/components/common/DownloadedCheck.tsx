import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { useOfflineDownloads } from '../../hooks/useOfflineDownloads';
import { useTheme } from '../../theme/ThemeProvider';

/**
 * The accent check a saved song carries in a list.
 *
 * It subscribes on its own so a download finishing repaints the mark, not the
 * row -- rows stay memoized and a whole search result does not re-render.
 */
export function DownloadedCheck({ trackId, size = 15, compact = false }: { trackId: string; size?: number; compact?: boolean }) {
  const theme = useTheme();
  const { completed } = useOfflineDownloads();
  if (!completed.some((record) => record.trackId === trackId)) return null;
  return (
    <View style={[styles.frame, compact && styles.compact]} accessible accessibilityLabel="Downloaded">
      <Check color={theme.accent} size={size} strokeWidth={2.6} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: 24, alignItems: 'center', justifyContent: 'center' },
  // Inline next to a title the check should not take a column of its own.
  compact: { width: 16, marginLeft: 4 },
});
