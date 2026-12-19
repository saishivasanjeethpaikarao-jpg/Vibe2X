import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { LiquidSheet } from '../liquid/LiquidSheet';
import { FONTS, SIZES, THEME } from '../../constants/theme';
import {
  PermissionReport,
  needsAttention,
  openPermissionSettings,
  permissionStatusLabel,
  readPermissionReports,
  requestMissingPermissions,
} from '../../features/permissions/permissions';

type Props = {
  visible: boolean;
  onClose: () => void;
  onSettled?: (reports: PermissionReport[]) => void;
  /** Real states, when the caller already has them. A preview seam. */
  reports?: PermissionReport[];
};

/**
 * One sheet, one sequence: everything the app needs, in the user's terms, with
 * what stops working if it is refused. Asking here is what makes the answer
 * visible later; asking from a background path is how the media card came to
 * be missing without a word.
 */
export function PermissionSheet({ visible, onClose, onSettled, reports: given }: Props) {
  const [reports, setReports] = useState<PermissionReport[]>(given ?? []);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (given) {
      setReports(given);
      return;
    }
    void readPermissionReports().then(setReports);
  }, [given]);

  useEffect(() => {
    if (visible) load();
  }, [visible, load]);

  const missing = needsAttention(reports);
  const askable = missing.filter((report) => report.canAsk);
  const stuck = missing.filter((report) => !report.canAsk);

  const allow = useCallback(async () => {
    setBusy(true);
    const next = await requestMissingPermissions();
    setReports(next);
    setBusy(false);
    onSettled?.(next);
    if (!needsAttention(next).length) onClose();
  }, [onClose, onSettled]);

  const openSettings = useCallback(() => {
    void openPermissionSettings();
  }, []);

  return (
    <LiquidSheet visible={visible} onClose={onClose} accessibilityLabel="Permissions">
      <View style={styles.body}>
        <Text style={styles.title}>{missing.length === 1 ? 'One thing Vibe2X needs' : 'Two things Vibe2X needs'}</Text>
        <Text style={styles.subtitle}>
          Android asks once. You can change either of these later in Settings.
        </Text>

        {missing.map((report) => (
          <View key={report.id} style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{report.title}</Text>
              <Text style={styles.rowWhy}>{report.why}</Text>
              {report.status === 'denied' && <Text style={styles.rowBreaks}>{report.breaks}</Text>}
              <Text style={styles.rowState}>{permissionStatusLabel(report)}</Text>
            </View>
          </View>
        ))}

        {!!askable.length && (
          <TouchableOpacity
            style={[styles.primary, busy && styles.primaryBusy]}
            onPress={allow}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Allow these permissions"
          >
            <Text style={styles.primaryText}>{busy ? 'Asking…' : 'Allow'}</Text>
          </TouchableOpacity>
        )}

        {!!stuck.length && (
          <TouchableOpacity
            style={styles.outline}
            onPress={openSettings}
            accessibilityRole="button"
            accessibilityLabel="Open Android settings to allow permissions"
          >
            <Text style={styles.outlineText}>Open settings</Text>
          </TouchableOpacity>
        )}

        {!!stuck.length && (
          <Text style={styles.footnote}>
            Android will not ask again for something already refused twice. Turning it on there is the only way back.
          </Text>
        )}

        <TouchableOpacity style={styles.secondary} onPress={onClose} accessibilityRole="button" accessibilityLabel="Not now">
          <Text style={styles.secondaryText}>Not now</Text>
        </TouchableOpacity>
      </View>
    </LiquidSheet>
  );
}

const styles = StyleSheet.create({
  body: { paddingHorizontal: SIZES.lg, paddingBottom: SIZES.lg, gap: SIZES.sm },
  title: { fontFamily: FONTS.bold, fontSize: 22, color: THEME.text.primary, letterSpacing: -0.3 },
  subtitle: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: THEME.text.secondary, marginBottom: SIZES.xs },
  row: { paddingVertical: SIZES.sm, gap: 2 },
  rowText: { gap: 3 },
  rowTitle: { fontFamily: FONTS.medium, fontSize: 16, color: THEME.text.primary },
  rowWhy: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.secondary },
  rowBreaks: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.primary },
  rowState: { fontFamily: FONTS.medium, fontSize: 12, color: THEME.text.secondary },
  primary: { marginTop: SIZES.md, minHeight: 54, borderRadius: SIZES.radius.pill, backgroundColor: THEME.text.primary, alignItems: 'center', justifyContent: 'center' },
  primaryBusy: { opacity: 0.7 },
  primaryText: { fontFamily: FONTS.medium, fontSize: 16, color: THEME.text.inverse },
  outline: { minHeight: 52, borderRadius: SIZES.radius.pill, borderWidth: 1, borderColor: THEME.surface.selected, alignItems: 'center', justifyContent: 'center', marginTop: SIZES.sm },
  outlineText: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary },
  footnote: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: THEME.text.secondary, marginTop: SIZES.xs },
  secondary: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  secondaryText: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.secondary },
});
