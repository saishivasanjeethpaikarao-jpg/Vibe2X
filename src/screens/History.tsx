import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, SectionList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayerClearance } from '../components/player/usePlayerClearance';
import { COLORS, SIZES, FONTS } from '../constants/theme';
import { TrackRow } from '../components/lists/TrackRow';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { ListeningInsights } from '../components/insights/ListeningInsights';
import { TopFade } from '../components/common/TopFade';
import { Track } from '../core/types';
import { formatWhen } from '../core/dateFormat';
import { groupListeningHistory, ListeningHistoryRow } from '../core/listeningHistory';
import { usePlayer } from '../hooks/usePlayer';
import { useLibrary } from '../hooks/useLibrary';
import { useNavigation } from '@react-navigation/native';

type Section = { title: string; data: ListeningHistoryRow[] };

const DAY = 24 * 60 * 60 * 1000;

/** Start of the local day `entry` falls in, for stable day comparisons. */
const startOfDay = (ms: number): number => {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * Group a flat, newest-first log into the buckets the UI shows.
 *
 * The log is already ordered, so one pass is enough and section order falls out
 * naturally -- no sorting per bucket.
 */
function groupByDay(entries: ListeningHistoryRow[]): Section[] {
  const today = startOfDay(Date.now());
  const sections: Section[] = [];
  let current: Section | null = null;

  for (const entry of entries) {
    const day = startOfDay(entry.playedAt);
    const age = today - day;

    let title: string;
    if (age <= 0) title = 'Today';
    else if (age === DAY) title = 'Yesterday';
    else if (age < 7 * DAY) title = 'Earlier this week';
    else title = 'Older';

    if (!current || current.title !== title) {
      current = { title, data: [] };
      sections.push(current);
    }
    current.data.push(entry);
  }

  return sections;
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const { tabBarHeight, contentBottom } = usePlayerClearance();
  const navigation = useNavigation();
  const { playTrack, currentTrack, isPlaying, togglePlayPause, next, addToQueue } = usePlayer();
  const { history, clearHistory, liked, playlists, settings } = useLibrary();

  const grouped = useMemo(() => groupListeningHistory(history), [history]);

  /** Everything playable, so suggestions can draw on imports and playlists too. */
  const library = useMemo(() => {
    const byId = new Map<string, Track>();
    for (const track of liked) byId.set(track.id, track);
    for (const playlist of playlists) for (const track of playlist.tracks) byId.set(track.id, track);
    return [...byId.values()];
  }, [liked, playlists]);

  const playFromHistory = useCallback(
    (track: Track, list: Track[]) => playTrack(track, { tracks: list, label: 'History' }),
    [playTrack],
  );
  const playFromSuggestions = useCallback(
    (track: Track, list: Track[]) => playTrack(track, { tracks: list, label: 'For you' }),
    [playTrack],
  );

  const insights = (
    <ListeningInsights
      history={history}
      library={library}
      liked={liked}
      preferences={settings.musicPreferences}
      currentTrack={currentTrack}
      onOpenSection={(section) => (navigation as unknown as {
        navigate: (name: string, params: { section: string }) => void;
      }).navigate('HistorySection', { section })}
      onPlayTrack={playFromHistory}
      onPlaySuggestions={playFromSuggestions}
    />
  );
  const sections = useMemo(() => groupByDay(grouped), [grouped]);

  /** Playing from history queues the rest of the log behind it. */
  const onPlay = useCallback(
    (track: Track) => {
      const tracks = grouped.map((e) => e.track);
      playTrack(track, { tracks, label: 'History' });
    },
    [grouped, playTrack]
  );

  const renderItem = useCallback(
    ({ item }: { item: ListeningHistoryRow }) => (
      <View>
        <TrackRow onSwipeRight={addToQueue}
          track={item.track}
          onPress={onPlay}
          onAddToPlaylist={setAddingTrack}
          isPlaying={currentTrack?.id === item.track.id && isPlaying}
        />
        <Text style={styles.listenMeta} accessibilityLabel={`${item.playCount} meaningful listens. Last listened ${formatWhen(item.playedAt)}`}>
          {item.playCount} {item.playCount === 1 ? 'listen' : 'listens'} · Last listened {formatWhen(item.playedAt)}
        </Text>
      </View>
    ),
    [onPlay, currentTrack?.id, isPlaying]
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: Section }) => (
      <Text style={styles.sectionTitle}>{section.title}</Text>
    ),
    []
  );

  /** Track whose "add to playlist" sheet is open. */
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + SIZES.lg }]}>
        <Text style={styles.title}>History</Text>
        {history.length > 0 && (
          <TouchableOpacity onPress={clearHistory} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
            <Text style={styles.clear}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.listArea}>
      {grouped.length === 0 ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: contentBottom }}
          showsVerticalScrollIndicator={false}
        >
          {insights}
        </ScrollView>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          contentContainerStyle={{ paddingBottom: contentBottom }}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={insights}
          initialNumToRender={12}
          windowSize={9}
          removeClippedSubviews
        />
      )}
      <TopFade />
      </View>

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
    backgroundColor: COLORS.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: SIZES.md,
    // Leave room for the floating settings button pinned top-right.
    paddingRight: SIZES.xxl + SIZES.lg,
    paddingBottom: SIZES.md,
    // Opaque and above the list: nothing scrolling can ever show through it.
    backgroundColor: COLORS.background,
    zIndex: 2,
  },
  listArea: { flex: 1 },
  title: {
    fontFamily: FONTS.bold,
    fontSize: 32,
    color: COLORS.text.primary,
  },
  clear: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: COLORS.text.secondary,
  },
  sectionTitle: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    letterSpacing: 1,
    color: COLORS.text.secondary,
    paddingHorizontal: SIZES.md,
    paddingTop: SIZES.lg,
    paddingBottom: SIZES.sm,
  },
  listenMeta: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.text.secondary,
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.sm,
  },
  emptyWrap: {
    paddingHorizontal: SIZES.md,
  },
  emptyCard: {
    padding: SIZES.lg,
  },
  emptyText: {
    fontFamily: FONTS.medium,
    fontSize: 16,
    color: COLORS.text.primary,
    marginBottom: SIZES.xs,
  },
  emptyHint: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.text.secondary,
  },
});
