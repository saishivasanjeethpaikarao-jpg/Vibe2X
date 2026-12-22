import React, { useCallback, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { MoreVertical } from 'lucide-react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Track } from '../../core/types';
import { COLORS, SIZES, FONTS, THEME } from '../../constants/theme';
import { useTheme } from '../../theme/ThemeProvider';
import { DownloadedCheck } from '../common/DownloadedCheck';
import { TrackMenuSheet } from './TrackMenuSheet';
import { MusicArtwork } from '../common/MusicArtwork';
import { QueueIcon } from '../brand/VibeGlyph';
import { PlayingBars } from './PlayingBars';
import { useSnackbar } from '../common/SnackbarContext';
import { addFromQueueSwipe } from './queueSwipe';

interface TrackRowProps {
  track: Track;
  /** Receives the row's track, so one stable callback can serve a whole list. */
  onPress: (track: Track) => void;
  isPlaying?: boolean;
  /** Shown while the row's target is being expanded or resolved. */
  isLoading?: boolean;
  /** Opens the song menu, which every list row has. */
  onAddToPlaylist?: (track: Track) => void;
  /** Only a playlist row passes this, and it is what puts Remove in the menu. */
  onRemoveFromPlaylist?: (track: Track) => void;
  onSwipeRight?: (track: Track) => boolean;
}

const TrackRowComponent: React.FC<TrackRowProps> = ({
  track,
  onPress,
  isPlaying,
  isLoading,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onSwipeRight,
}) => {
  const handlePress = useCallback(() => onPress(track), [onPress, track]);
  const [menuOpen, setMenuOpen] = useState(false);
  const handleMorePress = useCallback(() => setMenuOpen(true), []);
  const ReanimatedSwipeableRef = useRef<any>(null);
  const { show } = useSnackbar();
  const theme = useTheme();

  const renderLeftActions = () => (
    <View style={styles.swipeAction}>
      <QueueIcon color={COLORS.text.primary} size={24} />
    </View>
  );

  const onSwipeableOpen = (direction: 'left' | 'right') => {
    if (onSwipeRight && direction === 'right') {
      addFromQueueSwipe(direction, track, onSwipeRight, show);
      ReanimatedSwipeableRef.current?.close();
    }
  };

  const row = (
    <TouchableOpacity
      style={styles.container}
      activeOpacity={0.7}
      onPress={handlePress}
      onLongPress={handleMorePress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={`${track.title} by ${track.artist.name}`}
      accessibilityHint="Long press for song options"
      accessibilityState={{ selected: Boolean(isPlaying), busy: Boolean(isLoading) }}
    >
      <MusicArtwork uri={track.albumImageUrl} style={styles.image} iconSize={16} label={track.title} />
      {isPlaying && <View style={styles.equaliser}><PlayingBars color={theme.accent} /></View>}

      <View style={styles.infoContainer}>
        <View style={styles.titleRow}>
          <Text
            style={[styles.title, isPlaying && { color: theme.accent }]}
            numberOfLines={1}
          >
            {track.title}
          </Text>
          {/* Saved offline reads as a mark on the song, not as a second button
              in the row. Spotify keeps one trailing control per row; so do we. */}
          <DownloadedCheck trackId={track.id} size={13} compact />
        </View>
        {/* Information, not a control: the whole row plays, and the artist
            page lives in the menu. A second tap target here meant people
            tapped the artist name expecting the song and nothing played. */}
        <Text style={[styles.artist, isPlaying && styles.artistPlaying]} numberOfLines={1}>
          {track.artist.name}
        </Text>
      </View>

      {isLoading ? (
        <View style={styles.moreButton}>
          <ActivityIndicator size="small" color={COLORS.text.secondary} />
        </View>
      ) : (
        <TouchableOpacity
          style={styles.moreButton}
          onPress={handleMorePress}
          accessibilityRole="button"
          accessibilityLabel={`More options for ${track.title}`}
        >
          <MoreVertical color={COLORS.text.secondary} size={20} />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );

  // Mounted only while it is open. The sheet reads both the player and the
  // library, so a closed one on every row meant every visible row re-rendered
  // twice on every play press and every library change.
  const withMenu = (
    <>
      {row}
      {menuOpen && (
        <TrackMenuSheet
          track={track}
          visible
          onClose={() => setMenuOpen(false)}
          onAddToPlaylist={(item) => onAddToPlaylist?.(item)}
          onRemoveFromPlaylist={onRemoveFromPlaylist}
        />
      )}
    </>
  );

  return onSwipeRight ? (
    <ReanimatedSwipeable
      ref={ReanimatedSwipeableRef}
      renderLeftActions={renderLeftActions}
      onSwipeableOpen={onSwipeableOpen}
      overshootLeft={false}
    >
      {withMenu}
    </ReanimatedSwipeable>
  ) : (
    withMenu
  );
};

/**
 * Memoized: a track row only re-renders when its own props change.
 *
 * Lists re-render whenever playback state changes; without this every row in
 * a 50-row search result rebuilt its Image and Text nodes on each tap.
 */
export const TrackRow = React.memo(TrackRowComponent);

const styles = StyleSheet.create({
  swipeAction: {
    backgroundColor: THEME.surface.interactive,
    justifyContent: 'center',
    paddingHorizontal: SIZES.xl,
  },
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: SIZES.xs + 2,
    paddingHorizontal: SIZES.md,
  },
  image: {
    width: 44,
    height: 44,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.surfaceLight,
  },
  equaliser: { marginLeft: SIZES.xs },
  infoContainer: {
    flex: 1,
    marginLeft: SIZES.md,
    justifyContent: 'center',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  title: {
    flexShrink: 1,
    fontFamily: FONTS.medium,
    fontSize: 15,
    color: COLORS.text.primary,
  },
  artist: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: COLORS.text.secondary,
  },
  artistPlaying: { color: THEME.accent.action },
  moreButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  }
});
