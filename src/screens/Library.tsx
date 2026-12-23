import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  StyleSheet,
  Text,
  View,
  FlatList,
  TouchableOpacity,
  TextInput,
  Image,
  Keyboard,
} from 'react-native';
import { LocalFilesIcon } from '../components/brand/VibeGlyph';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerClearance } from '../components/player/usePlayerClearance';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import type { CollectionParams } from './CollectionDetail';
import { libraryCollections } from './libraryCollections';
import {
  filterLibraryItems,
  sortLibraryItems,
  LIBRARY_SORTS,
  type LibraryItem,
  type LibrarySort,
} from './libraryFiltering';
import { Plus, X, Trash2, Pin, Download, ChevronRight, LibraryBig, Search as SearchIcon } from 'lucide-react-native';
import { COLORS, SIZES, FONTS, THEME, TYPE } from '../constants/theme';
import { playlistInitial, playlistName } from '../core/playlistName';
import { LibraryService } from '../services/LibraryService';
import { importAudioFiles } from '../features/localImport/importer';
import { Pill } from '../components/common/Pill';
import { GlassCard } from '../components/common/GlassCard';
import { TrackRow } from '../components/lists/TrackRow';
import { MusicService } from '../services/MusicService';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { LikedSongsCover } from '../components/common/LikedSongsCover';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { Playlist, Track } from '../core/types';
import { usePlayer } from '../hooks/usePlayer';
import { useLibrary } from '../hooks/useLibrary';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';

type LibraryStackParams = {
  Playlist: { playlistId: string };
  ImportPlaylist: { url?: string } | undefined;
  NowPlaying: undefined;
  DownloadsStorage: undefined;
  Collection: CollectionParams;
};
const SPOTIFY_LOGO = require('../../assets/spotify-full-logo-white.png');

const FILTERS = ['Playlists', 'Artists', 'Albums', 'Local Files'];

