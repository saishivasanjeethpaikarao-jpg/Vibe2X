import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ChillIcon, FocusIcon, LocalFilesIcon, VibeIcon } from '../components/brand/VibeGlyph';
import { useVibeTypography } from '../components/brand/VibeTypography';
import { TrackMark } from '../components/brand/TrackMark';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerClearance } from '../components/player/usePlayerClearance';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { ArrowDownToLine, ArrowUpRight, Clock, Heart, Languages, Library, ListMusic, MoreHorizontal, Pause, Play, Search, User } from 'lucide-react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { TrackRow } from '../components/lists/TrackRow';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { PressableScale } from '../components/liquid/PressableScale';
import { SectionHeader } from '../components/liquid/SectionHeader';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { FONTS, SIZES, THEME, TYPE } from '../constants/theme';
import { Track } from '../core/types';
import { FEATURED_QUERY, randomQueryFor } from '../data/catalog';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { MusicService } from '../services/MusicService';
import { useSnackbar } from '../components/common/SnackbarContext';
import { HOME_PICK_FILTERS, homeQuickPicks, HomePick, HomePickFilter } from './homeQuickPicks';
import { greetingForHour } from '../core/greeting';
import { onRepeatTracks } from '../features/insights/listeningStats';

const LOGO = require('../../assets/icon.png');

