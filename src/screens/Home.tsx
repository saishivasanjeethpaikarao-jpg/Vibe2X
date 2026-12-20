import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { LocalFilesIcon, VibeIcon } from '../components/brand/VibeGlyph';
import { useTheme } from '../theme/ThemeProvider';
import { useVibeTypography } from '../components/brand/VibeTypography';
import { TrackMark } from '../components/brand/TrackMark';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerClearance } from '../components/player/usePlayerClearance';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { ArrowDownToLine, ArrowUpRight, MoreHorizontal, Pause, Play, Search, User } from 'lucide-react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { ProfileAvatar } from '../components/common/ProfileAvatar';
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
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import { useNetworkOffline } from '../hooks/useNetworkOffline';
import { offlineHomeState } from '../features/home/offlineHome';
import { LanguageNotice, languageNoticeText } from '../features/home/languageNotice';
import { LanguageTile, languageTile } from '../features/home/languageTile';
import { MusicService } from '../services/MusicService';
import { useSnackbar } from '../components/common/SnackbarContext';
import { greetingForHour } from '../core/greeting';
import { listeningStats, onRepeatTracks } from '../features/insights/listeningStats';
import { logicalSongKey } from '../core/logicalSong';
import { buildSuggestions } from '../features/insights/suggestions';
import {
  SHELF_FILTERS,
  ShelfFilter,
  familyOfShelfId,
  shelfCards,
  shelfPlan,
  shelfQueryKeyOf,
  shelfVisible,
} from '../features/home/shelves';
import { realTracksOnly } from '../core/musicQuality';

const LOGO = require('../../assets/icon.png');


/**
 * A shelf card: cover, then the kind of thing it is, its title, and who made it.
 * The hero variant is the same card at two-up size, so the page has one card
 * anatomy and only its rhythm changes.
 */
function ShelfCard({ uri, label, kind, title, subtitle, onPress, accessibilityLabel, variant = 'row', script }: {
  uri?: string; label: string; kind: string; title: string; subtitle: string;
  onPress: () => void; accessibilityLabel: string; variant?: 'row' | 'hero';
  /** Set for a language with no cover: the name in its own script, no glyph. */
  script?: string;
}) {
  const hero = variant === 'hero';
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel}
      style={hero ? styles.heroCard : styles.shelfCard}
      contentStyle={hero ? styles.heroCardContent : styles.shelfCardContent} onPress={onPress}>
      {!uri && script ? (
        <View style={[hero ? styles.heroArt : styles.shelfArt, styles.scriptTile]}>
          <Text style={styles.scriptTileText} numberOfLines={1} adjustsFontSizeToFit>{script}</Text>
        </View>
      ) : (
        <MusicArtwork uri={uri} style={hero ? styles.heroArt : styles.shelfArt} iconSize={hero ? 32 : 28} label={label} />
      )}
      <Text style={hero ? styles.heroKind : styles.shelfKind} numberOfLines={1}>{kind}</Text>
      <Text style={hero ? styles.heroTitle : styles.shelfTitle} numberOfLines={2}>{title}</Text>
      <Text style={hero ? styles.heroSub : styles.shelfSub} numberOfLines={2}>{subtitle}</Text>
    </PressableScale>
  );
}

