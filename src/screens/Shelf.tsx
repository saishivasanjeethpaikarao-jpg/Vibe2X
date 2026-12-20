import React, { useMemo } from 'react';
import { FlatList, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { MiniPlayer } from '../components/player/MiniPlayer';
import { StatusBarScrim } from '../components/common/StatusBarScrim';
import { PressableScale } from '../components/liquid/PressableScale';
import { usePlayer } from '../hooks/usePlayer';
import { THEME, SIZES, FONTS, TYPE } from '../constants/theme';
import { Track } from '../core/types';

type ShelfRoute = RouteProp<{ Shelf: { title: string; cards: Track[] } }, 'Shelf'>;

/**
 * One shelf, full width.
 *
 * "Show all" opens the cards the shelf already holds, so no shelf is a dead
 * end and nothing is fetched twice. The grid is two-up because the cards are
 * the same cover-first cards Home shows, just at a size that suits a page.
 */
export default function ShelfScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const route = useRoute<ShelfRoute>();
  const title = route.params?.title ?? 'Shelf';
  const cards = useMemo(() => route.params?.cards ?? [], [route.params]);
  const { playTrack, currentTrack, isPlaying, togglePlayPause, next } = usePlayer();
  const { width } = useWindowDimensions();
  const cardWidth = Math.floor((width - SIZES.md * 2 - (SIZES.sm + 4)) / 2);
  const contentBottom = insets.bottom + 72 + SIZES.xl;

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
        <Text style={styles.topBarTitle} numberOfLines={1}>{title}</Text>
        <View style={styles.iconButton} />
      </View>

      <FlatList
        data={cards}
        keyExtractor={(track) => track.id}
        initialNumToRender={12}
        maxToRenderPerBatch={10}
        windowSize={7}
        numColumns={2}
        columnWrapperStyle={styles.column}
        contentContainerStyle={[styles.content, { paddingBottom: contentBottom }]}
        ListHeaderComponent={
          <Text style={styles.blurb}>
            {cards.length} {cards.length === 1 ? 'song' : 'songs'} from this shelf
          </Text>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>This shelf is empty right now. Play something and it fills in.</Text>
        }
        renderItem={({ item }) => (
          <PressableScale
            style={{ width: cardWidth }}
            contentStyle={{ width: cardWidth }}
            accessibilityRole="button"
            accessibilityLabel={`Play ${item.title} by ${item.artist.name}`}
            onPress={() => playTrack(item, { tracks: cards, label: title })}
          >
            <MusicArtwork uri={item.albumImageUrl} style={{ width: cardWidth, height: cardWidth, borderRadius: 14 }} label={item.title} iconSize={28} />
            <Text style={styles.kind} numberOfLines={1}>Song</Text>
            <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
            <Text style={styles.sub} numberOfLines={1}>{item.artist.name}</Text>
          </PressableScale>
        )}
      />

      <MiniPlayer
        track={currentTrack}
        isPlaying={isPlaying}
        onPlayPause={togglePlayPause}
        onNext={next}
        onPress={() => navigation.navigate('NowPlaying' as never)}
        tabBarHeight={0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.sm,
    backgroundColor: THEME.background.primary,
    zIndex: 20,
  },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topBarTitle: { ...TYPE.section, flex: 1, fontFamily: FONTS.medium, color: THEME.text.primary, textAlign: 'center' },
  content: { paddingHorizontal: SIZES.md },
  column: { gap: SIZES.sm + 4, marginBottom: SIZES.md },
  blurb: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 13, marginBottom: SIZES.md },
  empty: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 14, lineHeight: 20 },
  kind: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 11, marginTop: SIZES.sm },
  title: { color: THEME.text.primary, fontFamily: FONTS.medium, fontSize: 14, lineHeight: 18, marginTop: 2 },
  sub: { color: THEME.text.secondary, fontFamily: FONTS.regular, fontSize: 12, marginTop: 2 },
});
