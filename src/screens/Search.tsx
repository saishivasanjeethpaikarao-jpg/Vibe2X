import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  SectionList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Keyboard,
  Platform,
  TextStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerClearance } from '../components/player/usePlayerClearance';
import { LinearGradient } from 'expo-linear-gradient';
import { ChillIcon, EnergyIcon, FocusIcon, MoodIcon, VibeIcon } from '../components/brand/VibeGlyph';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { useLibrary } from '../hooks/useLibrary';
import { LANGUAGE_CHOICES } from '../core/musicPreferences';
import { Search as SearchIcon, X, Clock3, Radio, Sparkles, Music2, AudioLines, Zap, Guitar, Headphones } from 'lucide-react-native';
import { COLORS, SIZES, FONTS, THEME, TYPE } from '../constants/theme';
import { Pill } from '../components/common/Pill';
import { PressableScale } from '../components/liquid/PressableScale';
import { GlassCard } from '../components/common/GlassCard';
import { TrackRow } from '../components/lists/TrackRow';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { BROWSE_CATEGORIES } from '../data/catalog';
import { SearchFilter, Track } from '../core/types';
import { useSearch } from '../hooks/useSearch';
import { usePlayer } from '../hooks/usePlayer';
import { LibraryService } from '../services/LibraryService';
import { listeningStats } from '../features/insights/listeningStats';
import { singleSearchTrackContext } from './searchPlayback';
import { RouteProp, useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';

const BROWSE_ICONS: Record<string, React.ComponentType<{ color: string; size: number }>> = {
  c1: Radio, c2: Sparkles, c3: MoodIcon, c4: Music2, c5: AudioLines, c6: Headphones, c7: Zap, c8: Guitar,
};
const MOODS = [{ label: 'Chill', query: 'chill relaxing songs', Icon: ChillIcon }, { label: 'Focus', query: 'focus instrumental music', Icon: FocusIcon },
  { label: 'Energy', query: 'high energy songs', Icon: EnergyIcon }];

// On web the browser draws its own focus outline, which sits off the field's
// rounded corners. The field shows focus with its border instead.
const webInputReset = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;

const FILTERS: SearchFilter[] = ['All', 'Songs', 'Artists', 'Albums', 'Playlists'];

type SearchSectionKind = 'track' | 'artist' | 'album' | 'playlist';
type SearchListItem = { key: string; track: Track };
type SearchSection = {
  title: string;
  kind: SearchSectionKind;
  data: SearchListItem[];
};

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const { tabBarHeight, contentBottom } = usePlayerClearance();
  const input = useRef<TextInput>(null);
  const lastFocusRequest = useRef<number>(0);
  const lastQueryRequest = useRef<number>(0);
  const { params } = useRoute<RouteProp<{ SearchTab: { focusRequest?: number; queryRequest?: number; initialQuery?: string } }, 'SearchTab'>>();
  const { settings, history, playlists } = useLibrary();
  const playlistsWithCover = useMemo(() => playlists.filter((playlist) => playlist.id !== 'liked'), [playlists]);
  const languageChoices = useMemo(() => [...new Set([...settings.musicPreferences.languages.filter((name) => name !== 'Other'), ...LANGUAGE_CHOICES.filter((name) => name !== 'Other')])], [settings.musicPreferences.languages]);
  useFocusEffect(useCallback(() => {
    const request = params?.focusRequest;
    if (!request || request === lastFocusRequest.current) return;
    const frame = requestAnimationFrame(() => {
      if (input.current) { input.current.focus(); lastFocusRequest.current = request; }
    });
    return () => cancelAnimationFrame(frame);
  }, [params?.focusRequest]));
  const navigation = useNavigation();
  const {
    query,
    setQuery,
    filter,
    setFilter,
    results,
    suggestions,
    isSearching,
    error,
    searchNow,
    retry,
    clear,
    hasResults,
  } = useSearch();

  useFocusEffect(useCallback(() => {
    const queryRequest = params?.queryRequest;
    const queryValue = params?.initialQuery;
    if (!queryValue || !queryRequest || lastQueryRequest.current === queryRequest) return;
    lastQueryRequest.current = queryRequest;
    Keyboard.dismiss();
    searchNow(queryValue, 'All');
  }, [params?.initialQuery, params?.queryRequest, searchNow]));

  const { playTrack, currentTrack, isPlaying, togglePlayPause, next, addToQueue } = usePlayer();
  const [categoryArtwork, setCategoryArtwork] = useState<Record<string, string>>({});
  // Search always has something to tap: his artists, his playlists and albums,
  // and his languages. A tile carries real artwork where there is any, so the
  // page is never a field and then nothing.
  const searchArtists = useMemo(
    () => listeningStats(history, Date.now(), undefined, 8).topArtists.filter((artist) => artist.artworkUri),
    [history],
  );
  const searchCollections = useMemo(() => {
    const stats = listeningStats(history, Date.now(), undefined, 8);
    const albums = stats.topAlbums.filter((album) => album.artworkUri).map((album) => ({
      id: `album:${album.name}`, title: album.name, artworkUri: album.artworkUri,
    }));
    const playlists = playlistsWithCover.map((playlist) => ({
      id: `playlist:${playlist.id}`, title: playlist.name,
      artworkUri: playlist.coverImageUrl === 'liked_songs_gradient' ? undefined : playlist.coverImageUrl,
    })).filter((item) => item.artworkUri);
    return [...playlists, ...albums].slice(0, 10);
  }, [history, playlistsWithCover]);

  // A language tile carries the cover of the song played most in it, so it is
  // never a glyph and never a bare text pill.
  const languageArtwork = useMemo(() => {
    const stats = listeningStats(history, Date.now(), undefined, 20);
    const map = new Map<string, string | undefined>();
    for (const entry of stats.topLanguages) map.set(entry.name.toLowerCase(), entry.artworkUri);
    return map;
  }, [history]);
  /** Only languages that have a cover of their own; the heading is hidden with none. */
  const languageTiles = useMemo(
    () => languageChoices.filter((name) => languageArtwork.get(name.toLowerCase())),
    [languageChoices, languageArtwork],
  );
  const [isFocused, setIsFocused] = useState(false);
  const [recentQueries, setRecentQueries] = useState<string[]>([]);

  useEffect(() => {
    let active = true;
    const sync = () => { if (active) setRecentQueries(LibraryService.getSearchHistory()); };
    const unsubscribe = LibraryService.subscribe(sync);
    void LibraryService.load().then(sync).catch(() => undefined);
    return () => { active = false; unsubscribe(); };
  }, []);

  const isBrowsing = query.trim().length === 0;

  /** Playing a single search result starts only that track — no hidden queue. */
  const onPlayTrack = useCallback(
    (track: Track) => {
      // The result has been chosen; the user is done typing.
      Keyboard.dismiss();
      playTrack(track, {
        ...singleSearchTrackContext(track, results.query),
        candidates: results.tracks.filter((item) => item.id !== track.id),
        query: results.query,
      });
    },
    [playTrack, results.query, results.tracks]
  );

  useEffect(() => {
    const category = BROWSE_CATEGORIES.find((item) => item.query === results.query);
    if (!category) return;
    const artwork = results.albums.find((item) => item.coverImageUrl)?.coverImageUrl
      ?? results.tracks.find((item) => item.albumImageUrl)?.albumImageUrl;
    if (artwork) setCategoryArtwork((prev) => prev[category.id] === artwork ? prev : { ...prev, [category.id]: artwork });
  }, [results]);

  const openCollection = useCallback((track: Track, kind: 'artist' | 'album' | 'playlist') => {
    Keyboard.dismiss();
    (navigation as any).navigate('Collection', { origin: 'search', kind, browseId: track.sourceId, name: track.title,
      artwork: track.albumImageUrl, artist: kind === 'album' ? track.artist.name : undefined });
  }, [navigation]);

  // Synthetic Track objects for non-track results. Memoized because a new
  // object literal per render would defeat TrackRow’s memoization.
  const artistRows = useMemo(
    () =>
      results.artists.map((artist) => ({
        id: artist.id,
        title: artist.name,
        artist: { id: artist.id, name: artist.subtitle ?? 'Artist' },
        albumImageUrl: artist.imageUrl,
        duration: 0,
        provider: artist.provider,
        sourceId: artist.browseId,
      })),
    [results.artists]
  );

  const albumRows = useMemo(
    () =>
      results.albums.map((album) => ({
        id: album.id,
        title: album.title,
        artist: {
          id: album.id,
          name: album.year ? `${album.artist} • ${album.year}` : album.artist,
        },
        albumImageUrl: album.coverImageUrl,
        duration: 0,
        provider: album.provider,
        sourceId: album.browseId,
      })),
    [results.albums]
  );

  const playlistRows = useMemo(
    () =>
      results.playlists.map((playlist) => ({
        id: playlist.id,
        title: playlist.name,
        artist: { id: playlist.id, name: playlist.creator },
        albumImageUrl: playlist.coverImageUrl,
        duration: 0,
        provider: playlist.provider,
        sourceId: playlist.browseId,
      })),
    [results.playlists]
  );

  /** Track whose "add to playlist" sheet is open. */
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);

  const searchSections = useMemo<SearchSection[]>(() => {
    if (isBrowsing) return [];

    // Keyed by what the row is, not where it landed. The index that used to be
    // in the key was standing in for "a provider may repeat a track", so that
    // is handled here instead, and an insert no longer remounts the rows below.
    const makeItems = (kind: SearchSectionKind, tracks: Track[]): SearchListItem[] => {
      const seen = new Set<string>();
      const items: SearchListItem[] = [];
      for (const track of tracks) {
        if (seen.has(track.id)) continue;
        seen.add(track.id);
        items.push({ key: `${kind}:${track.id}`, track });
      }
      return items;
    };

    return [
      { title: 'Songs', kind: 'track' as const, data: makeItems('track', results.tracks) },
      { title: 'Artists', kind: 'artist' as const, data: makeItems('artist', artistRows) },
      { title: 'Albums', kind: 'album' as const, data: makeItems('album', albumRows) },
      { title: 'Playlists', kind: 'playlist' as const, data: makeItems('playlist', playlistRows) },
    ].filter((section) => section.data.length > 0);
  }, [albumRows, artistRows, isBrowsing, playlistRows, results.tracks]);

  return (
    <View style={styles.container}>
      <SectionList<SearchListItem, SearchSection>
        sections={searchSections}
        keyExtractor={(item) => item.key}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled={false}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + SIZES.lg, paddingBottom: contentBottom },
        ]}
        ListHeaderComponent={(
          <>
            <View style={styles.kickerRow}><VibeIcon size={17} color={THEME.accent.ionLight} /><Text style={styles.kicker}>DISCOVERY</Text></View>
            <Text style={styles.headerTitle} accessibilityRole="header">Search</Text>

            <View style={styles.searchContainer}>
              <SearchIcon color={COLORS.text.secondary} size={20} />
              <TextInput
                ref={input}
                style={[styles.searchInput, webInputReset]}
                placeholder="Songs, artists, albums..."
                placeholderTextColor={COLORS.text.secondary}
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={() => searchNow(query)}
                returnKeyType="search"
                autoCorrect={false}
                onFocus={() => setIsFocused(true)}
                onBlur={() => setIsFocused(false)}
                accessibilityLabel="Search songs, artists, albums, and playlists"
              />
              {query ? (
                <TouchableOpacity
                  style={styles.clearButton}
                  onPress={clear}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search"
                >
                  <X color={COLORS.text.secondary} size={20} />
                </TouchableOpacity>
              ) : null}
            </View>

            {!isBrowsing && <View style={styles.filtersContainer}>
              <View style={styles.filterWrap}>
                {FILTERS.map((f) => <Pill key={f} label={f} isActive={filter === f} onPress={() => setFilter(f)} />)}
              </View>
            </View>}

            {isBrowsing ? (
              <>
                {/* Spotify's Search landing is a two-up colour grid, not a set of
                    rails; it is the screen people recognise as Spotify. Each
                    tile runs that category's own query. Its art is the app's mark
                    until a real cover for that genre is known, then the cover. */}
                <Text style={styles.sectionTitle} accessibilityRole="header">Start browsing</Text>
                <View style={styles.browseGrid}>
                  {BROWSE_CATEGORIES.map((category) => {
                    const Icon = BROWSE_ICONS[category.id];
                    return (
                      <PressableScale
                        key={category.id}
                        onPress={() => { Keyboard.dismiss(); searchNow(category.query, 'All'); }}
                        accessibilityRole="button"
                        accessibilityLabel={`Browse ${category.name}`}
                        // The slot carries the width because it is the flex item.
                        // On the inner content view a percentage resolves against
                        // nothing and the tile collapses to its own text width.
                        style={styles.browseSlot}
                        contentStyle={[styles.browseTile, { backgroundColor: category.color }]}
                      >
                        <Text style={styles.browseTitle} numberOfLines={2}>{category.name}</Text>
                        <View style={styles.browseArt} pointerEvents="none">
                          {categoryArtwork[category.id]
                            ? <MusicArtwork uri={categoryArtwork[category.id]} style={styles.browseArtImage} iconSize={18} label={category.name} />
                            : Icon ? <Icon color="rgba(0,0,0,0.30)" size={44} /> : null}
                        </View>
                      </PressableScale>
                    );
                  })}
                </View>

                {recentQueries.length > 0 && (
                  <View>
                    <View style={styles.recentHeading}>
                      <Text style={styles.sectionTitle}>Recent searches</Text>
                      <TouchableOpacity onPress={() => LibraryService.clearSearchHistory()} accessibilityRole="button" accessibilityLabel="Clear Search History">
                        <Text style={styles.recentClear}>Clear Search History</Text>
                      </TouchableOpacity>
                    </View>
                    {recentQueries.map((recent) => (
                      <View key={recent.toLocaleLowerCase()} style={styles.recentRow}>
                        <TouchableOpacity style={styles.recentQuery} onPress={() => searchNow(recent)} accessibilityRole="button" accessibilityLabel={`Search again for ${recent}`}>
                          <Clock3 color={COLORS.text.secondary} size={18} />
                          <Text style={styles.recentText} numberOfLines={1}>{recent}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.clearButton} onPress={() => LibraryService.removeSearchHistory(recent)} accessibilityRole="button" accessibilityLabel={`Remove ${recent} from search history`}>
                          <X color={COLORS.text.secondary} size={18} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}
                {searchArtists.length > 0 && (
                  <>
                    <Text style={styles.sectionTitle} accessibilityRole="header">Your artists</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.languageRow} keyboardShouldPersistTaps="handled">
                      {searchArtists.map((artist) => (
                        <TouchableOpacity key={artist.name} style={styles.artistTile} activeOpacity={0.8} accessibilityRole="button"
                          accessibilityLabel={`Search ${artist.name}`} onPress={() => { Keyboard.dismiss(); searchNow(artist.name, 'All'); }}>
                          <MusicArtwork uri={artist.artworkUri} style={styles.artistTileArt} iconSize={22} label={artist.name} />
                          <Text style={styles.languageName} numberOfLines={1}>{artist.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </>
                )}

                {searchCollections.length > 0 && (
                  <>
                    <Text style={styles.sectionTitle} accessibilityRole="header">Your library</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.languageRow} keyboardShouldPersistTaps="handled">
                      {searchCollections.map((item) => (
                        <TouchableOpacity key={item.id} style={styles.languageTile} activeOpacity={0.8} accessibilityRole="button"
                          accessibilityLabel={`Search ${item.title}`} onPress={() => { Keyboard.dismiss(); searchNow(item.title, 'All'); }}>
                          <MusicArtwork uri={item.artworkUri} style={styles.languageArt} iconSize={22} label={item.title} />
                          <Text style={styles.languageName} numberOfLines={2}>{item.title}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </>
                )}

                {languageTiles.length > 0 && <>
                <Text style={styles.sectionTitle} accessibilityRole="header">Languages</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.languageRow} keyboardShouldPersistTaps="handled">
                  {languageTiles.map((name) => (
                    <TouchableOpacity key={name} style={styles.languageTile} activeOpacity={0.8} accessibilityRole="button"
                      accessibilityLabel={`Search ${name} songs`} onPress={() => { Keyboard.dismiss(); searchNow(`${name} songs`, 'All'); }}>
                      <MusicArtwork uri={languageArtwork.get(name.toLowerCase())} style={styles.languageArt} iconSize={22} label={name} />
                      <Text style={styles.languageName} numberOfLines={1}>{name}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                </>}
              </>
            ) : (
              <>
                {isFocused && suggestions.length > 0 && <View style={styles.suggestions}>
                  {suggestions.slice(0, 3).map((value) => <TouchableOpacity key={value} style={styles.recentQuery} accessibilityRole="button"
                    onPress={() => { Keyboard.dismiss(); searchNow(value); }}><SearchIcon color={THEME.text.secondary} size={16} /><Text style={styles.recentText}>{value}</Text></TouchableOpacity>)}
                </View>}
                {error && (
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={retry}
                    accessibilityRole="button"
                    accessibilityLabel="Retry search"
                  >
                    <GlassCard intensity={20} style={styles.stateCard}>
                      <Text style={styles.stateText}>{error}</Text>
                      <Text style={styles.stateHint}>Tap to try again</Text>
                    </GlassCard>
                  </TouchableOpacity>
                )}
                {isSearching && !hasResults && (
                  <View style={styles.stateCenter}>
                    <ActivityIndicator color={COLORS.text.secondary} />
                  </View>
                )}
                {!isSearching && !error && !hasResults && (
                  <GlassCard intensity={20} style={styles.stateCard}>
                    <Text style={styles.stateText}>No results for "{query.trim()}"</Text>
                    <Text style={styles.stateHint}>Try a different spelling or filter</Text>
                  </GlassCard>
                )}
              </>
            )}
          </>
        )}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle}>{section.title}</Text>
        )}
        renderSectionFooter={() => <View style={styles.sectionFooter} />}
        renderItem={({ item, section }) => {
          const row = item.track;
          if (section.kind === 'track') {
            return (
              <TrackRow
                track={row}
                onPress={onPlayTrack}
                onAddToPlaylist={setAddingTrack}
                onSwipeRight={addToQueue}
                isPlaying={currentTrack?.id === row.id && isPlaying}
              />
            );
          }

          const kind = section.kind;
          return <TouchableOpacity style={styles.entity} onPress={() => openCollection(row, kind)} accessibilityRole="button" accessibilityLabel={`Open ${kind} ${row.title}`}>
            <MusicArtwork uri={row.albumImageUrl} style={[styles.entityArtwork, kind === 'artist' && styles.artistArtwork]} iconSize={18} />
            <View style={styles.entityCopy}><Text style={styles.entityTitle} numberOfLines={2}>{row.title}</Text>
              <Text style={styles.entityMeta} numberOfLines={1}>{kind}{row.artist.name ? ` · ${row.artist.name}` : ''}</Text></View>
          </TouchableOpacity>;
        }}
      />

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
  container: {
    flex: 1,
    backgroundColor: THEME.background.primary,
  },
  recentHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  recentClear: { color: COLORS.text.secondary, fontSize: 12 },
  recentRow: { flexDirection: 'row', alignItems: 'center', minHeight: 48 },
  recentQuery: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, minHeight: 48 },
  recentText: { flex: 1, color: COLORS.text.primary, fontSize: 15 },
  scrollContent: {
    paddingHorizontal: SIZES.md,
  },
  headerTitle: {
    ...TYPE.display,
    fontFamily: FONTS.bold,
    color: THEME.text.primary,
    marginBottom: SIZES.md,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surface.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
    borderRadius: SIZES.radius.md,
    paddingHorizontal: SIZES.md,
    minHeight: 54,
    marginBottom: SIZES.md,
  },
  clearButton: {
    width: 48,
    height: 48,
    marginRight: -SIZES.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: FONTS.regular,
    fontSize: 16,
    color: COLORS.text.primary,
    marginLeft: SIZES.sm,
  },
  kickerRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginBottom: SIZES.xs },
  kicker: { ...TYPE.caption, letterSpacing: 2, color: THEME.text.secondary },
  languageRow: { gap: SIZES.sm + 4, paddingHorizontal: SIZES.md, paddingBottom: SIZES.sm, paddingRight: SIZES.xl },
  languageTile: { width: 104 },
  artistTile: { width: 84, alignItems: 'center' },
  artistTileArt: { width: 80, height: 80, borderRadius: 40 },
  languageArt: { width: 104, height: 104, borderRadius: 12 },
  languageName: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 12, marginTop: 6 },
  languageStrip: { position: 'relative' }, languageStripContent: { paddingRight: 28 },
  languageFade: { position: 'absolute', top: 0, bottom: 0, right: 0, width: 36 },
  moods: { flexDirection: 'row', gap: SIZES.sm },
  mood: { flex: 1, minHeight: 58, paddingHorizontal: SIZES.xs, alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 14, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.signal, backgroundColor: THEME.surface.raised },
  moodBody: { zIndex: 1, alignItems: 'center', justifyContent: 'center', gap: 5 },
  moodLabel: { ...TYPE.caption, color: THEME.text.primary },
  filtersContainer: { marginBottom: SIZES.sm },
  filterWrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SIZES.sm },
  suggestions: { marginBottom: SIZES.md, paddingHorizontal: SIZES.sm },
  sectionTitle: {
    ...TYPE.section,
    fontFamily: FONTS.medium,
    color: THEME.text.primary,
    marginTop: SIZES.sm,
    marginBottom: SIZES.md,
  },
  // Two-up tiles at half width: 328pt of content, ~9pt between them.
  browseGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: SIZES.sm, marginBottom: SIZES.lg },
  // The flex item: 48.5% of the grid row, which leaves ~9pt between two tiles.
  browseSlot: { width: '48.5%' },
  // The fill: it takes the slot's full width, and the right padding is the
  // room the tilted art needs so a long genre name never runs under it.
  browseTile: {
    width: '100%', minHeight: 60, borderRadius: 8, overflow: 'hidden',
    justifyContent: 'center', paddingLeft: SIZES.sm + 2, paddingRight: 46,
  },
  // Two lines of a long name still fit inside the 60pt tile.
  browseTitle: { fontFamily: FONTS.bold, fontSize: 15, lineHeight: 19, color: '#FFFFFF', flexShrink: 1 },
  // The mark sits half off the tile and tilted, the way Spotify's genre art does.
  browseArt: {
    position: 'absolute', right: -10, bottom: -12, width: 54, height: 54, borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.16)', alignItems: 'center', justifyContent: 'center',
    transform: [{ rotate: '25deg' }],
  },
  browseArtImage: { width: 54, height: 54, borderRadius: 6 },
  entity: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: SIZES.md, paddingVertical: SIZES.xs },
  entityArtwork: { width: 48, height: 48, borderRadius: 9 }, artistArtwork: { borderRadius: 24 }, entityCopy: { flex: 1 },
  entityTitle: { ...TYPE.body, color: THEME.text.primary }, entityMeta: { ...TYPE.caption, color: THEME.text.secondary, textTransform: 'capitalize' },
  sectionFooter: {
    marginBottom: SIZES.lg,
  },
  stateCard: {
    padding: SIZES.md,
    marginBottom: SIZES.lg,
  },
  stateText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.text.primary,
  },
  stateHint: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.text.secondary,
    marginTop: 4,
  },
  stateCenter: {
    paddingVertical: SIZES.xl,
    alignItems: 'center',
  },
});
