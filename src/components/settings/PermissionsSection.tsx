import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FONTS, SIZES, THEME } from '../../constants/theme';
import {
  PermissionReport,
  openPermissionSettings,
  permissionStatusLabel,
  readPermissionReports,
  requestPermission,
} from '../../features/permissions/permissions';

/**
 * Every permission the app needs, its real state, and the one button that can
 * change it. A refusal is shown as a refusal: nothing here is dimmed or hidden.
 */
export function PermissionsSection({ reports: given }: { reports?: PermissionReport[] } = {}) {
  const [reports, setReports] = useState<PermissionReport[]>(given ?? []);

  const load = useCallback(() => {
    if (given) {
      setReports(given);
      return;
    }
    void readPermissionReports().then(setReports);
  }, [given]);

  useEffect(load, [load]);

  const ask = useCallback(async (report: PermissionReport) => {
    if (!report.canAsk) {
      void openPermissionSettings();
      return;
    }
    await requestPermission(report.id);
    load();
  }, [load]);

  return (
    <View style={styles.card}>
      {reports.map((report) => (
        <View key={report.id} style={styles.row}>
          <View style={styles.text}>
            <Text style={styles.label}>{report.title}</Text>
            <Text style={styles.state}>{permissionStatusLabel(report)}</Text>
            {report.status !== 'granted' && report.status !== 'unsupported' && (
              <Text style={styles.why}>{report.breaks}</Text>
            )}
          </View>
          {report.status !== 'granted' && report.status !== 'unsupported' && (
            <TouchableOpacity
              style={styles.action}
              onPress={() => void ask(report)}
              accessibilityRole="button"
              accessibilityLabel={`${report.canAsk ? 'Allow' : 'Open settings for'} ${report.title}`}
            >
              <Text style={styles.actionText}>{report.canAsk ? 'Allow' : 'Settings'}</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, padding: SIZES.md, gap: SIZES.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm },
  text: { flex: 1, gap: 2 },
  label: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  state: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  why: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 17, color: THEME.text.secondary },
  action: { paddingHorizontal: SIZES.md, paddingVertical: 8, borderRadius: SIZES.radius.pill, backgroundColor: THEME.surface.selected },
  actionText: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.primary },
});
