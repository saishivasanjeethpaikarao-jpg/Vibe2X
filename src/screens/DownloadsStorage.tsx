import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Download, Trash2 } from 'lucide-react-native';
import { COLORS, FONTS, SIZES, THEME } from '../constants/theme';
import { useLibrary } from '../hooks/useLibrary';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import { downloadManager, offlineMediaService } from '../offline/runtime';
import { useSnackbar } from '../components/common/SnackbarContext';

const formatBytes = (bytes: number) => bytes >= 1024 * 1024 * 1024
  ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
  : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

const SWITCH_LOOK = {
  trackColor: { false: THEME.surface.selected, true: THEME.accent.action },
  thumbColor: THEME.text.primary,
  ios_backgroundColor: THEME.surface.selected,
  ...({ activeThumbColor: THEME.text.primary } as Record<string, unknown>),
};

export default function DownloadsStorageScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { settings, updateSettings } = useLibrary();
  const { records, completed, storageUsed } = useOfflineDownloads();
  const { show } = useSnackbar();
  const [paused, setPaused] = useState(downloadManager.isPaused);
  const busy = records.some((record) => record.status === 'downloading' || record.status === 'queued');

  const clearDownloads = () => Alert.alert('Clear downloads?',
    'This removes offline copies only. Your playlists and Liked Songs stay intact.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear downloads', style: 'destructive', onPress: () => {
        void downloadManager.cancelAll().then(() => offlineMediaService.clear())
          .then(() => show('Offline copies removed'))
          .catch(() => show('Could not remove every offline copy'));
      } },
    ]);

  return <View style={[styles.container, { paddingTop: insets.top + SIZES.sm }]}>
    <View style={styles.header}>
      <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back"><ChevronLeft color={COLORS.text.primary} size={26} /></TouchableOpacity>
      <Text style={styles.title}>Downloads & Storage</Text>
    </View>
    <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }}>
      <View style={styles.group}>
        <View style={styles.row}><View style={styles.copy}><Text style={styles.label}>Wi-Fi only</Text><Text style={styles.detail}>Future eligible downloads use Wi-Fi.</Text></View><Switch value={settings.wifiOnlyDownloads} onValueChange={(value) => updateSettings({ wifiOnlyDownloads: value })} accessibilityLabel="Wi-Fi only downloads" {...SWITCH_LOOK} /></View>
        <View style={styles.row}><View style={styles.copy}><Text style={styles.label}>Offline mode</Text><Text style={styles.detail}>Play local and valid downloaded files only.</Text></View><Switch value={settings.offlineMode} onValueChange={(value) => updateSettings({ offlineMode: value })} accessibilityLabel="Offline mode" {...SWITCH_LOOK} /></View>
      </View>
      <View style={styles.group}>
        <View style={styles.row}><Text style={styles.label}>Downloaded songs</Text><Text style={styles.value}>{completed.length}</Text></View>
        <View style={styles.row}><Text style={styles.label}>Storage used</Text><Text style={styles.value}>{formatBytes(storageUsed)}</Text></View>
      </View>
      <Text style={styles.section}>Manage downloads</Text>
      {records.length === 0 && (
        <View style={styles.emptyState}>
          <View style={styles.emptyIcon}><Download color={COLORS.text.secondary} size={22} /></View>
          <Text style={styles.emptyTitle}>Nothing saved offline yet</Text>
          <Text style={styles.emptyBody}>Music you add from this device is kept in the app and plays with no network. YouTube songs stay streaming only.</Text>
          <TouchableOpacity
            style={styles.emptyAction}
            onPress={() => (navigation as any).navigate('Main', { screen: 'LibraryTab', params: { section: 'Local Files', sectionRequest: Date.now() } })}
            accessibilityRole="button"
            accessibilityLabel="Open local files to add music"
          >
            <Text style={styles.emptyActionText}>Add music from this device</Text>
          </TouchableOpacity>
        </View>
      )}
      {records.map((record) => <View key={record.trackId} style={styles.record}>
        <View style={styles.copy}><Text style={styles.label} numberOfLines={1}>{record.title ?? record.trackId}</Text><Text style={styles.detail}>{record.status === 'completed' ? `${formatBytes(record.fileSize ?? 0)} • Available offline` : record.status === 'downloading' ? `${record.totalBytes ? Math.round((record.bytesWritten ?? 0) / record.totalBytes * 100) + '% • ' : ''}Downloading…` : record.status}</Text></View>
        {record.status === 'downloading' || record.status === 'queued'
          ? <TouchableOpacity onPress={() => downloadManager.cancel(record.trackId)} accessibilityRole="button" accessibilityLabel={`Cancel ${record.title ?? record.trackId} download`}><Text style={styles.action}>Cancel</Text></TouchableOpacity>
          : record.status === 'completed'
            ? <TouchableOpacity onPress={() => void offlineMediaService.remove(record.trackId).then(() => show('Offline copy removed'))} accessibilityRole="button" accessibilityLabel={`Remove ${record.title ?? record.trackId} offline copy`}><Trash2 color={COLORS.text.secondary} size={20} /></TouchableOpacity>
            : record.track && <TouchableOpacity onPress={() => void downloadManager.download([record.track!]).then((summary) => show(summary.failed ? 'Download failed' : summary.cancelled ? 'Download cancelled' : 'Available offline')).catch(() => show('Could not start download'))} accessibilityRole="button" accessibilityLabel={`Retry ${record.title ?? record.trackId} download`}><Text style={styles.action}>Retry</Text></TouchableOpacity>}
      </View>)}
      {busy && !paused && <TouchableOpacity style={styles.control} onPress={() => { downloadManager.pause(); setPaused(true); }} accessibilityRole="button"><Text style={styles.action}>Pause queued downloads</Text></TouchableOpacity>}
      {busy && paused && <TouchableOpacity style={styles.control} onPress={() => { downloadManager.resume(); setPaused(false); }} accessibilityRole="button"><Text style={styles.action}>Resume downloads</Text></TouchableOpacity>}
      {completed.length > 0 && <TouchableOpacity style={styles.control} onPress={clearDownloads} accessibilityRole="button"><Text style={styles.action}>Clear downloads</Text></TouchableOpacity>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary, paddingHorizontal: SIZES.md },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: SIZES.lg },
  back: { width: 48, height: 48, justifyContent: 'center' },
  title: { fontFamily: FONTS.bold, fontSize: 24, color: COLORS.text.primary, flexShrink: 1 },
  group: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, marginBottom: SIZES.lg, paddingHorizontal: SIZES.md },
  row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: SIZES.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: THEME.border.glass },
  copy: { flex: 1 },
  label: { fontFamily: FONTS.medium, fontSize: 15, color: COLORS.text.primary },
  detail: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.text.secondary, marginTop: 3 },
  value: { fontFamily: FONTS.medium, fontSize: 15, color: COLORS.text.secondary },
  section: { fontFamily: FONTS.medium, fontSize: 16, color: COLORS.text.primary, marginBottom: SIZES.sm },
  empty: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 21, color: COLORS.text.secondary, marginBottom: SIZES.lg },
  emptyState: { alignItems: 'flex-start', paddingVertical: SIZES.md },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.background.elevated, marginBottom: SIZES.md },
  emptyTitle: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.text.primary, marginBottom: SIZES.xs },
  emptyBody: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: COLORS.text.secondary },
  emptyAction: { marginTop: SIZES.md, minHeight: 48, paddingHorizontal: SIZES.md, borderRadius: SIZES.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, alignItems: 'center', justifyContent: 'center' },
  emptyActionText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  record: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: SIZES.md, paddingVertical: SIZES.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: THEME.border.glass },
  action: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.accent.secondary },
  control: { minHeight: 48, justifyContent: 'center' },
});
