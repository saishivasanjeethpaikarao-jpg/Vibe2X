import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { readSaveFailure, SaveAttempt, saveFailureLine } from '../../offline/saveDiagnostics';
import { FONTS, SIZES, THEME } from '../../constants/theme';

/**
 * Why the last save for offline failed.
 *
 * The toast is one line and disappears; this stays. A policy refusal (Wi-Fi
 * only, no storage) and a refused download look identical in a toast, and this
 * says which one it was, with the status code and whether the resolver's
 * headers were attached.
 */
export function LastSaveError() {
  const [attempt, setAttempt] = React.useState<SaveAttempt | null>(null);
  const [checked, setChecked] = React.useState(false);

  const load = React.useCallback(() => {
    void readSaveFailure().then((next) => { setAttempt(next); setChecked(true); });
  }, []);

  React.useEffect(load, [load]);

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.label}>Last save error</Text>
        <Text style={styles.refresh} accessibilityRole="button" onPress={load}>Refresh</Text>
      </View>
      {attempt ? (
        <>
          <Text style={styles.value} numberOfLines={3}>{`${attempt.title || attempt.trackId}: ${attempt.message}`}</Text>
          <Text style={styles.detail}>{saveFailureLine(attempt)}</Text>
          <Text style={styles.detail}>
            {`headers ${attempt.headersAttached ? 'attached' : 'not attached'} · Wi-Fi only ${attempt.wifiOnly ? 'on' : 'off'} · on Wi-Fi ${attempt.onWifi === null ? 'unknown' : attempt.onWifi ? 'yes' : 'no'}`}
          </Text>
          <Text style={styles.detail}>{new Date(attempt.at).toLocaleString()}</Text>
        </>
      ) : (
        <Text style={styles.detail}>{checked ? 'No save has failed since this build was installed.' : 'Checking…'}</Text>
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
