import React, { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft, Play } from 'lucide-react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { THEME, SIZES, TYPE, FONTS } from '../constants/theme';
import { Track } from '../core/types';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { listeningStats } from '../features/insights/listeningStats';
import {
  HistorySectionId,
  SectionRow,
  historySectionBlurb,
  historySectionRows,
  historySectionTitle,
} from '../features/insights/historySections';

/**
 * One History section, on its own page.
 *
 * The tab previews each section and this holds the full list, so a section with
 * forty entries never pushes the rest of History off the screen.
 */
export default function HistorySectionScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  // This is a stack screen, not a tab screen, so the clearance hook does not
  // apply; the mini player plus the safe area is the whole clearance here.
  const contentBottom = insets.bottom + 72 + SIZES.xl;
  const route = useRoute<RouteProp<{ HistorySection: { section: HistorySectionId } }, 'HistorySection'>>();
  const section = route.params?.section ?? 'tracks';
  const { history } = useLibrary();
  const { playTrack, currentTrack, isPlaying, togglePlayPause, next } = usePlayer();

  const rows = useMemo(() => {
    const stats = listeningStats(history, Date.now(), undefined, 100);
    return historySectionRows(history, stats, section, 100);
  }, [history, section]);

  const playRow = (row: SectionRow) => {
    if (!row.tracks.length) return;
    playTrack(row.tracks[0], { tracks: row.tracks, label: historySectionTitle(section) });
  };

  return (
    <View style={styles.container}>
      <StatusBarScrim />
      <View style={[styles.topBar, { paddingTop: insets.top + SIZES.sm }]}>
        <TouchableOpacity
          style={styles.iconButton}
          onPress={() => navigation.goBack()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
        >
          <ChevronLeft size={26} color={THEME.text.primary} />
        </TouchableOpacity>
        <Text style={styles.topBarTitle}>{historySectionTitle(section)}</Text>
        <View style={styles.iconButton} />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={[styles.content, { paddingBottom: contentBottom }]}
        ListHeaderComponent={
          <View>
            <Text style={styles.title}>{historySectionTitle(section)}</Text>
            <Text style={styles.blurb}>{historySectionBlurb(section)}</Text>
            <Text style={styles.window}>Last 30 days · {rows.length} {rows.length === 1 ? 'entry' : 'entries'}</Text>
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            Nothing here yet. Play something and this page fills in.
          </Text>
        }
        renderItem={({ item, index }) => (
          <TouchableOpacity
            style={styles.row}
            activeOpacity={0.75}
            onPress={() => playRow(item)}
            accessibilityRole="button"
            accessibilityLabel={`Play ${item.title}. ${item.plays} plays`}
          >
            <Text style={styles.rank}>{index + 1}</Text>
            <MusicArtwork
              uri={item.artworkUri}
              style={[styles.art, section === 'artists' && styles.artRound]}
              iconSize={20}
            />
            <View style={styles.copy}>
              <Text style={styles.rowTitle} numberOfLines={1} ellipsizeMode="tail">{item.title}</Text>
              <Text style={styles.rowSub} numberOfLines={1} ellipsizeMode="tail">
                {item.subtitle ?? `${item.plays} ${item.plays === 1 ? 'play' : 'plays'}`}
              </Text>
            </View>
            <Play size={16} color={THEME.text.secondary} />
          </TouchableOpacity>
        )}
      />

      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        onPlayPause={togglePlayPause}
        onNext={next}
        onPress={() => navigation.navigate('NowPlaying' as never)}
        tabBarHeight={72}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SIZES.md, paddingBottom: SIZES.sm,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { ...TYPE.section, color: THEME.text.primary, fontFamily: FONTS.medium },
  content: { paddingHorizontal: SIZES.md },
  title: { ...TYPE.title, color: THEME.text.primary, marginTop: SIZES.sm },
  blurb: { ...TYPE.body, color: THEME.text.secondary, marginTop: 6, lineHeight: 20 },
  window: { ...TYPE.caption, color: THEME.text.secondary, marginTop: SIZES.sm, marginBottom: SIZES.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingVertical: SIZES.sm, minHeight: 64 },
  rank: { ...TYPE.caption, color: THEME.text.secondary, width: 18, textAlign: 'center' },
  art: { width: 48, height: 48, borderRadius: 10 },
  artRound: { borderRadius: 24 },
  copy: { flex: 1, minWidth: 0 },
  rowTitle: { ...TYPE.body, color: THEME.text.primary },
  rowSub: { ...TYPE.caption, color: THEME.text.secondary, marginTop: 2 },
  empty: { ...TYPE.body, color: THEME.text.secondary, marginTop: SIZES.lg, lineHeight: 20 },
});
