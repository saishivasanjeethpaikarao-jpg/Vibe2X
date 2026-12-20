import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Keyboard, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronLeft, Download, ListPlus, Pause, Play, Trash2 } from 'lucide-react-native';
import { COLORS, FONTS, SIZES, THEME } from '../constants/theme';
import { useLibrary } from '../hooks/useLibrary';
import { useTheme } from '../theme/ThemeProvider';
import { usePlayer } from '../hooks/usePlayer';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import { downloadManager, offlineMediaService } from '../offline/runtime';
import { DownloadRecord } from '../offline/types';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { LiquidSheet } from '../components/liquid/LiquidSheet';
import { confirmLocalMutation } from '../core/confirmedMutation';
import { useSnackbar } from '../components/common/SnackbarContext';

const FOLDER = 'vibe2x-offline';

const formatBytes = (bytes: number) => bytes >= 1024 * 1024 * 1024
  ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
  : `${(bytes / 1024 ** 2).toFixed(1)} MB`;

const formatDate = (at?: number) => (at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '');

/** The format the file is stored as, taken from its extension, never guessed. */
const formatChip = (record: DownloadRecord) => {
  const uri = record.localUri ?? '';
  const match = /\.([a-z0-9]+)$/i.exec(uri);
  return match ? match[1].toUpperCase() : null;
};

const switchLook = (control: string) => ({
  trackColor: { false: THEME.surface.selected, true: control },
  thumbColor: THEME.text.primary,
  ios_backgroundColor: THEME.surface.selected,
  ...({ activeThumbColor: THEME.text.primary } as Record<string, unknown>),
});

