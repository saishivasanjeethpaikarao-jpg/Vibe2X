import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { PlaybackProblem, readPlaybackProblem } from '../../playback/diagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * The last playback problem, in plain words.
 *
 * Playback failures on a phone cannot be reproduced on a desk, so the app
 * keeps the last one and shows it here. A screenshot of this line is enough to
 * tell a dead resolve from a dropped connection from a source that never
 * started.
 */
export function LastPlaybackProblem() {
  const [problem, setProblem] = useState<PlaybackProblem | null>(null);
  const [checked, setChecked] = useState(false);

  const load = useCallback(() => {
    void readPlaybackProblem().then((next) => {
      setProblem(next);
      setChecked(true);
    });
  }, []);

  useEffect(load, [load]);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last playback problem</Text>
        <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh last playback problem">
          <Text style={styles.refresh}>Refresh</Text>
        </TouchableOpacity>
      </View>
      {problem ? (
        <>
          <Text style={styles.value}>
            {problem.kind === 'source_unplayable'
              ? 'A song was skipped: this phone could not play its source'
              : problem.phase === 'complete'
              ? 'The player reported the end of a track too early'
              : problem.phase === 'native'
                ? 'The player reported an error'
                : 'The track could not be loaded'}
          </Text>
          <Text style={styles.detail}>
            {problem.kind}
            {problem.detail ? ` · ${problem.detail}` : ''}
          </Text>
          <Text style={styles.detail}>{new Date(problem.at).toLocaleString()}</Text>
        </>
      ) : (
        <Text style={styles.detail}>{checked ? 'Nothing recorded yet.' : 'Checking…'}</Text>
      )}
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