const ACTIONS = [
  { id: 'liked', label: 'Liked', Icon: Heart, query: null },
  { id: 'discover', label: 'Discover', Icon: VibeIcon, query: 'discover new music' },
  { id: 'chill', label: 'Chill', Icon: ChillIcon, query: 'chill relaxing songs' },
  { id: 'focus', label: 'Focus', Icon: FocusIcon, query: 'focus instrumental concentration' },
] as const;

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { display, body } = useVibeTypography();
  const { tabBarHeight, contentBottom } = usePlayerClearance();
  const navigation = useNavigation();
  const {
    currentTrack,
    isPlaying,
    togglePlayPause,
    playTrack,
    next,
    addToQueue,
  } = usePlayer();
  const { recentlyPlayed, playlists, profile, settings, history } = useLibrary();
  // Same listen log History reads, so there is one source of truth.
  const onRepeat = useMemo(() => onRepeatTracks(history), [history]);
  const { show: showSnackbar } = useSnackbar();
  const [pickFilter, setPickFilter] = useState<HomePickFilter>('All');
  const quickPicks = useMemo(() => homeQuickPicks(playlists, settings.musicPreferences.languages, pickFilter), [playlists, settings.musicPreferences.languages, pickFilter]);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [starter, setStarter] = useState<Track[]>([]);
  const [starterState, setStarterState] = useState<'loading' | 'empty' | 'ready' | 'error'>('loading');
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);
  const [localHour, setLocalHour] = useState(() => new Date().getHours());

  useFocusEffect(useCallback(() => {
    const update = () => setLocalHour(new Date().getHours());
    update();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') update();
    });
    return () => subscription.remove();
  }, []));

  const hasRecents = recentlyPlayed.length > 0;
  const pinnedPlaylists = useMemo(
    () => playlists.filter((playlist) => playlist.pinned).slice(0, 6),
    [playlists]
  );

  useEffect(() => {
    let cancelled = false;
    void MusicService.search(FEATURED_QUERY, { limit: 8 })
      .then((results) => {
        if (cancelled) return;
        setStarter(results.tracks.slice(0, 4));
        setStarterState(results.tracks.length ? 'ready' : 'empty');
      })
      .catch(() => {
        if (!cancelled) setStarterState('error');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const runAction = useCallback(
    async (action: (typeof ACTIONS)[number]) => {
      const query = randomQueryFor(action.id) ?? action.query;
      if (query === null) {
        (navigation as any).navigate('Playlist', { playlistId: 'liked' });
        return;
      }
      setPendingAction(action.id);
      try {
        const results = await MusicService.search(query, { limit: 25 });
        if (!results.tracks.length) {
          showSnackbar(`No ${action.label.toLowerCase()} tracks found`);
          return;
        }
        const shuffled = [...results.tracks];
        for (let i = shuffled.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
        }
        playTrack(shuffled[0], { tracks: shuffled, label: action.label });
      } catch {
        showSnackbar('Could not load music. Try again.');
      } finally {
        setPendingAction(null);
      }
    },
    [navigation, playTrack, showSnackbar]
  );

  const listTracks = useMemo(
    () => (hasRecents ? recentlyPlayed.slice(0, 4) : starter),
    [hasRecents, recentlyPlayed, starter]
  );

  const handleTrackPress = useCallback(
    (track: Track) => {
      playTrack(track, {
        tracks: listTracks,
        label: hasRecents ? 'Recently Played' : 'Start Listening',
      });
    },
    [hasRecents, listTracks, playTrack]
  );

  const featured = currentTrack ?? listTracks[0];
  const openSearch = () => (navigation as any).navigate('SearchTab', { focusRequest: Date.now() });
  const openLocalFiles = () => (navigation as any).navigate('LibraryTab', { section: 'Local Files', sectionRequest: Date.now() });
  const openPick = (pick: HomePick) => {
    if (pick.kind === 'liked' || pick.kind === 'playlist') {
      (navigation as any).navigate('Playlist', { playlistId: pick.kind === 'liked' ? 'liked' : pick.playlist.id });
      return;
    }
    if (pick.kind === 'language') {
      (navigation as any).navigate('SearchTab', { queryRequest: Date.now(), initialQuery: `${pick.title} songs` });
      return;
    }
    switch (pick.target) {
      case 'preferences': navigation.navigate('MusicPreferences' as never); break;
      case 'library': (navigation as any).navigate('LibraryTab', { section: 'Playlists', sectionRequest: Date.now() }); break;
      case 'local': openLocalFiles(); break;
      case 'import': navigation.navigate('ImportPlaylist' as never); break;
      case 'history': navigation.navigate('HistoryTab' as never); break;
      case 'search': openSearch(); break;
    }
  };
  const selectFeatured = () => {
    if (!featured) return;
    if (currentTrack?.id === featured.id) togglePlayPause();
    else handleTrackPress(featured);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + SIZES.md }]}>
        <View style={styles.brandRow}>
          <Image source={LOGO} style={styles.brandMark} accessibilityIgnoresInvertColors />
          <Text style={[styles.brandName, display()]}>Vibe2X</Text>
        </View>
        <TouchableOpacity
          style={styles.avatar}
          onPress={() => navigation.navigate('Settings' as never)}
          accessibilityRole="button"
          accessibilityLabel="Open settings"
        >
          <User color={THEME.text.secondary} size={22} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.greetingBlock}>
          <Text style={[styles.greeting, body()]}>{greetingForHour(localHour)}</Text>
          {!!profile.name && <Text style={[styles.name, display(profile.name)]}>{profile.name}</Text>}
        </View>

        <PressableScale
          onPress={openSearch}
          accessibilityRole="button"
          accessibilityLabel="Search music"
          contentStyle={styles.searchBar}
        >
          <Search color={THEME.text.secondary} size={20} />
          <Text style={[styles.searchText, body()]}>Songs, artists, albums, playlists</Text>
        </PressableScale>

        <Text accessibilityRole="header" style={[styles.homeHeading, display()]}>{featured ? (currentTrack && isPlaying ? 'In rotation' : currentTrack || hasRecents ? 'Pick up where you left off' : 'Start listening') : 'Start listening'}</Text>
        {featured ? (
          <View style={styles.feature}>
            <View style={styles.featureFrame}>
              <MusicArtwork uri={featured.albumImageUrl} style={styles.featureArt} iconSize={54} label={featured.title} />
              <View style={styles.featureMark}><TrackMark trackId={featured.id} /></View>
            </View>
            <View style={styles.featureCopy}>
              <View style={styles.featureWords}>
                <Text numberOfLines={2} style={[styles.featureTitle, display(featured.title)]}>{featured.title}</Text>
                <Text numberOfLines={1} style={[styles.featureArtist, body(featured.artist.name)]}>{featured.artist.name}</Text>
              </View>
              <View style={styles.featureActions}>
              <PressableScale contentStyle={styles.featureMore} onPress={() => setAddingTrack(featured)} accessibilityRole="button"
                accessibilityLabel={`More options for ${featured.title}`}><MoreHorizontal size={22} color={THEME.text.secondary} /></PressableScale>
              <PressableScale contentStyle={styles.featurePlay} onPress={selectFeatured} accessibilityRole="button"
                accessibilityLabel={currentTrack?.id === featured.id && isPlaying ? 'Pause current track' : `Play ${featured.title}`}>
                {currentTrack?.id === featured.id && isPlaying ? <Pause size={22} color={THEME.text.inverse} fill={THEME.text.inverse} /> :
                  <Play size={22} color={THEME.text.inverse} fill={THEME.text.inverse} />}
              </PressableScale>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.startCard}>
            <VibeIcon color={THEME.accent.ionLight} size={26} />
            <Text style={[styles.startTitle, display()]}>Find a song you love.</Text>
            <Text style={[styles.startCaption, body()]} accessibilityLiveRegion="polite">{starterState === 'error' ? 'Online picks are unavailable. You can still open your local music.' :
              starterState === 'loading' ? 'Looking for music. You can search or open your own files now.' :
              'Search for music, import a playlist, or play files already on your device.'}</Text>
            <PressableScale contentStyle={styles.startAction} onPress={openSearch} accessibilityRole="button"><Search size={17} color={THEME.text.inverse} />
              <Text style={styles.startActionText}>Find music</Text><ArrowUpRight size={17} color={THEME.text.inverse} /></PressableScale>
          </View>
        )}
        <SectionHeader
          titleStyle={display()}
          title="On repeat"
          actionLabel="Open History"
          onAction={() => navigation.navigate('HistoryTab' as never)}
        />
        {onRepeat.entries.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.repeatRow}>
            {onRepeat.entries.map(({ track, plays }) => (
              <PressableScale
                key={track.id}
                accessibilityRole="button"
                accessibilityLabel={`Play ${track.title} by ${track.artist.name}. ${plays} plays in the last 30 days`}
                onPress={() => playTrack(track, { tracks: onRepeat.entries.map((entry) => entry.track), label: 'On repeat' })}
                style={styles.repeatTile}
                contentStyle={styles.repeatTileContent}
              >
                <MusicArtwork uri={track.albumImageUrl} style={styles.repeatArt} iconSize={22} label={track.title} />
                <Text numberOfLines={2} style={[styles.repeatTitle, body(track.title)]}>{track.title}</Text>
                <Text numberOfLines={1} style={styles.repeatPlays}>{plays} plays</Text>
              </PressableScale>
            ))}
          </ScrollView>
        ) : (
          <Text style={styles.repeatEmpty} accessibilityLiveRegion="polite">
            {onRepeat.windowPlays === 0
              ? 'Nothing on repeat yet. Songs you play twice in a month show up here.'
              : 'Nothing yet. A song needs two plays in a month to land here, so this stays empty rather than padding itself.'}
          </Text>
        )}

        <Text accessibilityRole="header" style={[styles.pickHeading, display()]}>Quick picks</Text>
        <View style={styles.pickFilters}>
          {HOME_PICK_FILTERS.map((filter) => <TouchableOpacity key={filter} accessibilityRole="button" accessibilityState={{ selected: pickFilter === filter }}
            accessibilityLabel={`Quick picks: ${filter}`} onPress={() => setPickFilter(filter)}
            style={[styles.pickChip, pickFilter === filter && styles.pickChipActive]}>
            <Text style={[styles.pickChipText, body(), pickFilter === filter && styles.pickChipTextActive]}>{filter}</Text>
          </TouchableOpacity>)}
        </View>
        <View style={styles.pickGrid}>
          {quickPicks.map((pick) => {
            const ShortcutIcon = pick.kind !== 'shortcut' ? ListMusic : { preferences: Languages, library: Library,
              local: LocalFilesIcon, import: ArrowDownToLine, history: Clock, search: Search }[pick.target];
            const CoverIcon = pick.kind === 'liked' ? Heart : pick.kind === 'language' ? Languages : ShortcutIcon;
            const uri = pick.kind === 'playlist' && pick.playlist.coverImageUrl !== 'liked_songs_gradient' ? pick.playlist.coverImageUrl : undefined;
            return <PressableScale key={pick.id} accessibilityRole="button" accessibilityLabel={pick.title} onPress={() => openPick(pick)} style={styles.pickTile} contentStyle={styles.pickTileContent}>
              {uri ? <MusicArtwork uri={uri} style={styles.pickArt} iconSize={17} label={pick.title} /> :
                <View style={styles.pickArt}><CoverIcon size={17} color={THEME.text.secondary} /></View>}
              <Text numberOfLines={2} style={[styles.pickText, body(pick.title)]}>{pick.title}</Text>
            </PressableScale>;
          })}
        </View>
        <View style={styles.quickLinks}>
          {!quickPicks.some((pick) => pick.id === 'pick-local') && <PressableScale contentStyle={styles.quickLink} style={{ flex: 1 }} accessibilityRole="button"
            onPress={openLocalFiles}>
            <LocalFilesIcon size={18} color={THEME.text.secondary} /><Text style={styles.quickText}>Local files</Text>
          </PressableScale>}
          {!quickPicks.some((pick) => pick.id === 'pick-import') && <PressableScale contentStyle={styles.quickLink} style={{ flex: 1 }} accessibilityRole="button"
            onPress={() => navigation.navigate('ImportPlaylist' as never)}>
            <ArrowDownToLine size={18} color={THEME.text.secondary} /><Text style={styles.quickText}>Import playlist</Text>
          </PressableScale>}
        </View>

        <View style={styles.actionsRow} accessibilityLabel="Play by mood">
          {ACTIONS.map((action) => (
            <PressableScale
              key={action.id}
              style={styles.actionTouchable}
              contentStyle={styles.actionContent}
              onPress={() => runAction(action)}
              accessibilityRole="button"
              accessibilityLabel={`${action.label} music`}
            >
              <View style={styles.actionIcon}>
                {pendingAction === action.id ? (
                  <ActivityIndicator size="small" color={THEME.text.primary} />
                ) : (
                  <action.Icon color={THEME.text.primary} size={19} />
                )}
              </View>
              <Text style={styles.actionText}>{action.label}</Text>
            </PressableScale>
          ))}
        </View>

        {pinnedPlaylists.length > 0 && (
          <>
            <SectionHeader
              titleStyle={display()}
              title="Pinned playlists"
              actionLabel="Open Library"
              onAction={() => navigation.navigate('LibraryTab' as never)}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.pinnedRow}
            >
              {pinnedPlaylists.map((playlist) => (
                <PressableScale
                  key={playlist.id}
                  style={styles.pinnedItem}
                  onPress={() =>
                    (navigation as any).navigate('Playlist', { playlistId: playlist.id })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${playlist.name}`}
                >
                  {playlist.coverImageUrl && playlist.coverImageUrl !== 'liked_songs_gradient' ? (
                    <Image source={{ uri: playlist.coverImageUrl }} style={styles.pinnedArtwork} />
                  ) : (
                    <View style={[styles.pinnedArtwork, styles.pinnedFallback]} />
                  )}
                  <Text style={styles.pinnedTitle} numberOfLines={1}>{playlist.name}</Text>
                  <Text style={styles.pinnedMeta}>{playlist.tracks.length} tracks</Text>
                </PressableScale>
              ))}
            </ScrollView>
          </>
        )}

        {listTracks.filter((track) => track.id !== featured?.id).length > 0 && <>
          <SectionHeader titleStyle={display()} title={hasRecents ? 'Recently played' : 'More to try'}
            actionLabel={hasRecents ? 'See history' : 'Search'} onAction={() => hasRecents ? navigation.navigate('HistoryTab' as never) : openSearch()} />
          <View style={styles.listContainer}>
            {listTracks.filter((track) => track.id !== featured?.id).map((track) => (
              <TrackRow key={track.id} track={track} onPress={handleTrackPress} onMorePress={setAddingTrack}
                onSwipeRight={addToQueue} isPlaying={currentTrack?.id === track.id && isPlaying} />
            ))}
          </View>
        </>}

      </ScrollView>

      <StatusBarScrim />
      <AddToPlaylistSheet track={addingTrack} onClose={() => setAddingTrack(null)} />
      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        onPlayPause={togglePlayPause}
        onNext={next}
        onPress={() => navigation.navigate('NowPlaying' as never)}
        tabBarHeight={tabBarHeight}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  header: {
    minHeight: 65,
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.sm,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.background.primary,
    zIndex: 20,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  brandMark: { width: 34, height: 34, borderRadius: 9, marginRight: SIZES.sm },
  brandName: { fontFamily: FONTS.bold, fontSize: 20, color: THEME.text.primary, letterSpacing: -0.4 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: THEME.surface.interactive,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { paddingHorizontal: SIZES.md },
  greetingBlock: { marginTop: SIZES.xs, marginBottom: SIZES.sm },
  greeting: { ...TYPE.body, fontFamily: FONTS.regular, color: THEME.text.secondary },
  name: { ...TYPE.display, fontFamily: FONTS.bold, color: THEME.text.primary, marginTop: 2 },
  searchBar: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SIZES.md,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.surface.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  searchText: { flex: 1, marginLeft: SIZES.sm, fontFamily: FONTS.regular, fontSize: 15, color: THEME.text.secondary },
  actionsRow: { flexDirection: 'row', gap: SIZES.sm, marginTop: SIZES.sm },
  actionTouchable: { flex: 1 },
  actionContent: {
    alignItems: 'center',
    paddingVertical: SIZES.sm,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.background.elevated,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.subtle,
  },
  actionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SIZES.xs,
    backgroundColor: THEME.surface.selected,
  },
  actionText: { fontFamily: FONTS.medium, fontSize: 11, color: THEME.text.secondary },
  pinnedRow: { paddingRight: SIZES.md },
  pinnedItem: { width: 132, marginRight: SIZES.md },
  pinnedArtwork: { width: 132, height: 132, borderRadius: SIZES.radius.md, backgroundColor: THEME.surface.interactive },
  pinnedFallback: { backgroundColor: THEME.accent.softPrimary },
  pinnedTitle: { marginTop: SIZES.sm, fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  pinnedMeta: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  listContainer: { marginBottom: SIZES.xl },
  homeHeading: { ...TYPE.section, color: THEME.text.primary, marginTop: SIZES.md - 4, marginBottom: SIZES.sm },
  pickHeading: { ...TYPE.section, color: THEME.text.primary, marginTop: SIZES.md - 4, marginBottom: SIZES.sm },
  pickFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm, marginBottom: SIZES.sm },
  pickChip: { minHeight: 48, minWidth: 48, paddingHorizontal: 13, justifyContent: 'center', alignItems: 'center', borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.signal },
  pickChipActive: { backgroundColor: THEME.accent.chipFill, borderColor: THEME.accent.chipFill },
  pickChipText: { ...TYPE.caption, color: THEME.text.secondary }, pickChipTextActive: { color: THEME.accent.chipText },
  repeatRow: { gap: SIZES.sm, paddingRight: SIZES.lg },
  repeatTile: { width: 118 },
  repeatTileContent: { width: 118 },
  repeatArt: { width: 118, height: 118, borderRadius: SIZES.radius.md },
  // Wide enough for one long title word (Samajavaragamana) at this size, so a
  // song name never breaks mid-word.
  repeatTitle: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 12, lineHeight: 16, marginTop: SIZES.xs },
  repeatPlays: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 11, marginTop: 2 },
  repeatEmpty: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19 },
  pickGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: SIZES.sm },
  pickTile: { width: '49%' },
  pickTileContent: { minHeight: 48, flexDirection: 'row', alignItems: 'center', padding: SIZES.xs, gap: SIZES.sm, backgroundColor: THEME.background.elevated, borderRadius: 9, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass },
  pickArt: { width: 36, height: 36, backgroundColor: THEME.surface.selected, borderRadius: 6, justifyContent: 'center', alignItems: 'center' },
  pickText: { ...TYPE.caption, color: THEME.text.primary, flex: 1, paddingRight: 2 },
  feature: { flexDirection: 'row', alignItems: 'stretch', borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass, overflow: 'hidden', backgroundColor: THEME.background.elevated },
  // The artwork frame stretches to the card's height instead of taking a
  // percentage of it: on Android a percentage height inside an auto-height row
  // resolved against the scroll view's viewport, which drew a 112pt-wide strip
  // down the whole card. A stretched frame and a flexing artwork have no
  // percentage in the chain, so both platforms agree.
  featureFrame: { width: 112, minHeight: 112, alignSelf: 'stretch', backgroundColor: THEME.surface.raised },
  featureArt: { flex: 1 },
  featureMark: { position: 'absolute', right: 6, bottom: 6 },
  featureCopy: { flex: 1, minWidth: 0, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: SIZES.sm },
  featureActions: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 2 },
  featureWords: { minWidth: 0 }, featureTitle: { ...TYPE.section, letterSpacing: -0.3, color: THEME.text.primary }, featureArtist: { ...TYPE.body, color: THEME.text.secondary },
  featureMore: { width: 48, minHeight: 48, alignItems: 'center' },
  featurePlay: { width: 48, minHeight: 48, borderRadius: 24, alignItems: 'center', backgroundColor: THEME.accent.action },
  startCard: { backgroundColor: THEME.background.elevated, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass, padding: SIZES.lg, gap: SIZES.sm },
  startTitle: { ...TYPE.title, color: THEME.text.primary }, startCaption: { ...TYPE.body, color: THEME.text.secondary },
  startAction: { minHeight: 48, alignSelf: 'flex-start', borderRadius: 24, paddingHorizontal: SIZES.md, marginTop: SIZES.sm, alignItems: 'center', flexDirection: 'row', gap: SIZES.sm, backgroundColor: THEME.text.primary },
  startActionText: { ...TYPE.caption, color: THEME.text.inverse },
  quickLinks: { flexDirection: 'row', gap: SIZES.sm, marginTop: SIZES.md },
  quickLink: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, borderRadius: 14, paddingHorizontal: SIZES.sm, backgroundColor: THEME.surface.raised },
  quickText: { ...TYPE.caption, color: THEME.text.primary, flexShrink: 1 },
});