export default function LibraryScreen() {
  const insets = useSafeAreaInsets();
  const { tabBarHeight, contentBottom } = usePlayerClearance();
  const { completed } = useOfflineDownloads();
  const { params } = useRoute<RouteProp<{ LibraryTab: { section?: string; sectionRequest?: number } }, 'LibraryTab'>>();
  const navigation = useNavigation<NativeStackNavigationProp<LibraryStackParams>>();
  const [activeFilter, setActiveFilter] = useState('Playlists');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<LibrarySort>('recent');
  useEffect(() => { if (params?.section && FILTERS.includes(params.section)) setActiveFilter(params.section); }, [params?.section, params?.sectionRequest]);
  const { playTrack, currentTrack, isPlaying, togglePlayPause, next } = usePlayer();
  const {
    playlists,
    likedPlaylist,
    liked,
    recentlyPlayed,
    deletePlaylist,
    togglePinPlaylist,
    touchPlaylist,
    createPlaylist,
  } = useLibrary();

  const [showCreate, setShowCreate] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [localTracks, setLocalTracks] = useState<Track[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [hasScanned, setHasScanned] = useState(false);
  const [scanError, setScanError] = useState(false);

  const [importedTracks, setImportedTracks] = useState<Track[]>(() => LibraryService.getImportedTracks());
  // The library loads asynchronously, so re-read after every out-of-band change
  // instead of trusting the value captured at first render.
  useEffect(() => {
    let alive = true;
    const sync = () => { if (alive) setImportedTracks(LibraryService.getImportedTracks()); };
    const unsubscribe = LibraryService.subscribe(sync);
    void LibraryService.load().then(sync).catch(() => undefined);
    return () => { alive = false; unsubscribe(); };
  }, []);
  const [isImporting, setIsImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const addFiles = async () => {
    if (isImporting) return;
    setIsImporting(true);
    try {
      const outcome = await importAudioFiles();
      setImportedTracks(LibraryService.getImportedTracks());
      if (outcome.cancelled) return;
      const count = outcome.imported.length;
      setImportMessage(count ? `${count} file${count === 1 ? '' : 's'} added and available offline` : 'No audio files were added');
    } catch {
      setImportMessage('Could not add those files');
    } finally {
      setIsImporting(false);
    }
  };
  const scanLocalMusic = async () => {
    if (isScanning) return;
    setIsScanning(true);
    setScanError(false);
    try {
      const tracks = await MusicService.getLocalTracks();
      setLocalTracks(tracks);
      setHasScanned(true);
    } catch {
      setScanError(true);
    } finally {
      setIsScanning(false);
    }
  };
  /** Playlists have their own page, so a tap navigates rather than expanding. */
  const openPlaylist = useCallback(
    (playlist: Playlist) => {
      touchPlaylist(playlist.id);
      navigation.navigate('Playlist', { playlistId: playlist.id });
    },
    [navigation, touchPlaylist]
  );

  // "Liked Songs" always leads, then the user's own and imported playlists.
  const allPlaylists = useMemo<Playlist[]>(
    () => [
      likedPlaylist,
      // Pinned first, then most recently opened or changed
      ...[...playlists].sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
      }),
    ],
    [likedPlaylist, playlists]
  );

  /** Artists and albums are derived from what is actually in the library. */
  const derived = useMemo(
    () => libraryCollections([...liked, ...playlists.flatMap((playlist) => playlist.tracks), ...recentlyPlayed, ...importedTracks]),
    [liked, playlists, recentlyPlayed, importedTracks],
  );

  const onPlayPlaylist = (playlist: Playlist) => {
    if (!playlist.tracks.length) return;
    playTrack(playlist.tracks[0], { tracks: playlist.tracks, label: playlist.name });
  };

  /** Create an empty playlist, then open its page so it can be filled. */
  const onCreatePlaylist = () => {
    const name = newPlaylistName.trim();
    if (!name) return;

    const playlist = createPlaylist(name);
    setNewPlaylistName('');
    setShowCreate(false);
    Keyboard.dismiss();
    navigation.navigate('Playlist', { playlistId: playlist.id });
  };

  const libraryItems = useMemo<LibraryItem[]>(() => {
    switch (activeFilter) {
      case 'Playlists':
        return allPlaylists.map((playlist) => ({ kind: 'playlist', playlist }));
      case 'Artists':
        return derived.artists.length
          ? derived.artists.map((artist) => ({ kind: 'artist', artist }))
          : [{ kind: 'empty', message: 'Artists appear here as you save music.' }];
      case 'Albums':
        return derived.albums.length
          ? derived.albums.map((album) => ({ kind: 'album', album }))
          : [{ kind: 'empty', message: 'Albums appear here as you save music.' }];
      case 'Local Files': {
        // An imported song can also be found by a scan. It is one row, and the
        // import wins, so the key can be what the row is instead of where it
        // landed in the list.
        const importedIds = new Set(importedTracks.map((track) => track.id));
        return [
          { kind: 'scan' },
          ...importedTracks.map((track) => ({ kind: 'local' as const, track, source: 'import' as const })),
          ...localTracks
            .filter((track) => !importedIds.has(track.id))
            .map((track) => ({ kind: 'local' as const, track, source: 'local' as const })),
          ...(hasScanned && localTracks.length === 0
            ? [{ kind: 'empty' as const, message: 'No local audio files found.' }]
            : []),
        ];
      }
      default:
        return [];
    }
  }, [activeFilter, allPlaylists, derived.albums, derived.artists, hasScanned, localTracks, importedTracks]);

  /**
   * What the list actually renders: the rows for the active filter, reordered by
   * the sort control, then narrowed by the search box. A search that matches
   * nothing says so instead of leaving an empty screen.
   */
  const visibleItems = useMemo<LibraryItem[]>(() => {
    const sorted = sortLibraryItems(libraryItems, sort);
    const matched = filterLibraryItems(sorted, search);
    if (!search.trim() || matched.length > 0) return matched;
    return [{ kind: 'empty', message: `Nothing in ${activeFilter} matches "${search.trim()}".` }];
  }, [activeFilter, libraryItems, search, sort]);

  return (
    <View style={styles.container}>
      <FlatList
        data={visibleItems}
        keyExtractor={(item) => {
          switch (item.kind) {
            case 'playlist': return `playlist:${item.playlist.id}`;
            case 'artist': return `artist:${item.artist.name}`;
            case 'album': return `album:${item.album.name}:${item.album.artist}`;
            case 'local': return `local:${item.source}:${item.track.id}`;
            case 'scan': return 'scan';
            case 'empty': return `empty:${activeFilter}:${search}:${item.message}`;
          }
        }}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + SIZES.lg, paddingBottom: contentBottom }
        ]}
        ListHeaderComponent={(
          <>
            <View style={styles.header}>
              <View style={styles.headerCopy}>
                <Text style={styles.kicker}>COLLECTION</Text>
                <Text style={styles.headerTitle} accessibilityRole="header">Library</Text>
                <Text style={styles.headerSubtitle}>Playlists and albums, yours to keep.</Text>
              </View>
            </View>
            {/* Spotify puts search inside Your Library; it filters as you type
                and stays visible so it can be cleared without hunting. */}
            <View style={styles.searchBox}>
              <SearchIcon color={THEME.text.secondary} size={18} />
              <TextInput
                style={styles.searchInput}
                placeholder="Search in Library"
                placeholderTextColor={COLORS.text.secondary}
                value={search}
                onChangeText={setSearch}
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Search your library"
              />
              {search.length > 0 && (
                <TouchableOpacity
                  style={styles.searchClear}
                  onPress={() => { setSearch(''); Keyboard.dismiss(); }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear library search"
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <X color={COLORS.text.secondary} size={16} />
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.shortcuts}>
              <TouchableOpacity style={styles.shortcut} accessibilityRole="button" accessibilityLabel="Open downloads and storage" onPress={() => navigation.navigate('DownloadsStorage')}>
                <View style={styles.shortcutBody}><Download color={THEME.accent.ionLight} size={22} /><Text style={styles.shortcutTitle}>Downloads</Text>
                <Text style={styles.shortcutCaption}>{completed.length} downloaded</Text></View>
              </TouchableOpacity>
              <TouchableOpacity style={styles.shortcut} accessibilityRole="button" accessibilityLabel="Browse files on this device" onPress={() => setActiveFilter('Local Files')}>
                <View style={styles.shortcutBody}><LocalFilesIcon color={THEME.accent.ionLight} size={22} /><Text style={styles.shortcutTitle}>Local files</Text>
                <Text style={styles.shortcutCaption}>On this device</Text></View>
              </TouchableOpacity>
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity style={styles.action} accessibilityRole="button" accessibilityState={{ expanded: showCreate }}
                accessibilityLabel={showCreate ? 'Close the new playlist form' : 'New playlist'}
                onPress={() => setShowCreate((value) => !value)}>
                {showCreate ? <X color={THEME.text.primary} size={17} /> : <Plus color={THEME.text.primary} size={17} />}
                <Text style={styles.actionTitle}>{showCreate ? 'Close' : 'New playlist'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.action} accessibilityRole="button" accessibilityLabel="Import playlist from YouTube or Spotify"
                onPress={() => { setShowCreate(false); navigation.navigate('ImportPlaylist'); }}>
                <Download color={THEME.text.primary} size={17} /><Text style={styles.actionTitle}>Import</Text>
              </TouchableOpacity>
            </View>

            {showCreate && (
              <GlassCard intensity={20} style={styles.importCard}>
                <Text style={styles.importTitle}>New playlist</Text>
                <View style={styles.importRow}>
                  <TextInput
                    style={styles.importInput}
                    placeholder="Playlist name"
                    placeholderTextColor={COLORS.text.secondary}
                    value={newPlaylistName}
                    onChangeText={setNewPlaylistName}
                    onSubmitEditing={onCreatePlaylist}
                    returnKeyType="done"
                    maxLength={60}
                    accessibilityLabel="New playlist name"
                  />
                  <TouchableOpacity
                    style={[
                      styles.importButton,
                      !newPlaylistName.trim() && styles.importButtonDisabled,
                    ]}
                    onPress={onCreatePlaylist}
                    disabled={!newPlaylistName.trim()}
                    accessibilityRole="button"
                    accessibilityLabel="Create playlist"
                  >
                    <Text style={styles.importButtonText}>Create</Text>
                  </TouchableOpacity>
                </View>

              </GlassCard>
            )}

            <View style={styles.filtersContainer}>
              <View style={styles.filterWrap}>
                {FILTERS.filter((filter) => filter !== 'Local Files' || activeFilter === 'Local Files').map((filter) => (
                  <Pill
                    key={filter}
                    label={filter}
                    isActive={activeFilter === filter}
                    onPress={() => setActiveFilter(filter)}
                  />
                ))}
              </View>
            </View>
            <View style={styles.sortRow}>
              <Text style={styles.sortLabel}>SORT</Text>
              {LIBRARY_SORTS.map((option) => {
                const active = sort === option.id;
                return (
                  <TouchableOpacity
                    key={option.id}
                    onPress={() => setSort(option.id)}
                    style={styles.sortOption}
                    hitSlop={{ top: 8, bottom: 8 }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Sort by ${option.label}`}
                  >
                    <Text style={[styles.sortOptionText, active && styles.sortOptionTextActive]}>{option.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {activeFilter === 'Playlists' && allPlaylists.length <= 1 && !search.trim() && (
              <Text style={styles.collectionEmpty}>Your own playlists land here. Tap New playlist to make the first one.</Text>
            )}
            <View style={styles.collectionHeader}>
              <LibraryBig size={17} color={THEME.text.secondary} />
              <Text style={styles.collectionHeading} accessibilityRole="header">{activeFilter}</Text>
            </View>
          </>
        )}
        renderItem={({ item }) => {
          if (item.kind === 'playlist') {
            const playlist = item.playlist;
            return (
              <TouchableOpacity
                style={styles.playlistRow}
                activeOpacity={0.7}
                onPress={() => openPlaylist(playlist)}
                onLongPress={() => onPlayPlaylist(playlist)}
                accessibilityRole="button"
                accessibilityLabel={`Open ${playlist.name}, ${playlist.tracks.length} tracks`}
                accessibilityHint="Long press to play"
              >
                {playlist.id === 'liked' ? (
                  <LikedSongsCover size={64} empty={playlist.tracks.length === 0} style={styles.playlistImage} />
                ) : playlist.coverImageUrl && playlist.coverImageUrl !== 'liked_songs_gradient' ? (
                  <Image source={{ uri: playlist.coverImageUrl }} style={styles.playlistImage} />
                ) : (
                  // A playlist with no cover shows its initial, the same way the
                  // playlist page does: a blank square reads as a broken image.
                  <View style={[styles.playlistImage, styles.likedSongsGradient, styles.playlistInitialWrap]}>
                    <Text style={styles.playlistInitial}>{playlistInitial(playlist)}</Text>
                  </View>
                )}
                <View style={styles.playlistInfo}>
                  <Text style={styles.playlistTitle} numberOfLines={1}>{playlistName(playlist)}</Text>
                  {playlist.source?.provider === 'spotify' ? (
                    <View style={styles.spotifyAttribution}>
                      <Text style={styles.playlistSubtitle}>Playlist • {playlist.tracks.length}</Text>
                      <Image source={SPOTIFY_LOGO} style={styles.spotifyLogo} resizeMode="contain" />
                    </View>
                  ) : (
                    <Text style={styles.playlistSubtitle}>
                      {playlist.id === 'liked'
                        ? `${playlist.tracks.length} songs`
                        : ['Playlist', playlist.creator, String(playlist.tracks.length)].filter(Boolean).join(' • ')}
                    </Text>
                  )}
                </View>
                {playlist.id !== 'liked' && (
                  <View style={styles.playlistActions}>
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => togglePinPlaylist(playlist.id)}
                      accessibilityRole="button"
                      accessibilityLabel={playlist.pinned ? `Unpin ${playlist.name}` : `Pin ${playlist.name}`}
                    >
                      <Pin color={playlist.pinned ? COLORS.accent.magenta : COLORS.text.muted} size={18} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.deleteButton}
                      onPress={() => {
                        Alert.alert(
                          `Delete ${playlistName(playlist)}?`,
                          playlist.tracks.length
                            ? `This removes the playlist and its ${playlist.tracks.length} ${playlist.tracks.length === 1 ? 'track' : 'tracks'} from your library. The songs themselves are not deleted.`
                            : 'This removes the empty playlist from your library.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            { text: 'Delete', style: 'destructive', onPress: () => deletePlaylist(playlist.id) },
                          ]
                        );
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${playlist.name}`}
                    >
                      <Trash2 color={COLORS.text.muted} size={18} />
                    </TouchableOpacity>
                  </View>
                )}
              </TouchableOpacity>
            );
          }

          if (item.kind === 'artist' || item.kind === 'album') {
            const collection = item.kind === 'artist' ? item.artist : item.album;
            const artist = item.kind === 'album' ? item.album.artist : undefined;
            return (
              <TouchableOpacity style={styles.playlistRow} accessibilityRole="button" accessibilityLabel={`Open ${item.kind} ${collection.name}`}
                onPress={() => navigation.navigate('Collection', { kind: item.kind, origin: 'library', name: collection.name, artwork: collection.image, artist })}>
                <MusicArtwork uri={collection.image} style={item.kind === 'artist' ? styles.artistImage : styles.playlistImage} iconSize={22} />
                <View style={styles.playlistInfo}>
                  <Text style={styles.playlistTitle}>{collection.name}</Text>
                  <Text style={styles.playlistSubtitle}>{artist ? `${artist} · ` : ''}{collection.count} {collection.count === 1 ? 'track' : 'tracks'}</Text>
                </View>
                <ChevronRight size={20} color={THEME.text.secondary} />
              </TouchableOpacity>
            );
          }

          if (item.kind === 'local') {
            return (
              <TrackRow
                track={item.track}
                onPress={() => playTrack(item.track, { tracks: localTracks, label: 'Local Music' })}
                isPlaying={currentTrack?.id === item.track.id && isPlaying}
              />
            );
          }

          if (item.kind === 'scan') {
            return (
              <View>
              <TouchableOpacity
                style={styles.scanButton}
                onPress={scanLocalMusic}
                disabled={isScanning}
                accessibilityState={{ disabled: isScanning, busy: isScanning }}
                accessibilityRole="button"
                accessibilityLabel={isScanning ? 'Scanning local music' : 'Scan local music'}
              >
                <Text style={styles.scanButtonText}>{isScanning ? 'Scanning…' : 'Scan local music'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.scanButton}
                onPress={addFiles}
                disabled={isImporting}
                accessibilityState={{ disabled: isImporting, busy: isImporting }}
                accessibilityRole="button"
                accessibilityLabel={isImporting ? 'Adding files from this device' : 'Add files from this device'}
              >
                <Text style={styles.scanButtonText}>{isImporting ? 'Adding…' : 'Add files from this device'}</Text>
              </TouchableOpacity>
              {scanError && <Text style={styles.emptyHint} accessibilityLiveRegion="polite">Couldn't scan this device. Check audio access and try again.</Text>}
              {importMessage && <Text style={styles.emptyHint} accessibilityLiveRegion="polite">{importMessage}</Text>}
              </View>
            );
          }

          return <Text style={styles.emptyHint}>{item.message}</Text>;
        }}
      />

      <StatusBarScrim />

      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        onPlayPause={togglePlayPause}
        onNext={next}
        onPress={() => navigation.navigate('NowPlaying')}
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
  scrollContent: {
    paddingHorizontal: SIZES.md,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SIZES.md,
  },
  headerCopy: { flex: 1 }, kicker: { ...TYPE.caption, letterSpacing: 2, color: THEME.text.secondary, marginBottom: 4 },
  shortcuts: { flexDirection: 'row', gap: SIZES.sm, marginBottom: SIZES.sm },
  shortcut: { flex: 1, minHeight: 100, padding: SIZES.md, gap: SIZES.xs, borderRadius: SIZES.radius.md, backgroundColor: THEME.background.elevated, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass },
  shortcutBody: { zIndex: 1, gap: SIZES.xs },
  shortcutTitle: { ...TYPE.section, color: THEME.text.primary, marginTop: SIZES.xs }, shortcutCaption: { ...TYPE.caption, color: THEME.text.secondary },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm, marginBottom: SIZES.md },
  action: { minHeight: 48, paddingHorizontal: SIZES.md, alignItems: 'center', justifyContent: 'center', gap: SIZES.xs,
    flexDirection: 'row', borderRadius: 14, backgroundColor: THEME.surface.interactive },
  actionTitle: { ...TYPE.caption, color: THEME.text.primary }, filterWrap: { flexDirection: 'row', flexWrap: 'wrap', rowGap: SIZES.xs },
  collectionEmpty: { marginTop: SIZES.md, marginBottom: SIZES.sm, fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.secondary },
  collectionHeader: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm }, collectionHeading: { ...TYPE.section, color: THEME.text.primary },
  headerTitle: {
    ...TYPE.display,
    fontFamily: FONTS.bold,
    color: THEME.text.primary,
  },
  headerSubtitle: {
    marginTop: 2,
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: THEME.text.secondary,
  },
  filtersContainer: { marginBottom: SIZES.sm },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, minHeight: 44,
    paddingHorizontal: SIZES.sm + 4, borderRadius: SIZES.radius.md,
    backgroundColor: THEME.surface.raised, borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass, marginBottom: SIZES.md,
  },
  searchInput: {
    flex: 1, paddingVertical: SIZES.sm, fontFamily: FONTS.regular, fontSize: 15, color: COLORS.text.primary,
  },
  searchClear: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  sortRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md - 4, marginBottom: SIZES.sm },
  sortLabel: { ...TYPE.caption, letterSpacing: 1.4, color: THEME.text.secondary },
  sortOption: { minHeight: 32, justifyContent: 'center' },
  sortOptionText: { fontFamily: FONTS.regular, fontSize: 13, color: THEME.text.secondary },
  sortOptionTextActive: { fontFamily: FONTS.medium, color: THEME.accent.action },
  playlistActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  playlistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SIZES.md,
    minHeight: 76,
    paddingVertical: SIZES.xs,
  },
  playlistImage: {
    width: 64,
    height: 64,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.surfaceLight,
  },
  artistImage: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: COLORS.surfaceLight,
  },
  likedSongsGradient: {
    backgroundColor: THEME.surface.raised,
  },
  playlistInfo: {
    flex: 1,
    marginLeft: SIZES.md,
    justifyContent: 'center',
  },
  playlistInitialWrap: { alignItems: 'center', justifyContent: 'center' },
  playlistInitial: { fontFamily: FONTS.bold, fontSize: 26, color: COLORS.text.secondary },
  playlistTitle: {
    fontFamily: FONTS.medium,
    fontSize: 16,
    color: COLORS.text.primary,
    marginBottom: 4,
  },
  playlistSubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.secondary,
  },
  deleteButton: {
    width: SIZES.touchTarget,
    height: SIZES.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandedTracks: {
    marginBottom: SIZES.md,
  },
  emptyHint: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.secondary,
    paddingHorizontal: SIZES.md,
    paddingVertical: SIZES.sm,
  },
  importCard: {
    padding: SIZES.md,
    marginBottom: SIZES.md,
  },
  importTitle: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.text.primary,
    marginBottom: SIZES.sm,
  },
  importRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  importInput: {
    flex: 1,
    height: SIZES.touchTarget,
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.primary,
    backgroundColor: COLORS.glass,
    borderWidth: 1,
    borderColor: COLORS.glassBorder,
    borderRadius: SIZES.radius.sm,
    paddingHorizontal: SIZES.sm,
  },
  importButton: {
    marginLeft: SIZES.sm,
    height: SIZES.touchTarget,
    minWidth: 56,
    paddingHorizontal: SIZES.md,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.text.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importButtonDisabled: {
    opacity: 0.4,
  },
  scanButton: {
    minHeight: 52,
    marginVertical: SIZES.md,
    borderRadius: SIZES.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.surface.interactive,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  scanButtonText: {
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: THEME.text.primary,
  },
  spotifyAttribution: {
    alignItems: 'flex-start',
    gap: 2,
  },
  spotifyLogo: {
    width: 70,
    height: 20,
  },
  importButtonText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.background,
  },
});

