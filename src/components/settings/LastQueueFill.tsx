import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { QueueFillReport, readQueueFill } from '../../playback/queueDiagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * The last automatic queue fill, in plain words.
 *
 * A fill that comes up short because a source failed looks exactly like a fill
 * that had nothing to add. This line says which, so a screenshot is enough to
 * tell a dead catalogue from an unreadable history from an empty library.
 */
export function LastQueueFill() {
  const [report, setReport] = useState<QueueFillReport | null>(null);
  const [checked, setChecked] = useState(false);

  const load = useCallback(() => {
    void readQueueFill().then((next) => {
      setReport(next);
      setChecked(true);
    });
  }, []);

  useEffect(load, [load]);

  const state = (value: string) => (value === 'ok' ? 'ok' : value === 'empty' ? 'nothing' : 'failed');

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last queue fill</Text>
        <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh last queue fill">
          <Text style={styles.refresh}>Refresh</Text>
        </TouchableOpacity>
      </View>
      {report ? (
        <>
          <Text style={styles.value}>
            {`Added ${report.added} of ${report.requested} picks`}
          </Text>
          <Text style={styles.detail}>
            {`catalogue ${state(report.catalogue)} · history ${state(report.history)} · library ${state(report.library)}`}
          </Text>
          <Text style={styles.detail}>{new Date(report.at).toLocaleString()}</Text>
        </>
      ) : (
        <Text style={styles.detail}>{checked ? 'No fill recorded yet.' : 'Checking…'}</Text>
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