export default function HomeScreen() {
  const theme = useTheme();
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
  const { recentlyPlayed, playlists, profile, settings, history, liked, updateSettings } = useLibrary();
  // Offline mode is a deliberate choice, not a dropped connection: when it is
  // on, Home shows what will actually play, which is the downloads.
  const { completed: downloads } = useOfflineDownloads();
  const { offline: networkOffline, refresh: refreshNetwork } = useNetworkOffline();
  const downloadedTracks = useMemo(
    () => downloads.map((record) => record.track).filter((track): track is Track => Boolean(track)),
    [downloads],
  );
  // Offline mode is a deliberate choice; a dropped connection is not. Both mean
  // only downloads will play, so both show the same view.
  const offlineState = offlineHomeState({
    offlineMode: settings.offlineMode,
    networkOffline,
    downloadedCount: downloadedTracks.length,
  });
  const offline = offlineState !== 'online';
  // Same listen log History reads, so there is one source of truth.
  const onRepeat = useMemo(() => onRepeatTracks(history), [history]);
  const stats = useMemo(() => listeningStats(history, Date.now(), undefined, 12), [history]);
  const recentTracks = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const track of recentlyPlayed) {
      const key = logicalSongKey(track);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(track);
    }
    return list.slice(0, 12);
  }, [recentlyPlayed]);
  const myPlaylists = useMemo(() => playlists.filter((playlist) => playlist.id !== 'liked'), [playlists]);
  const libraryTracks = useMemo(() => {
    const byId = new Map<string, Track>();
    for (const track of liked) byId.set(track.id, track);
    for (const playlist of playlists) for (const track of playlist.tracks) byId.set(track.id, track);
    return [...byId.values()];
  }, [liked, playlists]);
  const forYou = useMemo(
    () => buildSuggestions({
      library: libraryTracks,
      history,
      liked,
      preferences: settings.musicPreferences,
      current: currentTrack,
      excludeIds: new Set(settings.excludedFromTaste ?? []),
      limit: 10,
    }).suggestions,
    [libraryTracks, history, liked, settings.musicPreferences, settings.excludedFromTaste, currentTrack],
  );
  // An artist row puts the artist above the cards, not in them: a round avatar,
  // the name, then what that artist's listening looks like.
  // Shelves come from the catalogue, seeded by what he listens to, so Home is
  // not just the same handful of songs repeated under different headings.
  const [catalogueShelves, setCatalogueShelves] = useState<{ id: string; title: string; cards: Track[] }[]>([]);
  const ownedKeys = useMemo(
    () => new Set([...history.map((entry) => logicalSongKey(entry.track)), ...liked.map((track) => logicalSongKey(track))]),
    [history, liked],
  );
  // What the shelves are fetched for: his languages and his top artists. The
  // plan is rebuilt when his stats change, but the fetch below is keyed on the
  // plan it produces, so recording a listen no longer refetches every shelf.
  const shelfQueries = useMemo(
    () => shelfPlan({
      languages: settings.musicPreferences.languages.filter((name) => name.trim().toLowerCase() !== 'other'),
      artists: stats.topArtists.map((artist) => artist.name),
    }),
    [settings.musicPreferences.languages, stats],
  );
  const shelfQueryKey = shelfQueryKeyOf(shelfQueries);
  const shelfQueriesRef = useRef(shelfQueries);
  shelfQueriesRef.current = shelfQueries;

  useEffect(() => {
    let cancelled = false;
    const plan = shelfQueriesRef.current;
    void Promise.all(plan.map(async (entry) => {
      try {
        const results = await MusicService.search(entry.query, { limit: 20 });
        // Search keeps every result; Home leads only with real tracks. What he
        // already owns is filtered when the shelves render, not here: doing it
        // here made the whole fetch depend on his history.
        return { id: entry.id, title: entry.title, cards: shelfCards(realTracksOnly(results.tracks), { excludeKeys: new Set<string>(), limit: 20 }) };
      } catch {
        return { id: entry.id, title: entry.title, cards: [] as Track[] };
      }
    })).then((shelves) => {
      if (!cancelled) setCatalogueShelves(shelves.filter((shelf) => shelf.cards.length > 0));
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [shelfQueryKey]);

  // The render-time half of the same rule: a shelf never leads with a song he
  // already owns, and one that thins below four cards is dropped rather than
  // shown with a gap.
  const visibleShelves = useMemo(
    () => catalogueShelves
      .map((shelf) => ({
        ...shelf,
        cards: shelf.cards.filter((track) => !ownedKeys.has(logicalSongKey(track))).slice(0, 10),
      }))
      .filter((shelf) => shelf.cards.length >= 4),
    [catalogueShelves, ownedKeys],
  );

  // A language tile shows the cover of the song its tap plays, never a glyph.
  const [languageCovers, setLanguageCovers] = useState<Record<string, Track>>({});
  const languageNames = useMemo(
    () => settings.musicPreferences.languages
      .map((name) => name.trim())
      .filter((name) => name && name.toLowerCase() !== 'other'),
    [settings.musicPreferences.languages],
  );
  const languageTiles: LanguageTile[] = useMemo(() => {
    const byName = new Map(stats.topLanguages.map((entry) => [entry.name.toLowerCase(), entry]));
    return languageNames.map((name) => languageTile(name, languageCovers[name], byName.get(name.toLowerCase())?.artworkUri));
  }, [languageNames, languageCovers, stats]);

  // One search per language, for the cover of the song the tile will play.
  // A failure leaves the tile typographic; it never falls back to a glyph.
  useEffect(() => {
    let cancelled = false;
    for (const name of languageNames) {
      void MusicService.search(`${name} songs`, { limit: 1 })
        .then((results) => {
          const cover = results.tracks[0];
          if (!cancelled && cover) setLanguageCovers((current) => ({ ...current, [name]: cover }));
        })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [languageNames]);
  const { show: showSnackbar } = useSnackbar();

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

  // The chip row changes which shelves the page shows, never what is in them.
  const [filter, setFilter] = useState<ShelfFilter>('all');
  // The first catalogue shelf becomes the two-up hero; the rest keep the
  // compact row, so the page stops reading as thirteen identical strips.
  // The hero is a song shelf: an artist shelf keeps its round avatar and its
  // own shape, so it never doubles as the two-up block.
  const heroShelf = visibleShelves.find((shelf) => familyOfShelfId(shelf.id) === 'song');
  const otherShelves = useMemo(
    () => visibleShelves.filter((shelf) => shelf.id !== heroShelf?.id),
    [visibleShelves, heroShelf],
  );
  const artistShelfNames = useMemo(
    () => new Set(visibleShelves.filter((shelf) => familyOfShelfId(shelf.id) === 'artist').map((shelf) => shelf.id)),
    [visibleShelves],
  );
  const artistArtwork = useCallback(
    (id: string) => stats.topArtists.find((artist) => artist.name === id.slice('artist:'.length))?.artworkUri,
    [stats],
  );
  const openShelf = useCallback(
    (shelf: { title: string; cards: Track[] }) =>
      (navigation as unknown as { navigate: (name: string, params: { title: string; cards: Track[] }) => void })
        .navigate('Shelf', { title: shelf.title, cards: shelf.cards }),
    [navigation],
  );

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

  const [languageNotice, setLanguageNotice] = useState<LanguageNotice | null>(null);
  // A working tap behaves exactly as before. Only the failure and empty paths
  // say something, and they stay on screen with a retry instead of flashing by.
  const playLanguage = useCallback(
    async (language: string, attempts = 1) => {
      try {
        const results = await MusicService.search(`${language} songs`, { limit: 25 });
        if (!results.tracks.length) {
          setLanguageNotice({ language, kind: 'empty', attempts });
          return;
        }
        setLanguageNotice(null);
        // Play the track whose cover the tile shows, when that is the same song.
        const cover = languageCovers[language];
        const first = cover && results.tracks.some((item) => item.id === cover.id) ? cover : results.tracks[0];
        playTrack(first, { tracks: results.tracks, label: language });
      } catch {
        setLanguageNotice({ language, kind: 'failed', attempts });
      }
    },
    [playTrack, languageCovers]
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
  const selectFeatured = () => {
    if (!featured) return;
    if (currentTrack?.id === featured.id) togglePlayPause();
    else handleTrackPress(featured);
  };

  return (
    <View style={styles.container}>
      <View style={[styles.headerBand, { paddingTop: insets.top }]}>
      <View style={styles.header}>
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
          <ProfileAvatar uri={profile.avatarUri} size={48} />
        </TouchableOpacity>
      </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: contentBottom }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.greetingBlock}>
          <Text style={[styles.greeting, body()]}>{greetingForHour(localHour)}</Text>
          {!!profile.name && <Text style={[styles.name, display(profile.name)]}>{profile.name}</Text>}
        </View>

        {offline ? (
          <>
            <View style={styles.offlineNotice}>
              <Text style={[styles.offlineNoticeTitle, body()]}>
                {settings.offlineMode ? 'Offline mode' : 'Offline'}
              </Text>
              <Text style={[styles.offlineNoticeBody, body()]}>
                {settings.offlineMode
                  ? 'Showing what you have downloaded. Turn offline mode off to stream.'
                  : 'No connection right now, so this is what you have downloaded.'}
              </Text>
            </View>
            {downloadedTracks.length > 0 ? (
              <>
                <SectionHeader titleStyle={display()} title="Downloaded" actionLabel="Manage"
                  onAction={() => navigation.navigate('DownloadsStorage' as never)} />
                <View style={styles.listContainer}>
                  {downloadedTracks.map((track) => (
                    <TrackRow key={track.id} track={track}
                      onPress={() => playTrack(track, { tracks: downloadedTracks, label: 'Downloads' })}
                      onAddToPlaylist={setAddingTrack}
                      onSwipeRight={addToQueue}
                      isPlaying={currentTrack?.id === track.id && isPlaying} />
                  ))}
                </View>
              </>
            ) : (
              <>
                <Text style={[styles.offlineEmpty, body()]}>
                  {settings.offlineMode
                    ? 'Nothing is downloaded yet, so there is nothing to play offline.'
                    : 'You are offline and nothing is downloaded yet.'}
                </Text>
                <Text style={[styles.offlineEmpty, body()]}>
                  {settings.offlineMode
                    ? 'Turn offline mode off to browse and download songs.'
                    : 'Songs you download while online will play here.'}
                </Text>
                <PressableScale
                  onPress={() => (settings.offlineMode ? updateSettings({ offlineMode: false }) : refreshNetwork())}
                  accessibilityRole="button"
                  accessibilityLabel={settings.offlineMode ? 'Turn off offline mode' : 'Check the connection again'}
                  contentStyle={styles.startAction}
                >
                  <Text style={[styles.startActionText, body()]}>
                    {settings.offlineMode ? 'Turn off offline mode' : 'Try again'}
                  </Text>
                </PressableScale>
              </>
            )}
          </>
        ) : (
        <>
        <View style={styles.chipsRow}>
          {SHELF_FILTERS.map((option) => {
            const active = option.id === filter;
            return (
              <TouchableOpacity
                key={option.id}
                style={[styles.chip, active && { backgroundColor: theme.chipFill, borderColor: theme.chipFill }]}
                onPress={() => setFilter(option.id)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`Show ${option.label}`}
              >
                <Text style={[styles.chipLabel, active && styles.chipLabelActive]}>{option.label}</Text>
              </TouchableOpacity>
            );
          })}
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

        {shelfVisible('song', filter) && onRepeat.entries.length > 0 && (
          <>
            <SectionHeader titleStyle={display()} title="On repeat" actionLabel="Open History"
              onAction={() => navigation.navigate('HistoryTab' as never)} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {onRepeat.entries.map(({ track, plays }) => (
                <ShelfCard key={track.id} uri={track.albumImageUrl} label={track.title} kind="Song"
                  title={track.title} subtitle={track.artist.name}
                  accessibilityLabel={`Play ${track.title} by ${track.artist.name}. ${plays} plays in the last 30 days`}
                  onPress={() => playTrack(track, { tracks: onRepeat.entries.map((entry) => entry.track), label: 'On repeat' })} />
              ))}
            </ScrollView>
          </>
        )}

        {shelfVisible('song', filter) && heroShelf && (
          <View>
            <SectionHeader titleStyle={display()} title={heroShelf.title} actionLabel="Show all"
              onAction={() => openShelf(heroShelf)} />
            {[0, 2].map((start) => {
              const row = heroShelf.cards.slice(start, start + 2);
              if (!row.length) return null;
              return (
                <View key={start} style={styles.heroRow}>
                  {row.map((track) => (
                    <ShelfCard key={track.id} variant="hero" uri={track.albumImageUrl} label={track.title} kind="Song"
                      title={track.title} subtitle={track.artist.name}
                      accessibilityLabel={`Play ${track.title} by ${track.artist.name}`}
                      onPress={() => playTrack(track, { tracks: heroShelf.cards, label: heroShelf.title })} />
                  ))}
                </View>
              );
            })}
          </View>
        )}

        {otherShelves.filter((shelf) => shelfVisible(familyOfShelfId(shelf.id), filter)).map((shelf) => (
          <View key={shelf.id}>
            {artistShelfNames.has(shelf.id) ? (
              <View style={styles.artistHeadRow}>
                {artistArtwork(shelf.id) ? (
                  <MusicArtwork uri={artistArtwork(shelf.id)} style={styles.artistHeadArt} label={shelf.title} iconSize={18} />
                ) : null}
                <View style={styles.artistHeadCopy}>
                  <Text style={[styles.artistHeadTitle, display()]} numberOfLines={1}>{shelf.title}</Text>
                  <Text style={styles.artistHeadSub}>Artist</Text>
                </View>
                <TouchableOpacity style={styles.artistHeadAction} onPress={() => openShelf(shelf)}
                  accessibilityRole="button" accessibilityLabel={`Show all ${shelf.title}`}>
                  <Text style={styles.artistHeadActionLabel}>Show all</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <SectionHeader titleStyle={display()} title={shelf.title} actionLabel="Show all"
                onAction={() => openShelf(shelf)} />
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {shelf.cards.map((track) => (
                <ShelfCard key={track.id} uri={track.albumImageUrl} label={track.title} kind="Song"
                  title={track.title} subtitle={track.artist.name}
                  accessibilityLabel={`Play ${track.title} by ${track.artist.name}`}
                  onPress={() => playTrack(track, { tracks: shelf.cards, label: shelf.title })} />
              ))}
            </ScrollView>
          </View>
        ))}

        {shelfVisible('song', filter) && recentTracks.length > 0 && (
          <>
            <SectionHeader titleStyle={display()} title="Recently played" actionLabel="Open History"
              onAction={() => navigation.navigate('HistoryTab' as never)} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {recentTracks.map((track) => (
                <ShelfCard key={track.id} uri={track.albumImageUrl} label={track.title} kind="Song"
                  title={track.title} subtitle={track.artist.name}
                  accessibilityLabel={`Play ${track.title} by ${track.artist.name}`}
                  onPress={() => playTrack(track, { tracks: recentTracks, label: 'Recently played' })} />
              ))}
            </ScrollView>
          </>
        )}

        {shelfVisible('song', filter) && forYou.length > 0 && (
          <>
            <SectionHeader titleStyle={display()} title="Based on your recent listening" actionLabel="Open History"
              onAction={() => navigation.navigate('HistoryTab' as never)} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {forYou.map((suggestion) => (
                <ShelfCard key={suggestion.track.id} uri={suggestion.track.albumImageUrl} label={suggestion.track.title}
                  kind="Song" title={suggestion.track.title} subtitle={suggestion.reason}
                  accessibilityLabel={`Play ${suggestion.track.title}. ${suggestion.reason}`}
                  onPress={() => playTrack(suggestion.track, { tracks: forYou.map((entry) => entry.track), label: 'Based on your recent listening' })} />
              ))}
            </ScrollView>
          </>
        )}

        {shelfVisible('playlist', filter) && myPlaylists.length > 0 && (
          <>
            <SectionHeader titleStyle={display()} title="Your playlists" actionLabel="Open Library"
              onAction={() => navigation.navigate('LibraryTab' as never)} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {myPlaylists.map((playlist) => (
                <ShelfCard key={playlist.id} uri={playlist.coverImageUrl === 'liked_songs_gradient' ? undefined : playlist.coverImageUrl}
                  label={playlist.name} kind="Playlist" title={playlist.name}
                  subtitle={`${playlist.tracks.length} ${playlist.tracks.length === 1 ? 'song' : 'songs'}`}
                  accessibilityLabel={`Open ${playlist.name}`}
                  onPress={() => (navigation as unknown as { navigate: (name: string, params: { playlistId: string }) => void }).navigate('Playlist', { playlistId: playlist.id })} />
              ))}
            </ScrollView>
          </>
        )}

        {shelfVisible('language', filter) && languageTiles.length > 0 && (
          <>
            <SectionHeader titleStyle={display()} title="Your languages" actionLabel="Edit"
              onAction={() => navigation.navigate('MusicPreferences' as never)} />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.shelfRow}>
              {languageTiles.map((tile) => (
                <ShelfCard key={tile.name} uri={tile.artworkUri} label={tile.name} kind="Language"
                  title={tile.name} subtitle={tile.subtitle} script={tile.script}
                  accessibilityLabel={`Play ${tile.name} music`}
                  onPress={() => void playLanguage(tile.name)} />
              ))}
            </ScrollView>
            {languageNotice && (
              <View style={styles.languageNotice} accessibilityLiveRegion="polite">
                <Text style={[styles.languageNoticeText, body()]}>{languageNoticeText(languageNotice)}</Text>
                <View style={styles.languageNoticeActions}>
                  <PressableScale
                    onPress={() => void playLanguage(languageNotice.language, languageNotice.attempts + 1)}
                    accessibilityRole="button"
                    accessibilityLabel={`Retry ${languageNotice.language}`}
                    contentStyle={styles.languageRetry}
                  >
                    <Text style={[styles.languageRetryText, body()]}>Try again</Text>
                  </PressableScale>
                  <TouchableOpacity
                    onPress={() => setLanguageNotice(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss language message"
                  >
                    <Text style={[styles.languageDismissText, body()]}>Dismiss</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </>
        )}

        {filter === 'songs' && onRepeat.entries.length === 0 && visibleShelves.length === 0 && recentTracks.length === 0 && forYou.length === 0 && languageTiles.length === 0 && (
          <Text style={styles.filterEmpty} accessibilityLiveRegion="polite">
            Nothing to play yet. Songs you play, and online picks, show up here.
          </Text>
        )}
        {filter === 'playlists' && myPlaylists.length === 0 && pinnedPlaylists.length === 0 && (
          <Text style={styles.filterEmpty} accessibilityLiveRegion="polite">
            No playlists yet. Create one in Library, or import one from Spotify.
          </Text>
        )}
        {filter === 'artists' && artistShelfNames.size === 0 && (
          <Text style={styles.filterEmpty} accessibilityLiveRegion="polite">
            Play a few songs and rows for those artists appear here.
          </Text>
        )}

        {visibleShelves.length === 0 && starterState === 'error' && (
          <Text style={styles.catalogNotice} accessibilityLiveRegion="polite">
            Online shelves are unavailable right now. Your own music below still plays.
          </Text>
        )}

        <View style={styles.quickLinks}>
          <PressableScale contentStyle={styles.quickLink} style={{ flex: 1 }} accessibilityRole="button" onPress={openLocalFiles}>
            <LocalFilesIcon size={18} color={THEME.text.secondary} /><Text style={styles.quickText}>Local files</Text>
          </PressableScale>
          <PressableScale contentStyle={styles.quickLink} style={{ flex: 1 }} accessibilityRole="button"
            onPress={() => navigation.navigate('ImportPlaylist' as never)}>
            <ArrowDownToLine size={18} color={THEME.text.secondary} /><Text style={styles.quickText}>Import playlist</Text>
          </PressableScale>
        </View>

        {shelfVisible('playlist', filter) && pinnedPlaylists.length > 0 && (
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
              <TrackRow key={track.id} track={track} onPress={handleTrackPress} onAddToPlaylist={setAddingTrack}
                onSwipeRight={addToQueue} isPlaying={currentTrack?.id === track.id && isPlaying} />
            ))}
          </View>
        </>}
        </>
        )}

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
  // Opaque band across the status bar, with the pinned header inside it.
  headerBand: { backgroundColor: THEME.background.primary, zIndex: 20 },
  header: {
    minHeight: 65,
    paddingTop: SIZES.md,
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
  catalogNotice: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 12, paddingHorizontal: SIZES.md, paddingTop: SIZES.md },
  chipsRow: { flexDirection: 'row', gap: SIZES.sm, marginTop: SIZES.xs, marginBottom: SIZES.md },
  chip: {
    minHeight: 36,
    paddingHorizontal: SIZES.md - 2,
    justifyContent: 'center',
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.signal,
  },
  chipActive: { backgroundColor: THEME.accent.chipFill, borderColor: THEME.accent.chipFill },
  chipLabel: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  chipLabelActive: { color: THEME.accent.chipText },
  filterEmpty: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, marginTop: SIZES.md },
  // Two-up hero: (360 - 32 padding - 12 gap) / 2 = 158.
  heroRow: { flexDirection: 'row', gap: SIZES.sm + 4, marginBottom: SIZES.md },
  heroGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm + 4 },
  heroCard: { width: 158 },
  heroCardContent: { width: 158 },
  heroArt: { width: 158, height: 158, borderRadius: 16 },
  heroKind: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 12, marginTop: SIZES.sm, width: 158 },
  heroTitle: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 16, lineHeight: 21, marginTop: 2, width: 158 },
  heroSub: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 18, marginTop: 2, width: 158 },
  artistHeadRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm + 4, marginTop: SIZES.lg, marginBottom: SIZES.sm, minHeight: 48 },
  artistHeadAction: { minHeight: 48, justifyContent: 'center', paddingLeft: SIZES.sm },
  artistHeadActionLabel: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  shelfRow: { gap: SIZES.sm + 4, paddingRight: SIZES.xl },
  // 136 + the row gap leaves ~47pt of the next card showing at 360pt wide:
  // enough that the peeking card reads as a card instead of a column of cut letters.
  shelfCard: { width: 136 },
  shelfCardContent: { width: 136 },
  shelfArt: { width: 136, height: 136, borderRadius: 14 },
  // Fixed to the card width: text must never shrink into the sliver of a
  // peeking card, which reads as broken letters rather than a card at the edge.
  shelfKind: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 11, marginTop: SIZES.sm, width: 136 },
  shelfTitle: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, marginTop: 2, width: 136 },
  shelfSub: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 12, lineHeight: 16, marginTop: 2, width: 136 },
  artistHead: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingHorizontal: SIZES.md, paddingTop: SIZES.lg, paddingBottom: SIZES.sm },
  artistHeadArt: { width: 44, height: 44, borderRadius: 22 },
  artistHeadCopy: { flex: 1, minWidth: 0 },
  artistHeadTitle: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 16 },
  artistHeadSub: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 12, marginTop: 1 },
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
  offlineNotice: { borderRadius: 16, padding: SIZES.md, marginTop: SIZES.md, gap: 2, backgroundColor: THEME.surface.raised },
  offlineNoticeTitle: { ...TYPE.section, color: THEME.text.primary },
  offlineNoticeBody: { ...TYPE.caption, color: THEME.text.secondary },
  offlineEmpty: { ...TYPE.body, color: THEME.text.secondary, marginTop: SIZES.md },
  scriptTile: { alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.surface.raised },
  scriptTileText: { fontFamily: FONTS.bold, fontSize: 26, color: THEME.text.primary, paddingHorizontal: 6 },
  languageNotice: { marginTop: SIZES.sm, borderRadius: 14, padding: SIZES.md, gap: SIZES.sm, backgroundColor: THEME.surface.raised },
  languageNoticeText: { ...TYPE.caption, color: THEME.text.primary },
  languageNoticeActions: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md },
  languageRetry: { minHeight: 44, paddingHorizontal: SIZES.md, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: THEME.text.primary },
  languageRetryText: { ...TYPE.caption, color: THEME.text.inverse },
  languageDismissText: { ...TYPE.caption, color: THEME.text.secondary },
  startCard: { backgroundColor: THEME.background.elevated, borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass, padding: SIZES.lg, gap: SIZES.sm },
  startTitle: { ...TYPE.title, color: THEME.text.primary }, startCaption: { ...TYPE.body, color: THEME.text.secondary },
  startAction: { minHeight: 48, alignSelf: 'flex-start', borderRadius: 24, paddingHorizontal: SIZES.md, marginTop: SIZES.sm, alignItems: 'center', flexDirection: 'row', gap: SIZES.sm, backgroundColor: THEME.text.primary },
  startActionText: { ...TYPE.caption, color: THEME.text.inverse },
  quickLinks: { flexDirection: 'row', gap: SIZES.sm, marginTop: SIZES.md },
  quickLink: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, borderRadius: 14, paddingHorizontal: SIZES.sm, backgroundColor: THEME.surface.raised },
  quickText: { ...TYPE.caption, color: THEME.text.primary, flexShrink: 1 },
});
