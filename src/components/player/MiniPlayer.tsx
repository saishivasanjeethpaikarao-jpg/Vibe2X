import React, { useState } from 'react';
import { StyleSheet, Text, View, Image, TouchableOpacity, ActivityIndicator, Platform } from 'react-native';
import { Play, Pause, MonitorSpeaker, SkipForward, RotateCw } from 'lucide-react-native';
import { Track } from '../../core/types';
import { usePlayer, useProgress } from '../../hooks/usePlayer';
import { PlaybackSourceSheet } from './PlaybackSourceSheet';
import { COLORS, SIZES, FONTS, THEME } from '../../constants/theme';
import { MusicArtwork } from '../common/MusicArtwork';
import { TrackMark } from '../brand/TrackMark';
import { GlassSurface } from '../liquid/GlassSurface';
import { ArtworkBackdrop } from './ArtworkBackdrop';
import { useArtworkTint } from '../../hooks/useArtworkTint';
import { PressableScale } from '../liquid/PressableScale';

interface MiniPlayerProps {
  track: Track | null;
  isPlaying: boolean;
  onPress: () => void;
  onPlayPause: () => void;
  onNext?: () => void;
  tabBarHeight?: number;
}

/**
 * Only this subtree subscribes to playback position.
 *
 * useProgress fires ~4x a second. Reading it in MiniPlayer itself re-rendered
 * the artwork and both Text nodes on every tick; isolating it here keeps the
 * bar live while the rest of the bar stays still.
 */
const MiniPlayerProgress: React.FC = React.memo(() => {
  const { position, duration } = useProgress();

  const progressPercent =
    duration > 0 ? Math.min(100, Math.max(0, (position / duration) * 100)) : 0;

  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
    </View>
  );
});
MiniPlayerProgress.displayName = 'MiniPlayerProgress';

/** Height of the floating bar itself, so screens can clear it exactly. */
export const MINI_PLAYER_HEIGHT = 74;

