import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { readTintSample, TintReport, tintReasonWords } from '../../theme/tintDiagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * What the last cover-art sample produced, or why it produced nothing.
 *
 * The player's background no longer depends on this, but a null here is what
 * makes a flat screen look like a bug when it is really a missing module or an
 * undecodable image. It says which.
 */
export function LastTintSample() {
  const [report, setReport] = React.useState<TintReport | null>(null);
  const [checked, setChecked] = React.useState(false);

  const load = React.useCallback(() => {
    void readTintSample().then((next) => { setReport(next); setChecked(true); });
  }, []);

  React.useEffect(load, [load]);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last cover colour</Text>
        <Text style={styles.refresh} accessibilityRole="button" onPress={load}>Refresh</Text>
      </View>
      {report ? (
        <>
          <Text style={styles.value}>
            {report.colour ? `${report.colour} from ${report.source}` : `None: ${tintReasonWords(report.reason)}`}
          </Text>
          <Text style={styles.detail}>
            {`${report.source} · ${report.reason}${report.rgb ? ` · rgb(${report.rgb.r},${report.rgb.g},${report.rgb.b})` : ''}`}
          </Text>
          {!!report.detail && <Text style={styles.detail}>{report.detail}</Text>}
          <Text style={styles.detail}>{`${report.host ?? 'local file'} · ${new Date(report.at).toLocaleString()}`}</Text>
        </>
      ) : (
        <Text style={styles.detail}>{checked ? 'No cover sampled since this build was installed.' : 'Checking…'}</Text>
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