export default function DownloadsStorageScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { settings, updateSettings, createPlaylist } = useLibrary();
  const { playTrack, currentTrack, isPlaying, togglePlayPause } = usePlayer();
  const { records, completed, storageUsed } = useOfflineDownloads();
  const { show } = useSnackbar();
  const [paused, setPaused] = useState(downloadManager.isPaused);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState(new Set<string>());
  const [sheet, setSheet] = useState<'playlist' | 'remove' | null>(null);
  const [playlistName, setPlaylistName] = useState('');
  const [working, setWorking] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (event) => setKeyboardHeight(event.endCoordinates.height));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const finishSelection = () => { setSelecting(false); setSelection(new Set()); };
  const busy = records.some((record) => record.status === 'downloading' || record.status === 'queued');

  const ordered = useMemo(
    () => [...records].sort((a, b) => (b.downloadedAt ?? 0) - (a.downloadedAt ?? 0)),
    [records]
  );

  const selected = ordered.filter((record) => record.status === 'completed' && selection.has(record.trackId));
  const selectedTracks = selected.flatMap((record) => record.track ? [record.track] : []);
  /** The first few chosen titles, so a wrong selection shows before the playlist exists. */
  const selectionNames = (() => {
    const names = selectedTracks.map((track) => track.title).filter(Boolean);
    if (!names.length) return '';
    const shown = names.slice(0, 3);
    const rest = names.length - shown.length;
    return rest > 0 ? `${shown.join(' · ')} · +${rest} more` : shown.join(' · ');
  })();
  const allSelected = completed.length > 0 && completed.length === selected.length;
  const toggleSelection = (id: string) => setSelection((previous) => {
    const updated = new Set(previous);
    if (updated.has(id)) updated.delete(id); else updated.add(id);
    return updated;
  });

  const removeSelection = async () => {
    if (working || !selected.length) return;
    setWorking(true);
    try {
      const results = await Promise.allSettled(selected.map((record) => offlineMediaService.remove(record.trackId)));
      const removed = results.filter((result) => result.status === 'fulfilled' && result.value).length;
      setSheet(null);
      if (removed === selected.length) { finishSelection(); show(`Removed ${removed} ${removed === 1 ? 'download' : 'downloads'}`); }
      else show(`Removed ${removed} of ${selected.length} downloads. Try again for the rest.`);
    } finally { setWorking(false); }
  };

  const saveSelection = async () => {
    const name = playlistName.trim();
    if (working || !name || !selectedTracks.length) return;
    setWorking(true);
    try {
      const saved = await confirmLocalMutation(() => { createPlaylist(name, selectedTracks); }, () => {
        Keyboard.dismiss(); setSheet(null); setPlaylistName(''); finishSelection(); show(`Created ${name}`);
      });
      if (!saved) show('Could not save playlist');
    } catch { show('Could not save playlist'); }
    finally { setWorking(false); }
  };

  const clearDownloads = () => Alert.alert('Clear downloads?',
    'This removes offline copies only. Your playlists and Liked Songs stay intact.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear downloads', style: 'destructive', onPress: () => {
        void downloadManager.cancelAll().then(() => offlineMediaService.clear())
          .then(() => show('Offline copies removed'))
          .catch(() => show('Could not remove every offline copy'));
      } },
    ]);

  const play = (record: DownloadRecord) => {
    if (!record.track) return;
    if (currentTrack?.id === record.trackId) { togglePlayPause(); return; }
    playTrack(record.track, { tracks: completed.map((item) => item.track).filter(Boolean) as never[], label: 'Downloads' });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top + SIZES.sm }]}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
          <ChevronLeft color={COLORS.text.primary} size={26} />
        </TouchableOpacity>
        <Text style={styles.title}>Downloads</Text>
        {!!completed.length || selecting ? <TouchableOpacity style={styles.selectControl} onPress={() => selecting ? finishSelection() : setSelecting(true)} accessibilityRole="button" accessibilityLabel={selecting ? 'Done selecting downloads' : 'Select downloads'} accessibilityState={{ expanded: selecting }}>
          <Text style={[styles.action, { color: theme.accent }]}>{selecting ? 'Done' : 'Select'}</Text>
        </TouchableOpacity> : null}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }} showsVerticalScrollIndicator={false}>
        <Text style={styles.summary}>
          {`${completed.length} ${completed.length === 1 ? 'song' : 'songs'} · ${formatBytes(storageUsed)} · ${FOLDER}`}
        </Text>

        <View style={styles.storageStrip}>
          <View style={[styles.storageFill, { backgroundColor: theme.control, flex: Math.max(0.02, Math.min(1, storageUsed / Math.max(1, storageUsed + 4 * 1024 ** 3))) }]} />
          <View style={{ flex: Math.max(0.02, Math.min(1, (4 * 1024 ** 3) / Math.max(1, storageUsed + 4 * 1024 ** 3))) }} />
        </View>
        <Text style={styles.storageCaption}>{`${formatBytes(storageUsed)} saved in this app`}</Text>

        {ordered.length === 0 && (
          <View style={styles.emptyState}>
            <View style={styles.emptyIcon}><Download color={COLORS.text.secondary} size={22} /></View>
            <Text style={styles.emptyTitle}>Nothing saved offline yet</Text>
            <Text style={styles.emptyBody}>Save a song from the player or a playlist and it plays with no network.</Text>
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

        {selecting && <View style={styles.selectionSummary}>
          <Text style={styles.label}>{selected.length} selected</Text>
          <TouchableOpacity style={styles.selectControl} accessibilityRole="button" onPress={() => setSelection(allSelected ? new Set() : new Set(completed.map((record) => record.trackId)))}>
            <Text style={[styles.action, { color: theme.accent }]}>{allSelected ? 'Deselect all' : 'Select all'}</Text>
          </TouchableOpacity>
        </View>}

        {(selecting ? ordered.filter((record) => record.status === 'completed') : ordered).map((record) => {
          const chip = formatChip(record);
          const playing = currentTrack?.id === record.trackId && isPlaying;
          return (
            <View key={record.trackId} style={styles.record}>
              <MusicArtwork uri={record.track?.albumImageUrl} style={styles.art} iconSize={18} />
              <View style={styles.copy}>
                <View style={styles.titleRow}>
                  <Text style={styles.recordTitle} numberOfLines={1}>{record.title ?? record.trackId}</Text>
                  {!!chip && <View style={styles.chip}><Text style={styles.chipText}>{chip}</Text></View>}
                </View>
                <Text style={styles.recordArtist} numberOfLines={1}>{record.track?.artist.name ?? record.source}</Text>
                <Text style={styles.recordMeta} numberOfLines={1}>
                  {record.status === 'completed'
                    ? `${formatBytes(record.fileSize ?? 0)}${record.downloadedAt ? ` · ${formatDate(record.downloadedAt)}` : ''}`
                    : record.status === 'downloading'
                      ? `${record.totalBytes ? `${Math.round(((record.bytesWritten ?? 0) / record.totalBytes) * 100)}% · ` : ''}Downloading…`
                      : record.status === 'failed'
                        ? `Did not finish${record.error ? ` · ${record.error}` : ''} · Retry`
                        : record.status === 'queued'
                          ? 'Waiting to download'
                          : record.status === 'cancelled'
                            ? 'Cancelled · Retry'
                            : record.status}
                </Text>
              </View>
              {selecting ? <TouchableOpacity style={styles.selectControl} onPress={() => toggleSelection(record.trackId)} accessibilityRole="checkbox" accessibilityLabel={record.title ?? record.trackId} accessibilityState={{ checked: selection.has(record.trackId) }}>
                <View style={[styles.checkbox, selection.has(record.trackId) && { backgroundColor: theme.accent, borderColor: theme.accent }]}>
                  {selection.has(record.trackId) && <Check color={THEME.text.inverse} size={17} />}
                </View>
              </TouchableOpacity> : record.status === 'completed' ? (
                <>
                  <TouchableOpacity
                    style={styles.rowButton}
                    onPress={() => play(record)}
                    accessibilityRole="button"
                    accessibilityLabel={playing ? `Pause ${record.title ?? record.trackId}` : `Play ${record.title ?? record.trackId}`}
                  >
                    {playing ? <Pause color={COLORS.text.primary} size={20} /> : <Play color={COLORS.text.primary} size={20} />}
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.rowButton}
                    onPress={() => void offlineMediaService.remove(record.trackId).then(() => show('Offline copy removed'))}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${record.title ?? record.trackId}`}
                  >
                    <Trash2 color={COLORS.text.secondary} size={19} />
                  </TouchableOpacity>
                </>
              ) : record.status === 'downloading' || record.status === 'queued' ? (
                <TouchableOpacity style={styles.rowButton} onPress={() => downloadManager.cancel(record.trackId)} accessibilityRole="button" accessibilityLabel={`Cancel ${record.title ?? record.trackId} download`}>
                  <Text style={styles.action}>Cancel</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={styles.rowButton}
                  onPress={() => {
                    // An older record can be here without its track object;
                    // the non-null assertion made that a crash on tap.
                    if (!record.track) {
                      show('This download needs its song again. Find it in Search and save it.');
                      return;
                    }
                    void downloadManager.download([record.track])
                      .then((summary) => show(summary.failed ? 'Download failed' : summary.cancelled ? 'Download cancelled' : 'Available offline'))
                      .catch(() => show('Could not start download'));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Retry ${record.title ?? record.trackId} download`}
                >
                  <Text style={styles.action}>Retry</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}

        {!selecting && <>
        <Text style={styles.sectionLabel}>PLAYBACK</Text>
        <View style={styles.group}>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.label}>Wi-Fi only</Text>
              <Text style={styles.detail}>Downloads wait for Wi-Fi.</Text>
            </View>
            <Switch value={settings.wifiOnlyDownloads} onValueChange={(value) => updateSettings({ wifiOnlyDownloads: value })} accessibilityLabel="Wi-Fi only downloads" {...switchLook(theme.control)} />
          </View>
          <View style={styles.row}>
            <View style={styles.copy}>
              <Text style={styles.label}>Offline mode</Text>
              <Text style={styles.detail}>Play local and saved files only.</Text>
            </View>
            <Switch value={settings.offlineMode} onValueChange={(value) => updateSettings({ offlineMode: value })} accessibilityLabel="Offline mode" {...switchLook(theme.control)} />
          </View>
        </View>

        {busy && !paused && <TouchableOpacity style={styles.control} onPress={() => { downloadManager.pause(); setPaused(true); }} accessibilityRole="button" accessibilityLabel="Pause queued downloads"><Text style={styles.action}>Pause queued downloads</Text></TouchableOpacity>}
        {busy && paused && <TouchableOpacity style={styles.control} onPress={() => { downloadManager.resume(); setPaused(false); }} accessibilityRole="button" accessibilityLabel="Resume downloads"><Text style={styles.action}>Resume downloads</Text></TouchableOpacity>}
        {completed.length > 0 && <TouchableOpacity style={styles.control} onPress={clearDownloads} accessibilityRole="button" accessibilityLabel="Clear downloads"><Text style={styles.action}>Clear downloads</Text></TouchableOpacity>}
        </>}
      </ScrollView>
      {selecting && <View style={[styles.dock, { paddingBottom: insets.bottom + SIZES.sm }]}>
        <TouchableOpacity style={[styles.dockButton, { backgroundColor: theme.accent }, !selectedTracks.length && styles.weak]} disabled={!selectedTracks.length} onPress={() => { setPlaylistName(''); setSheet('playlist'); }} accessibilityRole="button">
          <ListPlus size={19} color={THEME.text.inverse} /><Text style={styles.dockPrimary}>Create playlist</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.dockButton, styles.removeButton, !selected.length && styles.weak]} disabled={!selected.length} onPress={() => setSheet('remove')} accessibilityRole="button">
          <Trash2 size={18} color="#ffb4ba" /><Text style={styles.removeText}>Remove downloads</Text>
        </TouchableOpacity>
        <Text style={styles.dockNote}>Removes offline copies only. Playlists and likes stay.</Text>
      </View>}
      <LiquidSheet visible={Boolean(sheet)} keyboardOffset={sheet === 'playlist' ? keyboardHeight : 0} onClose={() => { if (!working) setSheet(null); }} accessibilityLabel={sheet === 'playlist' ? 'Create playlist from downloads' : 'Remove selected downloads'}>
        {sheet === 'playlist' ? <>
          <Text style={styles.title}>Create playlist</Text>
          <Text style={styles.sheetDetail}>{selectedTracks.length} {selectedTracks.length === 1 ? 'song' : 'songs'} from Downloads</Text>
          <Text style={styles.sheetNames} numberOfLines={3}>{selectionNames}</Text>
          <TextInput style={styles.nameInput} placeholder="Playlist name" placeholderTextColor={COLORS.text.secondary} value={playlistName} onChangeText={setPlaylistName} maxLength={60} editable={!working} accessibilityLabel="Playlist name" />
          <TouchableOpacity style={[styles.dockButton, { backgroundColor: theme.accent }, (!playlistName.trim() || working) && styles.weak]} disabled={!playlistName.trim() || working} onPress={() => { void saveSelection(); }} accessibilityRole="button"><Text style={styles.dockPrimary}>Create playlist</Text></TouchableOpacity>
        </> : <>
          <Text style={styles.title}>Remove {selected.length} {selected.length === 1 ? 'download' : 'downloads'}?</Text>
          <Text style={styles.sheetDetail}>This removes the offline files. Playlists and likes stay.</Text>
          <TouchableOpacity style={[styles.dockButton, styles.removeButton]} disabled={working || !selected.length} onPress={() => { void removeSelection(); }} accessibilityRole="button"><Text style={styles.removeText}>Remove downloads</Text></TouchableOpacity>
        </>}
        <TouchableOpacity style={styles.dockButton} disabled={working} onPress={() => setSheet(null)} accessibilityRole="button"><Text style={styles.label}>Cancel</Text></TouchableOpacity>
      </LiquidSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  selectControl: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIZES.sm, marginLeft: 'auto' },
  selectionSummary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', borderBottomColor: COLORS.glassBorder, borderBottomWidth: StyleSheet.hairlineWidth },
  checkbox: { width: 24, height: 24, borderRadius: 7, borderWidth: 1, borderColor: COLORS.text.secondary, alignItems: 'center', justifyContent: 'center' },
  dock: { backgroundColor: THEME.background.elevated, marginHorizontal: -SIZES.md, paddingHorizontal: SIZES.md, paddingTop: SIZES.md, gap: SIZES.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: COLORS.glassBorder },
  dockButton: { minHeight: 46, borderRadius: 10, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: SIZES.sm },
  dockPrimary: { fontFamily: FONTS.bold, color: THEME.text.inverse, fontSize: 15 },
  removeButton: { backgroundColor: 'rgba(255,112,124,0.13)', borderColor: 'rgba(255,112,124,0.36)', borderWidth: 1 },
  removeText: { fontFamily: FONTS.medium, color: '#ffb4ba', fontSize: 15 },
  dockNote: { fontFamily: FONTS.regular, color: COLORS.text.secondary, fontSize: 11, textAlign: 'center' },
  weak: { opacity: 0.42 },
  sheetDetail: { color: COLORS.text.secondary, marginTop: SIZES.sm },
  sheetNames: { fontFamily: FONTS.medium, color: THEME.text.primary, fontSize: 13, marginBottom: SIZES.md },
  nameInput: { minHeight: 46, marginBottom: SIZES.md, paddingHorizontal: SIZES.sm, backgroundColor: THEME.surface.raised, color: THEME.text.primary, borderRadius: 10 },
  container: { flex: 1, backgroundColor: THEME.background.primary, paddingHorizontal: SIZES.md },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: SIZES.sm },
  back: { width: 44, height: 44, justifyContent: 'center' },
  title: { fontFamily: FONTS.bold, fontSize: 26, color: COLORS.text.primary, flexShrink: 1 },
  summary: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.text.secondary, marginBottom: SIZES.md },
  storageStrip: { height: 6, borderRadius: 3, overflow: 'hidden', flexDirection: 'row', backgroundColor: THEME.surface.raised },
  storageFill: { backgroundColor: THEME.accent.action },
  storageCaption: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.secondary, marginTop: 6, marginBottom: SIZES.lg },
  record: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingVertical: SIZES.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: THEME.border.glass },
  art: { width: 48, height: 48, borderRadius: SIZES.radius.sm, backgroundColor: THEME.surface.raised },
  artFallback: { alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recordTitle: { fontFamily: FONTS.bold, fontSize: 15, color: COLORS.text.primary, flexShrink: 1 },
  chip: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, backgroundColor: THEME.surface.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass },
  chipText: { fontFamily: FONTS.medium, fontSize: 9, letterSpacing: 0.8, color: COLORS.text.secondary },
  recordArtist: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.text.secondary, marginTop: 2 },
  recordMeta: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.muted, marginTop: 2 },
  rowButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  action: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.accent.secondary },
  sectionLabel: { fontFamily: FONTS.medium, fontSize: 11, letterSpacing: 1.4, color: COLORS.text.muted, marginTop: SIZES.xl, marginBottom: SIZES.sm },
  group: { backgroundColor: THEME.background.elevated, borderRadius: SIZES.radius.md, paddingHorizontal: SIZES.md },
  row: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: SIZES.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: THEME.border.glass },
  label: { fontFamily: FONTS.medium, fontSize: 15, color: COLORS.text.primary },
  detail: { fontFamily: FONTS.regular, fontSize: 13, color: COLORS.text.secondary, marginTop: 2 },
  emptyState: { alignItems: 'flex-start', paddingVertical: SIZES.lg },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.background.elevated, marginBottom: SIZES.md },
  emptyTitle: { fontFamily: FONTS.bold, fontSize: 17, color: COLORS.text.primary, marginBottom: SIZES.xs },
  emptyBody: { fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20, color: COLORS.text.secondary },
  emptyAction: { marginTop: SIZES.md, minHeight: 48, paddingHorizontal: SIZES.md, borderRadius: SIZES.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: COLORS.glassBorder, alignItems: 'center', justifyContent: 'center' },
  emptyActionText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  control: { minHeight: 48, justifyContent: 'center' },
});
