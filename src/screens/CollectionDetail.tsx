import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, ListMusic, Play } from 'lucide-react-native';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { TrackRow } from '../components/lists/TrackRow';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { useSnackbar } from '../components/common/SnackbarContext';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { SIZES, THEME, TYPE } from '../constants/theme';
import { Track } from '../core/types';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { MusicService } from '../services/MusicService';
import { tracksInLibraryCollection } from './libraryCollections';

export type CollectionParams = {
  kind: 'artist' | 'album' | 'playlist';
  origin: 'library' | 'search';
  name: string;
  artwork?: string;
  artist?: string;
  browseId?: string;
};

type CollectionState = { status: 'loading' | 'ready' | 'error'; tracks: Track[] };

export default function CollectionDetail() {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProp<{ Collection: CollectionParams }, 'Collection'>>();
  const { kind, origin, name, artwork, browseId, artist } = params;
  const { recentlyPlayed, liked, playlists } = useLibrary();
  const { playTrack, addToQueue, currentTrack, isPlaying, togglePlayPause, next, pendingTrack, transitionFeedback } = usePlayer();
  const [state, setState] = useState<CollectionState>({ status: 'loading', tracks: [] });
  const [retry, setRetry] = useState(0);
  const [adding, setAdding] = useState<Track | null>(null);
  const insets = useSafeAreaInsets();
  const { show } = useSnackbar();

  const local = useMemo(() => origin === 'library'
    ? tracksInLibraryCollection([...liked, ...playlists.flatMap((playlist) => playlist.tracks), ...recentlyPlayed], kind, name, artist)
    : [], [artist, kind, liked, name, origin, playlists, recentlyPlayed]);

  useEffect(() => {
    if (origin !== 'search' || !browseId) return;
    const controller = new AbortController();
    setState({ status: 'loading', tracks: [] });
    const load = async () => kind === 'artist'
      ? MusicService.getArtistTracks(browseId, controller.signal)
      : (kind === 'album' ? await MusicService.getAlbum(browseId, controller.signal)
        : await MusicService.getPlaylist(browseId, { signal: controller.signal })).tracks;
    load().then(
      // One row per song, so the key can be the song.
      (tracks) => { if (!controller.signal.aborted) setState({ status: 'ready', tracks: [...new Map(tracks.map((track) => [track.id, track])).values()] }); },
      () => { if (!controller.signal.aborted) setState({ status: 'error', tracks: [] }); }
    );
    return () => controller.abort();
  }, [browseId, kind, origin, retry]);

  const tracks = origin === 'library' ? local : state.tracks;
  const status = origin === 'library' ? 'ready' : state.status;
  const play = (track: Track) => playTrack(track, { label: name, tracks });
  const bottom = insets.bottom + SIZES.sm;
  const hasPlayer = !!(currentTrack || (pendingTrack && transitionFeedback !== 'hidden'));

  return <View style={styles.root}>
    <View style={[styles.nav, { paddingTop: insets.top }]}>
      <TouchableOpacity style={styles.back} onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Go back">
        <ChevronLeft color={THEME.text.primary} size={26} />
      </TouchableOpacity>
      <Text style={styles.navLabel}>{kind.toUpperCase()}</Text>
      <View style={styles.back} />
    </View>
    <FlatList data={tracks} keyExtractor={(track) => track.id}
      initialNumToRender={12} maxToRenderPerBatch={10} windowSize={7}
      contentContainerStyle={[styles.content, { paddingBottom: bottom + (hasPlayer ? SIZES.miniPlayerClearance : 0) }]}
      ListHeaderComponent={<View style={styles.hero}>
        <MusicArtwork uri={artwork} style={styles.cover} />
        <Text accessibilityRole="header" style={styles.title}>{name}</Text>
        {!!artist && <Text style={styles.meta}>{artist}</Text>}
        {status === 'ready' && <Text style={styles.meta}>{tracks.length} {tracks.length === 1 ? 'track' : 'tracks'}</Text>}
        {tracks.length > 0 && <View style={styles.actions}>
          <TouchableOpacity style={[styles.action, styles.primary]} onPress={() => play(tracks[0])} accessibilityRole="button" accessibilityLabel="Play collection">
            <Play size={17} color={THEME.text.inverse} fill={THEME.text.inverse} /><Text style={styles.primaryText}>Play</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.action} accessibilityRole="button" onPress={() => show(addToQueue(tracks) ? 'Added to queue' : 'Already in queue')}>
            <ListMusic size={18} color={THEME.text.primary} /><Text style={styles.actionText}>Add to queue</Text>
          </TouchableOpacity>
        </View>}
      </View>}
      ListEmptyComponent={status === 'loading' ? <ActivityIndicator color={THEME.text.secondary} accessibilityLabel="Loading tracks" />
        : status === 'error' ? <View style={styles.empty}>
          <Text style={styles.meta}>Couldn't load this collection.</Text>
          <TouchableOpacity style={styles.action} onPress={() => setRetry((value) => value + 1)} accessibilityRole="button"><Text style={styles.actionText}>Try again</Text></TouchableOpacity>
        </View> : <Text style={[styles.meta, styles.empty]}>No tracks to show.</Text>}
      renderItem={({ item }) => <TrackRow track={item} onPress={play} onAddToPlaylist={setAdding}
        isPlaying={currentTrack?.id === item.id && isPlaying} onSwipeRight={addToQueue} />}
    />
    <MiniPlayer track={currentTrack} isPlaying={isPlaying} onPlayPause={togglePlayPause} onNext={next}
      onPress={() => navigation.navigate('NowPlaying' as never)} tabBarHeight={bottom} />
    <AddToPlaylistSheet track={adding} onClose={() => setAdding(null)} />
  </View>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.background.primary },
  content: { paddingHorizontal: SIZES.md }, nav: { minHeight: 54, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SIZES.sm },
  back: { width: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  navLabel: { ...TYPE.caption, color: THEME.text.secondary, letterSpacing: 2 },
  hero: { alignItems: 'center', paddingVertical: SIZES.lg, gap: SIZES.sm },
  cover: { width: '55%', maxWidth: 212, aspectRatio: 1, borderRadius: 20, marginBottom: SIZES.sm },
  title: { ...TYPE.title, color: THEME.text.primary, textAlign: 'center' },
  meta: { ...TYPE.body, color: THEME.text.secondary, textAlign: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SIZES.sm, marginTop: SIZES.sm },
  action: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SIZES.sm, borderRadius: 16, paddingHorizontal: SIZES.md, backgroundColor: THEME.surface.interactive },
  primary: { backgroundColor: THEME.text.primary }, actionText: { ...TYPE.caption, color: THEME.text.primary }, primaryText: { ...TYPE.caption, color: THEME.text.inverse },
  empty: { paddingVertical: SIZES.lg, gap: SIZES.sm, alignItems: 'center' },
});
