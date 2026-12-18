import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { Flame, Play } from 'lucide-react-native';
import { MusicArtwork } from '../common/MusicArtwork';
import { THEME, SIZES, TYPE } from '../../constants/theme';
import { MusicPreferences } from '../../core/musicPreferences';
import { Track } from '../../core/types';
import { ListenEntry, listeningStats } from '../../features/insights/listeningStats';
import { buildSuggestions } from '../../features/insights/suggestions';

/**
 * The listening surface: what the app actually knows about this person's
 * listening, and suggestions that follow from it.
 *
 * One place, one set of numbers, with the window printed next to them so a
 * count means something. With no history it says so plainly instead of showing
 * zeroed cards that look broken.
 */
export function ListeningInsights({
  history,
  library,
  liked,
  preferences,
  currentTrack,
  onPlayTrack,
  onPlaySuggestions,
}: {
  history: ListenEntry[];
  library: Track[];
  liked: Track[];
  preferences?: MusicPreferences;
  currentTrack?: Track | null;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onPlaySuggestions: (track: Track, list: Track[]) => void;
}) {
  const { width } = useWindowDimensions();
  // Two columns rather than a carousel: nothing gets clipped at the edge, so no
  // title is ever cut mid-word.
  const cardWidth = Math.floor((width - SIZES.md * 2 - (SIZES.sm + 2)) / 2) - 1;
  const stats = useMemo(() => listeningStats(history), [history]);
  const suggestions = useMemo(
    () => buildSuggestions({ library, history, liked, preferences, current: currentTrack, limit: 6 }),
    [library, history, liked, preferences, currentTrack],
  );

  if (stats.totalPlays === 0) {
    return (
      <View style={styles.wrap}>
        <View style={styles.headerRow}>
          <Text style={styles.kicker}>YOUR LISTENING</Text>
        </View>
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Your listening starts here</Text>
          <Text style={styles.emptyBody}>
            Play something and this page fills in: your streak, what you play most, your top artists,
            and picks that follow from it.
          </Text>
        </View>
      </View>
    );
  }

  const topTracks = stats.topTracks.slice(0, 3);
  const topTracksList = topTracks.map((entry) => entry.track);

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.kicker}>YOUR LISTENING</Text>
        <Text style={styles.window}>Last {stats.windowDays} days</Text>
      </View>

      <View style={styles.streakCard}>
        <View style={styles.streakMain}>
          <View style={styles.streakNumberRow}>
            <Flame size={22} color={THEME.accent.action} />
            <Text style={styles.streakNumber}>{stats.currentStreak}</Text>
          </View>
          <Text style={styles.streakLabel}>
            {stats.currentStreak === 1 ? 'day streak' : 'day streak'}
          </Text>
        </View>
        <View style={styles.streakSide}>
          <View style={styles.sideStat}>
            <Text style={styles.sideValue}>{stats.bestStreak}</Text>
            <Text style={styles.sideLabel}>best streak</Text>
          </View>
          <View style={styles.sideDivider} />
          <View style={styles.sideStat}>
            <Text style={styles.sideValue}>{stats.daysListened}</Text>
            <Text style={styles.sideLabel}>{stats.daysListened === 1 ? 'day listened' : 'days listened'}</Text>
          </View>
        </View>
      </View>

      {stats.topArtists.length > 0 && (
        <>
          <Text style={styles.sectionLabel}>Top artists</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
            {stats.topArtists.map((artist) => (
              <View key={artist.name} style={styles.chip}>
                <Text style={styles.chipName} numberOfLines={1}>{artist.name}</Text>
                <Text style={styles.chipCount}>{artist.plays}</Text>
              </View>
            ))}
          </ScrollView>
        </>
      )}

      {topTracks.length > 0 && (
        <>
          <Text style={styles.sectionLabel}>Most played</Text>
          <View style={styles.playedCard}>
            {topTracks.map((entry, index) => (
              <TouchableOpacity
                key={entry.track.id}
                style={[styles.playedRow, index > 0 && styles.playedRowBorder]}
                onPress={() => onPlayTrack(entry.track, topTracksList)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${entry.track.title}, played ${entry.plays} times`}
                activeOpacity={0.7}
              >
                <Text style={styles.playedRank}>{index + 1}</Text>
                <MusicArtwork uri={entry.track.albumImageUrl} style={styles.playedArt} iconSize={16} />
                <View style={styles.playedCopy}>
                  <Text style={styles.playedTitle} numberOfLines={1}>{entry.track.title}</Text>
                  <Text style={styles.playedArtist} numberOfLines={1}>{entry.track.artist.name}</Text>
                </View>
                <Text style={styles.playedCount}>{entry.plays}×</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      {(stats.topLanguages.length > 0 || stats.topAlbums.length > 0) && (
        <>
          <Text style={styles.sectionLabel}>{stats.topLanguages.length > 0 ? 'Languages' : 'Albums'}</Text>
          <View style={styles.chipWrap}>
            {(stats.topLanguages.length > 0 ? stats.topLanguages : stats.topAlbums).map((entry) => (
              <View key={entry.name} style={styles.pill}>
                <Text style={styles.pillText} numberOfLines={1}>{entry.name}</Text>
                <Text style={styles.pillCount}>{entry.plays}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      {suggestions.suggestions.length > 0 && (
        <>
          <View style={styles.forYouHeader}>
            <Text style={styles.sectionLabel}>For you</Text>
            <Text style={styles.basis} numberOfLines={2}>{suggestions.basis}</Text>
          </View>
          <View style={styles.suggestionGrid}>
            {suggestions.suggestions.map((suggestion) => (
              <TouchableOpacity
                key={suggestion.track.id}
                style={[styles.suggestionCard, { width: cardWidth }]}
                activeOpacity={0.75}
                onPress={() => onPlaySuggestions(
                  suggestion.track,
                  suggestions.suggestions.map((entry) => entry.track),
                )}
                accessibilityRole="button"
                accessibilityLabel={`Play ${suggestion.track.title}. ${suggestion.reason}`}
              >
                <View>
                  <MusicArtwork uri={suggestion.track.albumImageUrl} style={[styles.suggestionArt, { width: cardWidth, height: cardWidth }]} iconSize={28} />
                  <View style={styles.suggestionPlay}><Play size={14} color={THEME.text.inverse} fill={THEME.text.inverse} /></View>
                </View>
                <Text style={styles.suggestionTitle} numberOfLines={1} ellipsizeMode="tail">{suggestion.track.title}</Text>
                <Text style={styles.suggestionReason} numberOfLines={1} ellipsizeMode="tail">{suggestion.reason}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: SIZES.sm },
  headerRow: {
    flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between',
    paddingHorizontal: SIZES.md, paddingTop: SIZES.sm,
  },
  kicker: { ...TYPE.caption, letterSpacing: 1.6, color: THEME.text.secondary },
  window: { ...TYPE.caption, color: THEME.text.secondary },
  streakCard: {
    marginTop: SIZES.sm, marginHorizontal: SIZES.md, padding: SIZES.md, borderRadius: 18,
    backgroundColor: THEME.background.elevated, borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass, flexDirection: 'row', alignItems: 'center',
  },
  streakMain: { flex: 1 },
  streakNumberRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  streakNumber: { ...TYPE.title, fontSize: 40, lineHeight: 44, color: THEME.text.primary },
  streakLabel: { ...TYPE.caption, color: THEME.text.secondary, marginTop: 2 },
  streakSide: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md },
  sideStat: { alignItems: 'flex-start' },
  sideValue: { ...TYPE.section, color: THEME.text.primary },
  sideLabel: { ...TYPE.caption, color: THEME.text.secondary },
  sideDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: THEME.border.glass },
  sectionLabel: {
    ...TYPE.caption, letterSpacing: 1.4, color: THEME.text.secondary,
    paddingHorizontal: SIZES.md, paddingTop: SIZES.lg, paddingBottom: SIZES.sm,
  },
  chipRow: { paddingHorizontal: SIZES.md, gap: SIZES.sm },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, height: 36,
    borderRadius: 18, backgroundColor: THEME.surface.raised, maxWidth: 220,
  },
  chipName: { ...TYPE.body, color: THEME.text.primary },
  chipCount: { ...TYPE.caption, color: THEME.text.secondary },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm, paddingHorizontal: SIZES.md },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 32,
    borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass,
  },
  pillText: { ...TYPE.caption, color: THEME.text.primary, maxWidth: 150 },
  pillCount: { ...TYPE.caption, color: THEME.text.secondary },
  playedCard: {
    marginHorizontal: SIZES.md, borderRadius: 18, backgroundColor: THEME.background.elevated,
    borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass, overflow: 'hidden',
  },
  playedRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, padding: SIZES.sm + 2 },
  playedRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.border.glass },
  playedRank: { ...TYPE.caption, color: THEME.text.secondary, width: 14, textAlign: 'center' },
  playedArt: { width: 40, height: 40, borderRadius: 8 },
  playedCopy: { flex: 1, minWidth: 0 },
  playedTitle: { ...TYPE.body, color: THEME.text.primary },
  playedArtist: { ...TYPE.caption, color: THEME.text.secondary },
  playedCount: { ...TYPE.caption, color: THEME.text.secondary },
  forYouHeader: { paddingRight: SIZES.md },
  basis: { ...TYPE.caption, color: THEME.text.secondary, paddingHorizontal: SIZES.md, marginTop: -SIZES.xs },
  suggestionGrid: {
    flexDirection: 'row', flexWrap: 'wrap', gap: SIZES.sm + 2,
    paddingHorizontal: SIZES.md, paddingTop: SIZES.sm,
  },
  suggestionCard: {},
  suggestionArt: { borderRadius: 14 },
  suggestionPlay: {
    position: 'absolute', right: 8, bottom: 8, width: 28, height: 28, borderRadius: 14,
    backgroundColor: THEME.accent.action, alignItems: 'center', justifyContent: 'center',
  },
  suggestionTitle: { ...TYPE.body, color: THEME.text.primary, marginTop: 8 },
  suggestionReason: { ...TYPE.caption, color: THEME.text.secondary, marginTop: 2 },
  emptyCard: {
    margin: SIZES.md, padding: SIZES.lg, borderRadius: 18,
    backgroundColor: THEME.background.elevated, borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  emptyTitle: { ...TYPE.section, color: THEME.text.primary },
  emptyBody: { ...TYPE.body, color: THEME.text.secondary, marginTop: 6, lineHeight: 20 },
});
