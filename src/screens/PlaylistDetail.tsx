import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Animated } from 'react-native';
import {
  Alert,
  FlatList,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Play, Shuffle, ListPlus, ExternalLink, Download } from 'lucide-react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { COLORS, SIZES, FONTS, THEME, TYPE } from '../constants/theme';
import { playlistInitial, playlistName } from '../core/playlistName';
import { TrackRow } from '../components/lists/TrackRow';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { GlassCard } from '../components/common/GlassCard';
import { Track } from '../core/types';
import { usePlayer } from '../hooks/usePlayer';
import { useLibrary } from '../hooks/useLibrary';
import { LikedSongsCover } from '../components/common/LikedSongsCover';
import { downloadManager } from '../offline/runtime';
import { WifiConsentNeeded } from '../offline/DownloadManager';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import { useSnackbar } from '../components/common/SnackbarContext';

type PlaylistRouteParams = { playlistId: string };
type PlaylistRoute = RouteProp<{ Playlist: PlaylistRouteParams }, 'Playlist'>;
const SPOTIFY_LOGO = require('../../assets/spotify-full-logo-white.png');

/**
 * A playlist on its own page.
 *
 * Everything here operates strictly on this playlist's own tracks: pressing
 * Play queues exactly these, in this order, with this playlist as the context
 * label -- never the global recents list.
 */
