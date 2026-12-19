import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { FONTS, SIZES, THEME } from '../../constants/theme';
import { usePlayer } from '../../hooks/usePlayer';
import {
  PermissionReport,
  notificationReport,
  openPermissionSettings,
  permissionStatusLabel,
} from '../../features/permissions/permissions';

/**
 * What the app can honestly say about its own media card.
 *
 * Two facts only: whether Android will let a notification be posted, and what
 * the player itself believes it is doing. The notification channel, the
 * foreground service and the system media session live in native code this
 * app's JavaScript cannot read, so they are not printed here rather than
 * guessed at.
 */
export function MediaCardDiagnostics() {
  const { currentTrack, isPlaying } = usePlayer();
  const [report, setReport] = useState<PermissionReport | null>(null);

  const load = useCallback(() => {
    void notificationReport().then(setReport);
  }, []);

  useEffect(load, [load]);

  const allowed = report?.status === 'granted' || report?.status === 'unsupported';

  return (
    <View style={styles.card}>
      <Text style={styles.label}>Now playing card</Text>
      <Text style={styles.value}>
        Notifications: {report ? permissionStatusLabel(report) : 'Checking…'}
      </Text>
      {!!report && !allowed && (
        <Text style={styles.detail}>
          No card can appear on the lock screen or in the shade until this is allowed. The music still plays.
        </Text>
      )}
      <Text style={styles.detail}>
        Player: {currentTrack ? (isPlaying ? 'playing' : 'paused') : 'nothing loaded'}
        {currentTrack ? ` · ${currentTrack.title}` : ''}
      </Text>
      <View style={styles.row}>
        {!!report && !allowed && (
          <TouchableOpacity onPress={() => void openPermissionSettings()} accessibilityRole="button" accessibilityLabel="Open notification settings">
            <Text style={styles.action}>Open notification settings</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel="Refresh media card state">
          <Text style={styles.action}>Refresh</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, padding: SIZES.md, gap: 4 },
  label: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  value: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.primary },
  detail: { fontFamily: FONTS.regular, fontSize: 12, lineHeight: 18, color: THEME.text.secondary },
  row: { flexDirection: 'row', gap: SIZES.md, marginTop: 2 },
  action: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
});