export const MiniPlayer: React.FC<MiniPlayerProps> = ({ 
  track, 
  isPlaying, 
  onPress, 
  onPlayPause,
  onNext,
  tabBarHeight = Platform.OS === 'ios' ? 88 : 72,
}) => {
  const [showSource, setShowSource] = useState(false);
  const { pendingTrack, transitionState, transitionFeedback, retry, connectionNotice } = usePlayer();
  const showingPending = Boolean(pendingTrack && transitionFeedback !== 'hidden');
  const displayedTrack = showingPending ? pendingTrack : track;
  const bufferingCurrent = !pendingTrack && transitionState === 'buffering' && transitionFeedback !== 'hidden';
  const preparing = (showingPending && transitionFeedback !== 'failed') || bufferingCurrent;
  const failed = showingPending && transitionFeedback === 'failed';
  const transitioning = transitionState === 'resolving' || transitionState === 'preparing' || transitionState === 'buffering';
  const tint = useArtworkTint(displayedTrack?.albumImageUrl);
  const hasArt = Boolean(displayedTrack?.albumImageUrl);
  const stateLabel = connectionNotice
    ? 'Connection problem · tap play to try again'
    : transitionFeedback === 'long'
      ? 'Taking a little longer…'
      : transitionFeedback === 'preparing'
        ? 'Getting your next vibe…'
        : 'Paused';

  if (!displayedTrack) return null;

  return (
    <>
    <View
      style={[
        styles.positionContainer, 
        { bottom: tabBarHeight }
      ]}
    >
      <GlassSurface strength="strong" style={[styles.container, hasArt && styles.containerTinted]}>
        {/* The bar takes its colour from the cover, blurred and dimmed enough
            that the title and the controls keep their contrast. No cover, no
            tint: the dark bar is the fallback, not a placeholder colour. */}
        {hasArt && (
          <View style={styles.tint} pointerEvents="none">
            <ArtworkBackdrop uri={displayedTrack.albumImageUrl} fallbackColor={tint} scrim="even" />
          </View>
        )}
        <View style={styles.content}>
          <PressableScale
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`Open Now Playing for ${displayedTrack.title} by ${displayedTrack.artist.name}${preparing ? ', preparing' : ''}`}
            style={styles.openPlayerButton}
            contentStyle={styles.openPlayerContent}
          >
            <View>
              <MusicArtwork uri={displayedTrack.albumImageUrl} style={styles.image} iconSize={17} label={displayedTrack.title} />
              <View style={styles.inlineMark}><TrackMark trackId={displayedTrack.id} /></View>
            </View>
            <View style={styles.infoContainer}>
              <Text style={styles.title} numberOfLines={1}>{displayedTrack.title}</Text>
              <Text style={styles.artist} numberOfLines={1} accessibilityLiveRegion="polite">
                {preparing || failed ? stateLabel : displayedTrack.artist.name}
              </Text>
            </View>
          </PressableScale>

          <View style={styles.controls}>
            <TouchableOpacity
              style={styles.iconButton}
              accessibilityRole="button"
              accessibilityLabel="Playback source"
              onPress={() => setShowSource(true)}
            >
               <MonitorSpeaker color={COLORS.text.secondary} size={20} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.playButton}
              accessibilityRole="button"
              accessibilityLabel={failed ? 'Retry song' : transitioning ? 'Preparing song' : isPlaying ? 'Pause' : 'Play'}
              accessibilityState={{ disabled: transitioning, busy: preparing }}
              disabled={transitioning}
              onPress={failed ? retry : onPlayPause}
            >
              {preparing ? (
                <ActivityIndicator size="small" color={COLORS.text.primary} />
              ) : failed ? (
                <RotateCw color={COLORS.text.primary} size={22} />
              ) : isPlaying ? (
                <Pause color={COLORS.text.primary} size={24} fill={COLORS.text.primary} />
              ) : (
                <Play color={COLORS.text.primary} size={24} fill={COLORS.text.primary} />
              )}
            </TouchableOpacity>
            {onNext && (
              <TouchableOpacity
                style={styles.iconButton}
                accessibilityRole="button"
                accessibilityLabel={failed ? 'Skip song' : 'Next track'}
                onPress={onNext}
              >
                <SkipForward color={COLORS.text.primary} size={20} fill={COLORS.text.primary} />
              </TouchableOpacity>
            )}
          </View>
        </View>
        
        {/* Progress Bar */}
        {!showingPending && <MiniPlayerProgress />}
      </GlassSurface>
      <View pointerEvents="none" style={styles.separation} />
    </View>
    <PlaybackSourceSheet visible={showSource} onClose={() => setShowSource(false)} />
    </>
  );
};

const styles = StyleSheet.create({
  positionContainer: {
    position: 'absolute',
    left: 10,
    right: 10,
    zIndex: 100,
  },
  separation: { height: SIZES.miniPlayerGap, backgroundColor: THEME.background.primary, marginHorizontal: -10 },
  container: {
    borderRadius: SIZES.radius.md,
    overflow: 'hidden',
    backgroundColor: THEME.background.elevated,
  },
  containerTinted: { backgroundColor: 'rgba(8,8,12,0.46)' },
  tint: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.78 },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 58,
    padding: 8,
  },
  openPlayerButton: {
    flex: 1,
  },
  openPlayerContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inlineMark: { position: 'absolute', right: -3, bottom: -3, transform: [{ scale: 0.73 }] },
  image: {
    width: 40,
    height: 40,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.surfaceLight,
  },
  infoContainer: {
    flex: 1,
    marginLeft: SIZES.sm,
    justifyContent: 'center',
  },
  title: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.text.primary,
  },
  artist: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: COLORS.text.secondary,
    marginTop: 2,
  },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconButton: {
    minWidth: SIZES.touchTarget,
    minHeight: SIZES.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButton: {
    width: SIZES.touchTarget,
    height: SIZES.touchTarget,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SIZES.touchTarget / 2,
    backgroundColor: THEME.surface.interactive,
    marginLeft: SIZES.xs,
  },
  progressTrack: {
    height: 2,
    backgroundColor: COLORS.player.progressTrack,
    width: '100%',
    position: 'absolute',
    bottom: 0,
  },
  progressFill: {
    height: '100%',
    backgroundColor: COLORS.player.progressFill,
  }
});
