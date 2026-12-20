import React, { useMemo } from 'react';
import { Alert, ScrollView, Share, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { ArrowDownToLine, Disc3, ListEnd, ListMinus, ListMusic, ListPlus, Mic2, Share2, Sparkles } from 'lucide-react-native';
import { Track } from '../../core/types';
import { FONTS, SIZES, THEME } from '../../constants/theme';
import { useLibrary } from '../../hooks/useLibrary';
import { usePlayer } from '../../hooks/usePlayer';
import { LiquidSheet } from '../liquid/LiquidSheet';
import { openArtist } from '../../navigation/navigationRef';
import { trackMenuItems, TrackMenuId } from './trackMenu';
import { useOfflineDownloads } from '../../hooks/useOfflineDownloads';
import { downloadManager, offlineMediaService } from '../../offline/runtime';
import { WifiConsentNeeded } from '../../offline/DownloadManager';
import { useSnackbar } from '../common/SnackbarContext';

type Props = {
  track: Track | null;
  visible: boolean;
  onClose: () => void;
  onAddToPlaylist: (track: Track) => void;
  /** Only a playlist row can offer removal, and only it passes this. */
  onRemoveFromPlaylist?: (track: Track) => void;
};

const ICONS: Record<TrackMenuId, React.ComponentType<{ color?: string; size?: number }>> = {
  share: Share2,
  addToPlaylist: ListPlus,
  removeFromPlaylist: ListMinus,
  addToQueue: ListEnd,
  goToQueue: ListMusic,
  goToAlbum: Disc3,
  goToArtist: Mic2,
  toggleTaste: Sparkles,
  download: ArrowDownToLine,
};

/**
 * The song menu. Items come from trackMenuItems, so a row that cannot do
 * anything is never drawn.
 */
export function TrackMenuSheet({ track, visible, onClose, onAddToPlaylist, onRemoveFromPlaylist }: Props) {
  const navigation = useNavigation();
  const { addToQueue, currentTrack, queue } = usePlayer();
  const { liked, playlists, recentlyPlayed, settings, updateSettings } = useLibrary();
  const { records } = useOfflineDownloads(Boolean(track));
  const { show } = useSnackbar();
  const { height: windowHeight } = useWindowDimensions();

  const albumTracks = useMemo(() => {
    if (!track) return [];
    const seen = new Map<string, Track>();
    for (const item of [...liked, ...recentlyPlayed, ...playlists.flatMap((playlist) => playlist.tracks)]) {
      if (item.album && item.album === track.album) seen.set(item.id, item);
    }
    return [...seen.values()];
  }, [track, liked, recentlyPlayed, playlists]);

  const hasQueue = Boolean(currentTrack) || queue.length > 0;
  const excludedFromTaste = Boolean(track && (settings.excludedFromTaste ?? []).includes(track.id));
  const record = track ? records.find((entry) => entry.trackId === track.id) : undefined;
  const percent = record?.totalBytes && record.bytesWritten
    ? Math.min(99, Math.round((record.bytesWritten / record.totalBytes) * 100))
    : undefined;
  const items = trackMenuItems({
    inPlaylist: Boolean(onRemoveFromPlaylist),
    hasQueue,
    canOpenAlbum: albumTracks.length > 0,
    excludedFromTaste,
    canDownload: track ? track.provider !== 'local' : false,
    download: record
      ? { status: record.status === 'cancelled' ? 'failed' : record.status, percent, error: record.error }
      : undefined,
  });

  const run = (id: TrackMenuId) => {
    if (!track) return;
    onClose();
    switch (id) {
      case 'share':
        void Share.share({ message: `${track.title} by ${track.artist.name} · Vibe2X` }).catch(() => undefined);
        return;
      case 'addToPlaylist':
        onAddToPlaylist(track);
        return;
      case 'removeFromPlaylist':
        onRemoveFromPlaylist?.(track);
        return;
      case 'addToQueue':
        addToQueue(track);
        return;
      case 'goToQueue':
        (navigation as unknown as { navigate: (name: string) => void }).navigate('Queue');
        return;
      case 'goToAlbum':
        (navigation as unknown as { navigate: (name: string, params: { title: string; cards: Track[] }) => void })
          .navigate('Shelf', { title: track.album || 'Album', cards: albumTracks });
        return;
      case 'goToArtist':
        openArtist({ artistId: track.artist.id, name: track.artist.name, imageUrl: track.albumImageUrl });
        return;
      case 'download': {
        const current = records.find((entry) => entry.trackId === track.id);
        if (current?.status === 'completed') {
          void offlineMediaService.remove(track.id).then(() => show('Removed from this device'));
          return;
        }
        if (current?.status === 'downloading' || current?.status === 'queued') {
          downloadManager.cancel(track.id);
          show('Download cancelled');
          return;
        }
        const start = (allowMobileData: boolean) => downloadManager.download([track], { allowMobileData })
          .then((summary) => {
            if (summary.failed) show('Download failed · tap Download again to retry');
            else if (!summary.cancelled) show('Available offline');
          });
        void start(false).catch((error: unknown) => {
          // Wi-Fi only on mobile data is his choice to make, not a failure.
          if (error instanceof WifiConsentNeeded) {
            Alert.alert('Save on mobile data?', 'Wi-Fi only is on and you are not on Wi-Fi. Saving this song now can use mobile data.', [
              { text: 'Not now', style: 'cancel' },
              { text: 'Use mobile data', onPress: () => { void start(true).catch(() => show('Could not start the download')); } },
            ]);
            return;
          }
          show('Could not start the download');
        });
        return;
      }
      case 'toggleTaste': {
        // One list, read by Home picks and by autoplay fills, so excluding here
        // means the same thing everywhere.
        const current = settings.excludedFromTaste ?? [];
        const next = current.includes(track.id) ? current.filter((id) => id !== track.id) : [...current, track.id];
        updateSettings({ excludedFromTaste: next });
        return;
      }
    }
  };

  return (
    <LiquidSheet visible={visible} onClose={onClose} artUri={track?.albumImageUrl ?? null} accessibilityLabel="Song options">
      <View style={styles.header}>
        <Text style={styles.title} numberOfLines={1}>{track?.title ?? ''}</Text>
        <Text style={styles.subtitle} numberOfLines={1}>{track?.artist.name ?? ''}</Text>
      </View>
      {/* A long menu scrolls rather than running past the bottom of a short
          screen: the last item has to be reachable, not clipped. */}
      <ScrollView style={{ maxHeight: Math.round(windowHeight * 0.6) }} showsVerticalScrollIndicator={false}>
      {items.map((item) => {
        const Icon = ICONS[item.id];
        return (
          <TouchableOpacity
            key={item.id}
            style={styles.row}
            onPress={() => run(item.id)}
            accessibilityRole="button"
            accessibilityLabel={item.label}
          >
            <Icon color={THEME.text.primary} size={20} />
            <Text style={styles.rowLabel}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
      </ScrollView>
    </LiquidSheet>
  );
}

const styles = StyleSheet.create({
  header: { paddingBottom: SIZES.sm, gap: 2 },
  title: { fontFamily: FONTS.bold, fontSize: 17, color: THEME.text.primary },
  subtitle: { fontFamily: FONTS.regular, fontSize: 13, color: THEME.text.secondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md, minHeight: 52 },
  rowLabel: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary },
});
