import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { EndOfSong, endOfSongSummary, readEndOfSong } from '../../playback/diagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * The last song that ended, and what followed it.
 *
 * The one thing a desk cannot answer is what happens when a song ends while
 * the app is not in front of him. This row records the whole run: whether the
 * end arrived, what was chosen next, whether the stream resolved, whether audio
 * started, and whether the app was in the background at the time.
 */
export function LastEndOfSong() {
  const [run, setRun] = useState<EndOfSong | null>(null);
  const [checked, setChecked] = useState(false);

  const load = useCallback(() => {
    void readEndOfSong().then((next) => {
      setRun(next);
      setChecked(true);
    });
  }, []);

  useEffect(load, [load]);

  const summary = endOfSongSummary(run);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last end of song</Text>
        <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh last end of song">
          <Text style={styles.refresh}>Refresh</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.value}>{run ? summary.value : checked ? summary.value : 'Checking…'}</Text>
      {run && <Text style={styles.detail}>{summary.detail}</Text>}
      {run && <Text style={styles.detail}>{new Date(run.at).toLocaleString()}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, padding: SIZES.md, gap: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  refresh: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  value: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.primary },
  detail: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: THEME.text.secondary },
});