export default function PlaylistDetailScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<PlaylistRoute>();
  const { playlistId } = route.params;
  const { records } = useOfflineDownloads();
  const { show } = useSnackbar();
  const [bulkDownloading, setBulkDownloading] = useState(false);

  const { playlists, likedPlaylist, removeFromPlaylist } = useLibrary();
  const {
    playTrack,
    addToQueue,
    currentTrack,
    isPlaying,
    togglePlayPause,
    shuffle,
    toggleShuffle,
    next,
  } = usePlayer();

  /** Track whose "add to playlist" sheet is open. */
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);

  const playlist = useMemo(
    () => (playlistId === 'liked' ? likedPlaylist : playlists.find((p) => p.id === playlistId)),
    [playlistId, playlists, likedPlaylist]
  );

  const tracks = playlist?.tracks ?? [];
  const downloadCoverage = downloadManager.preview(tracks);
  const scrollY = useRef(new Animated.Value(0)).current;
  const backScrimOpacity = scrollY.interpolate({
    inputRange: [0, 48],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const downloadIds = new Set(tracks.map((track) => track.id));
  const bulkCompleted = records.filter((record) => downloadIds.has(record.trackId) && record.status === 'completed').length;
  const bulkActive = records.filter((record) => downloadIds.has(record.trackId) && record.status === 'downloading').length;

  const startBulkDownload = () => {
    if (!playlist || !tracks.length) return;
    const { eligible, streamingOnly, alreadyAvailable } = downloadCoverage;
    if (!eligible) {
      Alert.alert('No new downloads available', `${alreadyAvailable} already available offline. ${streamingOnly} streaming only.`);
      return;
    }
    Alert.alert(`Download ${eligible} available songs?`,
      `${streamingOnly} ${streamingOnly === 1 ? 'track is' : 'tracks are'} streaming-only. ${alreadyAvailable} already available offline.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Download', onPress: () => {
          setBulkDownloading(true);
          const run = (allowMobileData: boolean) => downloadManager.download(tracks, { allowMobileData })
            .then((summary) => {
              show(`${summary.completed} available offline • ${summary.streamingOnly} streaming only${summary.failed ? ` • ${summary.failed} failed` : ''}`);
            })
            .finally(() => setBulkDownloading(false));
          void run(false).catch((error: unknown) => {
            // Wi-Fi only on mobile data is a choice, not a failure: offer the
            // same choice Now Playing offers instead of "could not start".
            if (error instanceof WifiConsentNeeded) {
              setBulkDownloading(false);
              Alert.alert('Save on mobile data?', 'Wi-Fi only is on and you are not on Wi-Fi. Downloading now can use mobile data.', [
                { text: 'Not now', style: 'cancel' },
                { text: 'Use mobile data', onPress: () => { setBulkDownloading(true); void run(true).catch(() => show('Could not start downloads')); } },
              ]);
              return;
            }
            show('Could not start downloads');
          });
        } },
      ]);
  };
  const artworkUrl =
    playlist?.coverImageUrl && playlist.coverImageUrl !== 'liked_songs_gradient'
      ? playlist.coverImageUrl
      : undefined;

  const openSourceUrl = async () => {
    const sourceUrl = playlist?.source?.url;
    if (!sourceUrl) return;
    try {
      const canOpen = await Linking.canOpenURL(sourceUrl);
      if (!canOpen) throw new Error('Unsupported external URL');
      await Linking.openURL(sourceUrl);
    } catch {
      Alert.alert(
        'Couldn’t open source',
        `The original ${playlist.source?.provider === 'spotify' ? 'Spotify' : 'YouTube'} playlist could not be opened.`
      );
    }
  };

  const playFromStart = useCallback(() => {
    if (!tracks.length || !playlist) return;
    if (shuffle) toggleShuffle(); // Play means in order.
    playTrack(tracks[0], { tracks, label: playlistName(playlist) });
  }, [tracks, playlist, playTrack, shuffle, toggleShuffle]);

  const playShuffled = useCallback(() => {
    if (!tracks.length || !playlist) return;

    const start = tracks[Math.floor(Math.random() * tracks.length)];
    playTrack(start, { tracks, label: playlistName(playlist) });
    if (!shuffle) toggleShuffle();
  }, [tracks, playlist, playTrack, shuffle, toggleShuffle]);

  const queueAll = useCallback(() => {
    if (tracks.length && addToQueue(tracks)) show('Added to queue');
  }, [tracks, addToQueue, show]);

  /** One stable callback for every row in this playlist. */
  const onTrackPress = useCallback(
    (track: Track) => {
      if (!playlist) return;
      playTrack(track, { tracks, label: playlistName(playlist) });
    },
    [playTrack, tracks, playlist]
  );

  // Removing from this playlist is the only place the menu can offer it.
  const removeTrack = useCallback((track: Track) => {
    removeFromPlaylist(playlistId, track.id);
    show(`Removed ${track.title} from this playlist`);
  }, [removeFromPlaylist, playlistId, show]);

  const renderItem = useCallback(
    ({ item }: { item: Track }) => (
      <TrackRow onSwipeRight={addToQueue}
        track={item}
        onPress={onTrackPress}
        onAddToPlaylist={setAddingTrack}
        onRemoveFromPlaylist={removeTrack}
        isPlaying={currentTrack?.id === item.id && isPlaying}
      />
    ),
    [onTrackPress, addToQueue, currentTrack?.id, isPlaying, removeTrack]
  );

  if (!playlist) {
    return (
      <View style={[styles.container, { paddingTop: insets.top + SIZES.lg }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ChevronLeft color={COLORS.text.primary} size={28} />
        </TouchableOpacity>
        <GlassCard intensity={20} style={styles.emptyCard}>
          <Text style={styles.emptyText}>This playlist is no longer available.</Text>
        </GlassCard>
      </View>
    );
  }

  const header = (
    <View style={styles.headerBlock}>
      <View style={styles.artworkWrap}>
        {playlist.id === 'liked' ? (
          <LikedSongsCover size={210} empty={tracks.length === 0} style={styles.artwork} />
        ) : artworkUrl ? (
          <Image source={{ uri: artworkUrl }} style={styles.artwork} />
        ) : (
          <View style={[styles.artwork, styles.artworkFallback]}>
            <Text style={styles.artworkInitial}>{playlistInitial(playlist)}</Text>
          </View>
        )}
      </View>

      <Text style={styles.title} numberOfLines={2}>{playlistName(playlist)}</Text>
      <Text style={styles.meta} numberOfLines={1}>
        {playlist.creator ? `${playlist.creator} • ` : ''}
        {tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}
      </Text>

      {playlist.source?.url && (
        <TouchableOpacity
          style={styles.sourceLink}
          onPress={openSourceUrl}
          accessibilityRole="link"
          accessibilityLabel={`Open original ${playlist.source.provider === 'spotify' ? 'Spotify' : 'YouTube'} playlist`}
        >
          {playlist.source.provider === 'spotify' ? (
            <Image source={SPOTIFY_LOGO} style={styles.spotifyLogo} resizeMode="contain" />
          ) : (
            <ExternalLink color={COLORS.text.secondary} size={15} />
          )}
          <Text style={styles.sourceLinkText}>
            {playlist.source.provider === 'spotify' ? 'OPEN SPOTIFY' : 'Imported from YouTube'}
          </Text>
        </TouchableOpacity>
      )}

      {/* With nothing to play there is no action to offer: an absent button is
          honest, a dimmed one is a control that looks broken. */}
      {tracks.length > 0 && (
      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.primaryAction, !tracks.length && styles.actionDisabled]}
          activeOpacity={0.85}
          onPress={playFromStart}
          disabled={!tracks.length}
          accessibilityRole="button"
          accessibilityLabel={`Play ${playlistName(playlist)} in order`}
        >
          <Play color={COLORS.background} size={20} fill={COLORS.background} />
          <Text style={styles.primaryActionText}>Play</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryAction, !tracks.length && styles.actionDisabled]}
          activeOpacity={0.85}
          onPress={playShuffled}
          disabled={!tracks.length}
          accessibilityRole="button"
          accessibilityLabel={`Shuffle ${playlistName(playlist)}`}
        >
          <Shuffle color={COLORS.text.primary} size={20} />
          <Text style={styles.secondaryActionText}>Shuffle</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.iconAction, !tracks.length && styles.actionDisabled]}
          activeOpacity={0.85}
          onPress={queueAll}
          disabled={!tracks.length}
          accessibilityRole="button"
          accessibilityLabel={`Add all tracks from ${playlistName(playlist)} to queue`}
        >
          <ListPlus color={COLORS.text.primary} size={20} />
        </TouchableOpacity>
      </View>
      )}
      {tracks.length > 0 && <TouchableOpacity style={styles.downloadAction} onPress={startBulkDownload} disabled={bulkDownloading || downloadCoverage.eligible === 0} accessibilityRole="button" accessibilityLabel={`Download available songs from ${playlistName(playlist)}`} accessibilityState={{ disabled: bulkDownloading || downloadCoverage.eligible === 0 }}>
        <Download color={downloadCoverage.eligible ? COLORS.text.primary : COLORS.text.secondary} size={18} />
        <Text style={[styles.downloadActionText, !downloadCoverage.eligible && { color: COLORS.text.secondary }]}>{bulkDownloading ? `Downloading… ${bulkCompleted} complete, ${bulkActive} active` : downloadCoverage.eligible ? 'Download available songs' : 'No downloads available'}</Text>
      </TouchableOpacity>}
      {tracks.length > 0 && (
        <Text style={styles.downloadCoverage}>{downloadCoverage.eligible} downloadable • {downloadCoverage.alreadyAvailable} already offline • {downloadCoverage.streamingOnly} streaming only</Text>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <FlatList
        data={tracks}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <GlassCard intensity={20} style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              {playlist.id === 'liked'
                ? 'Tap the heart on a track to save it here.'
                : 'This playlist is empty. Add songs from Search with the song menu, or import a playlist from Spotify.'}
            </Text>
          </GlassCard>
        }
        contentContainerStyle={{
          paddingTop: insets.top + SIZES.xxl,
          paddingBottom: SIZES.bottomInset,
        }}
        showsVerticalScrollIndicator={false}
        // Driven on the JS side on purpose. This is the only screen in the app
        // that animates from a scroll offset, and the native driver needs an
        // Animated list to attach to; a plain FlatList is not one, and this is
        // the newest thing on the screen that crashed on his phone.
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false })}
        scrollEventThrottle={16}
        initialNumToRender={12}
        windowSize={9}
        removeClippedSubviews
      />

      {/* A scrim that fades in as the list scrolls under the back control, so
          the control never floats over a moving cover with nothing between. */}
      <Animated.View
        pointerEvents="none"
        style={[styles.backScrim, { height: insets.top + 72, opacity: backScrimOpacity }]}
      />
      {/* Floating back control, above the list. */}
      <TouchableOpacity
        onPress={() => navigation.goBack()}
        style={[styles.backButton, { top: insets.top + SIZES.sm }]}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        accessibilityRole="button"
        accessibilityLabel="Go back"
      >
        <ChevronLeft color={COLORS.text.primary} size={28} />
      </TouchableOpacity>

      <AddToPlaylistSheet track={addingTrack} onClose={() => setAddingTrack(null)} />

      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        onPlayPause={togglePlayPause}
        onNext={next}
        onPress={() => navigation.navigate('NowPlaying' as never)}
        tabBarHeight={insets.bottom + SIZES.sm}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: THEME.background.primary,
  },
  backScrim: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 20, backgroundColor: THEME.background.primary },
  backButton: {
    position: 'absolute',
    left: SIZES.md,
    zIndex: 30,
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surface.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  headerBlock: {
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.lg,
  },
  artworkWrap: {
    alignItems: 'center',
    marginBottom: SIZES.lg,
  },
  artwork: {
    width: 220,
    height: 220,
    borderRadius: 22,
    backgroundColor: THEME.surface.interactive,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.32,
    shadowRadius: 20,
    elevation: 10,
  },
  artworkFallback: {
    backgroundColor: THEME.surface.interactive,
  },
  title: {
    ...TYPE.display,
    fontFamily: FONTS.bold,
    color: THEME.text.primary,
    marginBottom: SIZES.xs,
  },
  meta: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.secondary,
    marginBottom: SIZES.md,
  },
  sourceLink: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    alignSelf: 'flex-start',
    marginBottom: SIZES.md,
  },
  sourceLinkText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.text.secondary,
  },
  spotifyLogo: {
    width: 88,
    height: 24,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
  },
  primaryAction: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    backgroundColor: THEME.text.primary,
    paddingVertical: SIZES.sm + 4,
    paddingHorizontal: SIZES.lg,
    borderRadius: SIZES.radius.pill,
  },
  primaryActionText: {
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: COLORS.background,
  },
  secondaryAction: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    backgroundColor: THEME.surface.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
    paddingVertical: SIZES.sm + 4,
    paddingHorizontal: SIZES.md,
    borderRadius: SIZES.radius.pill,
  },
  secondaryActionText: {
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: COLORS.text.primary,
  },
  iconAction: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SIZES.radius.pill,
    backgroundColor: THEME.surface.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  artworkInitial: { fontFamily: FONTS.bold, fontSize: 72, color: COLORS.text.secondary },
  actionDisabled: {
    opacity: 0.4,
  },
  downloadAction: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, alignSelf: 'flex-start', marginTop: SIZES.md },
  downloadActionText: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  downloadCoverage: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.secondary, marginBottom: SIZES.md },
  emptyCard: {
    marginHorizontal: SIZES.md,
    padding: SIZES.lg,
  },
  emptyText: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.secondary,
  },
});
