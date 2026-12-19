import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight, Flame, Play } from 'lucide-react-native';
import { MusicArtwork } from '../common/MusicArtwork';
import { useTheme } from '../../theme/ThemeProvider';
import { THEME, SIZES, TYPE } from '../../constants/theme';
import { MusicPreferences } from '../../core/musicPreferences';
import { Track } from '../../core/types';
import { ListenEntry, listeningStats } from '../../features/insights/listeningStats';
import { buildSuggestions } from '../../features/insights/suggestions';
import { HistorySectionId, historySectionRows } from '../../features/insights/historySections';

/**
 * The listening hub: a preview of each section, with the full list on its own
 * page. Stacked inline the sections fill the whole tab, so each one here is a
 * row of artwork that peeks past the edge and a See all that opens it.
 *
 * Every section is drawn with real artwork - an artist with the cover of their
 * most played song, a language with its most played song - so a stock glyph
 * never stands in for a picture.
 */
export function ListeningInsights({
  history,
  library,
  liked,
  preferences,
  currentTrack,
  onPlayTrack,
  onPlaySuggestions,
  onOpenSection,
}: {
  history: ListenEntry[];
  library: Track[];
  liked: Track[];
  preferences?: MusicPreferences;
  currentTrack?: Track | null;
  onPlayTrack: (track: Track, list: Track[]) => void;
  onPlaySuggestions: (track: Track, list: Track[]) => void;
  onOpenSection: (id: HistorySectionId) => void;
}) {
  const theme = useTheme();
  const stats = useMemo(() => listeningStats(history, Date.now(), undefined, 12), [history]);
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

  const artists = historySectionRows(history, stats, 'artists', 8);
  const albums = historySectionRows(history, stats, 'albums', 8);
  const languages = historySectionRows(history, stats, 'languages', 8);
  const tracks = historySectionRows(history, stats, 'tracks', 3);
  const tracksList = tracks.flatMap((row) => row.tracks);

  const SectionHead = ({ id, title }: { id: HistorySectionId; title: string }) => (
    <TouchableOpacity
      style={styles.sectionHead}
      onPress={() => onOpenSection(id)}
      accessibilityRole="button"
      accessibilityLabel={`See all ${title.toLowerCase()}`}
    >
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.seeAll}>
        <Text style={styles.seeAllText}>See all</Text>
        <ChevronRight size={15} color={THEME.text.secondary} />
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.wrap}>
      <View style={styles.headerRow}>
        <Text style={styles.kicker}>YOUR LISTENING</Text>
        <Text style={styles.window}>Last {stats.windowDays} days</Text>
      </View>

      <View style={styles.streakCard}>
        <View style={styles.streakMain}>
          <View style={styles.streakNumberRow}>
            <Flame size={22} color={theme.accent} />
            <Text style={styles.streakNumber}>{stats.currentStreak}</Text>
          </View>
          <Text style={styles.streakLabel}>day streak</Text>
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

      {artists.length > 0 && (
        <>
          <SectionHead id="artists" title="Top artists" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {artists.map((row) => (
              <TouchableOpacity
                key={row.key}
                style={styles.artistCard}
                activeOpacity={0.75}
                onPress={() => onPlayTrack(row.tracks[0], row.tracks)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${row.title}, ${row.plays} plays`}
              >
                <MusicArtwork uri={row.artworkUri} style={[styles.artistArt, styles.artistArtRound]} iconSize={24} label={row.title} />
                <Text style={styles.artistName} numberOfLines={1} ellipsizeMode="tail">{row.title}</Text>
                <Text style={styles.count}>{row.plays} plays</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}

      {tracks.length > 0 && (
        <>
          <SectionHead id="tracks" title="Most played" />
          <View style={styles.playedCard}>
            {tracks.map((row, index) => (
              <TouchableOpacity
                key={row.key}
                style={[styles.playedRow, index > 0 && styles.playedRowBorder]}
                onPress={() => onPlayTrack(row.tracks[0], tracksList)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${row.title}, played ${row.plays} times`}
                activeOpacity={0.7}
              >
                <Text style={styles.playedRank}>{index + 1}</Text>
                <MusicArtwork uri={row.artworkUri} style={styles.playedArt} iconSize={16} label={row.title} />
                <View style={styles.playedCopy}>
                  <Text style={styles.playedTitle} numberOfLines={1}>{row.title}</Text>
                  <Text style={styles.playedArtist} numberOfLines={1}>{row.subtitle}</Text>
                </View>
                <Text style={styles.playedCount}>{row.plays}×</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      {albums.length > 0 && (
        <>
          <SectionHead id="albums" title="Albums" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {albums.map((row) => (
              <TouchableOpacity
                key={row.key}
                style={styles.tile}
                activeOpacity={0.75}
                onPress={() => onPlayTrack(row.tracks[0], row.tracks)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${row.title}, ${row.plays} plays`}
              >
                <MusicArtwork uri={row.artworkUri} style={styles.tileArt} iconSize={22} label={row.title} />
                <Text style={styles.tileTitle} numberOfLines={1} ellipsizeMode="tail">{row.title}</Text>
                <Text style={styles.count}>{row.plays} plays</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}

      {languages.length > 0 && (
        <>
          <SectionHead id="languages" title="Languages" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {languages.map((row) => (
              <TouchableOpacity
                key={row.key}
                style={styles.tile}
                activeOpacity={0.75}
                onPress={() => onPlayTrack(row.tracks[0], row.tracks)}
                accessibilityRole="button"
                accessibilityLabel={`Play ${row.title}, ${row.plays} plays`}
              >
                <MusicArtwork uri={row.artworkUri} style={styles.tileArt} iconSize={22} label={row.title} />
                <Text style={styles.tileTitle} numberOfLines={1} ellipsizeMode="tail">{row.title}</Text>
                <Text style={styles.count}>{row.plays} plays</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </>
      )}

      {suggestions.suggestions.length > 0 && (
        <>
          <SectionHead id="for-you" title="For you" />
          <Text style={styles.basis} numberOfLines={2}>{suggestions.basis}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
            {suggestions.suggestions.map((suggestion) => (
              <TouchableOpacity
                key={suggestion.track.id}
                style={styles.suggestionCard}
                activeOpacity={0.75}
                onPress={() => onPlaySuggestions(
                  suggestion.track,
                  suggestions.suggestions.map((entry) => entry.track),
                )}
                accessibilityRole="button"
                accessibilityLabel={`Play ${suggestion.track.title}. ${suggestion.reason}`}
              >
                <View>
                  <MusicArtwork uri={suggestion.track.albumImageUrl} style={styles.suggestionArt} iconSize={26} label={suggestion.track.title} />
                  <View style={[styles.suggestionPlay, { backgroundColor: theme.accent }]}><Play size={13} color={THEME.text.inverse} fill={THEME.text.inverse} /></View>
                </View>
                <Text style={styles.suggestionTitle} numberOfLines={1} ellipsizeMode="tail">{suggestion.track.title}</Text>
                <Text style={styles.suggestionReason} numberOfLines={1} ellipsizeMode="tail">{suggestion.reason}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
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
  sectionHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: SIZES.md, paddingTop: SIZES.lg, paddingBottom: SIZES.sm, minHeight: 48,
  },
  sectionTitle: { ...TYPE.section, color: THEME.text.primary },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  seeAllText: { ...TYPE.caption, color: THEME.text.secondary },
  row: { paddingHorizontal: SIZES.md, gap: SIZES.sm + 2, paddingRight: SIZES.xl },
  artistCard: { width: 80, alignItems: 'center' },
  artistArt: { width: 76, height: 76 },
  artistArtRound: { borderRadius: 38 },
  artistName: { ...TYPE.caption, color: THEME.text.primary, marginTop: 6, textAlign: 'center' },
  count: { ...TYPE.caption, color: THEME.text.secondary, marginTop: 1 },
  tile: { width: 112 },
  tileArt: { width: 112, height: 112, borderRadius: 12 },
  tileTitle: { ...TYPE.body, color: THEME.text.primary, marginTop: 6, fontSize: 13 },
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
  basis: { ...TYPE.caption, color: THEME.text.secondary, paddingHorizontal: SIZES.md, marginTop: -SIZES.xs, marginBottom: SIZES.xs },
  suggestionCard: { width: 132 },
  suggestionArt: { width: 132, height: 132, borderRadius: 14 },
  suggestionPlay: {
    position: 'absolute', right: 8, bottom: 8, width: 26, height: 26, borderRadius: 13,
    backgroundColor: THEME.accent.action, alignItems: 'center', justifyContent: 'center',
  },
  suggestionTitle: { ...TYPE.body, color: THEME.text.primary, marginTop: 8, fontSize: 13 },
  suggestionReason: { ...TYPE.caption, color: THEME.text.secondary, marginTop: 2 },
  emptyCard: {
    margin: SIZES.md, padding: SIZES.lg, borderRadius: 18,
    backgroundColor: THEME.background.elevated, borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  emptyTitle: { ...TYPE.section, color: THEME.text.primary },
  emptyBody: { ...TYPE.body, color: THEME.text.secondary, marginTop: 6, lineHeight: 20 },
});
