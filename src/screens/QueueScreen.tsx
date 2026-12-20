import React, { useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronDown, Music, Search, ListPlus, Sparkles, GripVertical, MoreVertical, Pause, Play, Plus, SkipForward } from 'lucide-react-native';
import { COLORS, SIZES, FONTS, THEME } from '../constants/theme';
import { Track } from '../core/types';
import { usePlayer } from '../hooks/usePlayer';
import { useLibrary } from '../hooks/useLibrary';
import { useNavigation } from '@react-navigation/native';
import DraggableFlatList, { RenderItemParams } from 'react-native-draggable-flatlist';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { TrackMark } from '../components/brand/TrackMark';
import { LiquidSheet } from '../components/liquid/LiquidSheet';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { ArtworkBackdrop } from '../components/player/ArtworkBackdrop';
import { useSnackbar } from '../components/common/SnackbarContext';
import { offlineMediaService } from '../offline/runtime';
import { formatDateLong } from '../core/dateFormat';
import { buildSuggestions } from '../features/insights/suggestions';
import { useTheme } from '../theme/ThemeProvider';
import { upcomingDropTarget, QueueDragItem } from './queueDrag';

type QueueItem = QueueDragItem;

export default function QueueScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { createPlaylist, settings, liked, playlists, history } = useLibrary();
  const { show } = useSnackbar();
  const [selectedUpcoming, setSelectedUpcoming] = useState<Track | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragging, setDragging] = useState(false);
  const frozenDragData = useRef<QueueItem[] | null>(null);
  const {
    currentTrack,
    isPlaying,
    togglePlayPause,
    next,
    playTrack,
    upcomingEntries,
    queueContext,
    jumpTo,
    removeUpcoming,
    playNext,
    clearQueue,
    addToQueue,
    moveUpcoming,
    isPreparingAuto,
    queueFillNotice,
    pendingTrack,
    transitionFeedback,
  } = usePlayer();

  const queueData = useMemo(() => {
    return upcomingEntries.map((entry, index): QueueItem => ({
      ...entry,
      id: `track-${entry.track.id}`,
      sectionTitle: index > 0 && upcomingEntries[index - 1].origin === entry.origin ? undefined
        : entry.origin === 'manual' ? 'Up next'
          : entry.origin === 'context' ? (queueContext ? `Playing next from ${queueContext}` : 'Playing next')
            : 'Smart Continue',
    }));
  }, [upcomingEntries, queueContext]);
  const visibleQueueData = dragging ? frozenDragData.current ?? queueData : queueData;

  /** Picks that follow from listening history, offered when the queue runs short. */
  const library = useMemo(() => {
    const byId = new Map<string, Track>();
    for (const track of liked) byId.set(track.id, track);
    for (const playlist of playlists) for (const track of playlist.tracks) byId.set(track.id, track);
    return [...byId.values()];
  }, [liked, playlists]);

  const queuedIds = useMemo(
    () => new Set([...(currentTrack ? [currentTrack.id] : []), ...upcomingEntries.map((entry) => entry.track.id)]),
    [currentTrack, upcomingEntries],
  );

  const suggestions = useMemo(
    () => buildSuggestions({
      library,
      history,
      liked,
      preferences: settings.musicPreferences,
      current: currentTrack,
      excludeIds: queuedIds,
      limit: 4,
    }),
    [library, history, liked, settings.musicPreferences, currentTrack, queuedIds],
  );
  const manualCount = upcomingEntries.filter((entry) => entry.origin === 'manual').length;
  const autoCount = upcomingEntries.filter((entry) => entry.origin === 'smartContinue').length;

  const removeQueued = (track: Track) => {
    if (removeUpcoming(track.id)) show('Removed from queue');
    setSelectedUpcoming(null);
  };

  const renderRightActions = (item: Track) => {
    return (
      <TouchableOpacity
        style={styles.deleteAction}
        onPress={() => removeQueued(item)}
        accessibilityRole="button"
        accessibilityLabel={`Remove ${item.title} from queue`}
      >
        <Text style={styles.deleteActionText}>Remove</Text>
      </TouchableOpacity>
    );
  };

  const renderUpcomingTrack = ({ item, drag, isActive }: RenderItemParams<QueueItem>) => {
    const { track, origin, sectionTitle } = item;
    const isAuto = origin === 'smartContinue';
    const index = (visibleQueueData ?? queueData).findIndex((entry) => entry.id === item.id);
    const reorderActions = [
      ...(index > 0 ? [{ name: 'moveUp' as const, label: 'Move earlier' }] : []),
      ...(index < queueData.length - 1 ? [{ name: 'moveDown' as const, label: 'Move later' }] : []),
    ];

    const row = (
      <View style={[styles.dragCell, isActive && styles.trackRowActive]}>
        {sectionTitle && <View style={styles.sectionHeaderRow}>
          <Text style={styles.sectionLabel}>{sectionTitle}</Text>
          {isAuto && <Sparkles size={14} color={COLORS.accent.violet} style={styles.sectionIcon} />}
        </View>}
      <View style={[
        styles.trackRow,
        isAuto && styles.trackRowAuto,
      ]}>
        <TouchableOpacity
          style={styles.trackRowMain}
          activeOpacity={0.7}
          onPress={() => jumpTo(track.id)}
          disabled={settings.offlineMode && !offlineMediaService.isAvailable(track)}
          accessibilityRole="button"
          accessibilityLabel={`Play ${track.title} by ${track.artist.name}`}
          accessibilityState={{ disabled: settings.offlineMode && !offlineMediaService.isAvailable(track) }}
        >
          <MusicArtwork uri={track.albumImageUrl} style={styles.trackThumb} iconSize={18} />
          <View style={styles.trackInfo}>
            <Text style={styles.trackTitle} numberOfLines={1}>{track.title}</Text>
            <Text style={styles.trackArtist} numberOfLines={1}>{settings.offlineMode && !offlineMediaService.isAvailable(track) ? `${track.artist.name} • Streaming only` : track.artist.name}</Text>
          </View>
          <TrackMark trackId={track.id} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.dragHandle}
          onLongPress={drag}
          delayLongPress={180}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Reorder ${track.title}`}
          accessibilityHint="Long press and drag, or use accessibility actions"
          accessibilityActions={reorderActions}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'moveUp') moveUpcoming(track.id, index - 1);
            if (event.nativeEvent.actionName === 'moveDown') moveUpcoming(track.id, index + 1);
          }}
        >
          <GripVertical color={COLORS.text.muted} size={20} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.dragHandle}
          onPress={() => setSelectedUpcoming(track)}
          accessibilityRole="button"
          accessibilityLabel={`Queue actions for ${track.title}`}
        >
          <MoreVertical color={COLORS.text.secondary} size={20} />
        </TouchableOpacity>
      </View>
      </View>
    );

    return (
      <ReanimatedSwipeable
        renderRightActions={() => renderRightActions(track)}
        overshootRight={false}
        rightThreshold={64}
        enabled={!isActive}
      >
        {row}
      </ReanimatedSwipeable>
    );
  };

  const suggestionsFooter = queueContext !== 'Downloads' && suggestions.suggestions.length > 0 && upcomingEntries.length < 3 ? (
    <View style={styles.suggestWrap}>
      <View style={styles.suggestHeaderRow}>
        <Sparkles size={14} color={COLORS.accent.violet} />
        <Text style={styles.suggestTitle}>Keep it going</Text>
      </View>
      <Text style={styles.suggestBasis}>{suggestions.basis}</Text>
      {suggestions.suggestions.map((suggestion) => (
        <View key={suggestion.track.id} style={styles.suggestRow}>
          <TouchableOpacity
            style={styles.suggestMain}
            activeOpacity={0.7}
            onPress={() => playTrack(suggestion.track, {
              tracks: suggestions.suggestions.map((item) => item.track),
              label: 'Keep it going',
            })}
            accessibilityRole="button"
            accessibilityLabel={`Play ${suggestion.track.title} and the rest of Keep it going`}
          >
            <MusicArtwork uri={suggestion.track.albumImageUrl} style={styles.suggestArt} iconSize={16} />
            <View style={styles.suggestCopy}>
              <Text style={styles.suggestTrack} numberOfLines={1}>{suggestion.track.title}</Text>
              <Text style={styles.suggestReason} numberOfLines={1}>{suggestion.reason}</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.suggestAdd}
            onPress={() => { addToQueue(suggestion.track); show(`Added ${suggestion.track.title}`); }}
            accessibilityRole="button"
            accessibilityLabel={`Add ${suggestion.track.title} to queue`}
          >
            <Plus size={18} color={COLORS.text.primary} />
          </TouchableOpacity>
        </View>
      ))}
    </View>
  ) : null;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ArtworkBackdrop uri={currentTrack?.albumImageUrl} scrim="queue" />
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={() => navigation.goBack()}
        accessibilityRole="button"
        accessibilityLabel="Dismiss queue backdrop"
      />

      <View style={styles.content}>
        <View style={styles.sheetHandle} />
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.headerIcon}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Close queue"
          >
            <ChevronDown color={COLORS.text.primary} size={28} />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Text style={styles.headerSub}>PLAYING FROM</Text>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {queueContext || 'Vibe2X'}
            </Text>
          </View>
          {upcomingEntries.length > 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TouchableOpacity
                style={styles.headerIcon}
                onPress={() => {
                  if (currentTrack) {
                    createPlaylist(`Queue • ${formatDateLong(Date.now())}`, [currentTrack, ...upcomingEntries.map((entry) => entry.track)]);
                  }
                }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Save queue as playlist"
              >
                <ListPlus color={COLORS.text.secondary} size={20} />
              </TouchableOpacity>

            </View>
          ) : (
            <View style={styles.headerIcon} />
          )}
        </View>

        <View style={styles.countsRow}>
          <Text style={styles.countsText}>
            {upcomingEntries.length === 0
              ? 'Nothing queued'
              : `${upcomingEntries.length} up next${manualCount > 0 ? ` · ${manualCount} from you` : ''}${autoCount > 0 ? ` · ${autoCount} from Smart Continue` : ''}`}
          </Text>
          {manualCount > 0 && (
            <TouchableOpacity
              onPress={() => setConfirmClear(true)}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel="Clear Up Next"
            >
              <Text style={styles.clearLink}>Clear Up Next</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Now Playing */}
        {currentTrack && (
          <View style={styles.nowPlayingCard}>
            <Text style={styles.sectionLabel}>Now playing</Text>
            <View style={styles.nowPlayingRow}>
              <MusicArtwork uri={currentTrack.albumImageUrl} style={styles.nowPlayingThumb} iconSize={20} />
              <View style={styles.nowPlayingInfo}>
                <Text style={styles.nowPlayingTitle} numberOfLines={1}>
                  {currentTrack.title}
                </Text>
                <Text style={styles.nowPlayingArtist} numberOfLines={1}>
                  {currentTrack.artist.name}
                </Text>
              </View>
              <View style={styles.heroControls}>
                <TouchableOpacity
                  style={[styles.heroButton, { backgroundColor: theme.accent }]}
                  onPress={togglePlayPause}
                  accessibilityRole="button"
                  accessibilityLabel={isPlaying ? 'Pause' : 'Play'}
                >
                  {isPlaying
                    ? <Pause size={20} color={THEME.text.inverse} fill={THEME.text.inverse} />
                    : <Play size={20} color={THEME.text.inverse} fill={THEME.text.inverse} />}
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.heroGhost}
                  onPress={next}
                  accessibilityRole="button"
                  accessibilityLabel="Next track"
                >
                  <SkipForward size={20} color={COLORS.text.primary} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {pendingTrack && transitionFeedback !== 'hidden' && pendingTrack.id !== currentTrack?.id && (
          <Text style={styles.sectionLabel} accessibilityLiveRegion="polite">
            {transitionFeedback === 'failed'
              ? `Couldn't play ${pendingTrack.title}`
              : transitionFeedback === 'long'
                ? `Taking a little longer with ${pendingTrack.title}…`
                : `Preparing ${pendingTrack.title}…`}
          </Text>
        )}
        {isPreparingAuto && autoCount === 0 && (
          <Text style={styles.sectionLabel}>Preparing Smart Continue…</Text>
        )}
        {!isPreparingAuto && autoCount === 0 && !!queueFillNotice && (
          <Text style={styles.sectionLabel}>{queueFillNotice}</Text>
        )}

        {upcomingEntries.length === 0 ? (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }}>
          <View style={styles.emptyState}>
            <Music color={COLORS.text.muted} size={48} />
            <Text style={styles.emptyTitle}>{isPreparingAuto ? 'Finding what plays next' : 'Your queue is empty'}</Text>
            <Text style={styles.emptySubtitle}>
              {isPreparingAuto
                ? 'Smart Continue is finding music from your current track.'
                : settings.autoplayRelated
                  ? 'Play or like a few songs and Smart Continue fills the queue from there.'
                  : 'Search for songs to add to your queue.'}
            </Text>
            <TouchableOpacity
              style={styles.emptyButton}
              onPress={() => {
                navigation.goBack();
                // Navigate to search tab after going back
                setTimeout(() => {
                  (navigation as any).navigate('Main', { screen: 'SearchTab' });
                }, 100);
              }}
            >
              <Search color={COLORS.background} size={16} />
              <Text style={styles.emptyButtonText}>Search</Text>
            </TouchableOpacity>
          </View>
          {suggestionsFooter}
          </ScrollView>
        ) : (
          <DraggableFlatList
            data={visibleQueueData ?? queueData}
            renderItem={renderUpcomingTrack}
            keyExtractor={(item) => item.id}
            initialNumToRender={12}
            maxToRenderPerBatch={10}
            windowSize={7}
            // The library wraps FlatList in its own View. Without sizing that
            // wrapper, the inner flex:1 list can measure to zero in this sheet.
            containerStyle={styles.list}
            style={styles.list}
            ListFooterComponent={suggestionsFooter}
            contentContainerStyle={{ paddingBottom: insets.bottom + SIZES.xxl }}
            showsVerticalScrollIndicator={false}
            activationDistance={12}
            onDragBegin={() => {
              frozenDragData.current = queueData;
              setDragging(true);
            }}
            onDragEnd={({ data: newData, from }) => {
              const target = upcomingDropTarget(frozenDragData.current ?? queueData, newData, from);
              frozenDragData.current = null;
              setDragging(false);
              if (target) moveUpcoming(target.trackId, target.toIndex);
            }}
          />
        )}
      </View>
      <LiquidSheet visible={confirmClear} onClose={() => setConfirmClear(false)} artUri={currentTrack?.albumImageUrl} accessibilityLabel="Clear Up Next">
        <Text style={styles.sheetTitle}>Clear Up Next?</Text>
        <Text style={styles.sheetBody}>
          {manualCount === 1 ? 'This removes the song you added.' : `This removes the ${manualCount} songs you added.`} The song playing now keeps playing.
        </Text>
        <TouchableOpacity style={styles.sheetAction} onPress={() => setConfirmClear(false)} accessibilityRole="button">
          <Text style={styles.sheetActionText}>Keep it</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.sheetAction, styles.sheetDestructive]}
          onPress={() => { clearQueue(); setConfirmClear(false); show('Up Next cleared'); }}
          accessibilityRole="button"
        >
          <Text style={styles.sheetActionText}>
            {manualCount === 1 ? 'Clear the song' : `Clear ${manualCount} songs`}
          </Text>
        </TouchableOpacity>
      </LiquidSheet>

      <LiquidSheet visible={selectedUpcoming !== null} onClose={() => setSelectedUpcoming(null)} artUri={currentTrack?.albumImageUrl} accessibilityLabel="Queue actions">
        <Text style={styles.sheetTitle} numberOfLines={1}>{selectedUpcoming?.title}</Text>
        {selectedUpcoming && <>
          <TouchableOpacity style={styles.sheetAction} onPress={() => { playNext(selectedUpcoming); setSelectedUpcoming(null); }} accessibilityRole="button"><Text style={styles.sheetActionText}>Play next</Text></TouchableOpacity>
          <TouchableOpacity style={styles.sheetAction} onPress={() => { moveUpcoming(selectedUpcoming.id, 0); setSelectedUpcoming(null); }} accessibilityRole="button"><Text style={styles.sheetActionText}>Move to top</Text></TouchableOpacity>
          <TouchableOpacity style={styles.sheetAction} onPress={() => removeQueued(selectedUpcoming)} accessibilityRole="button"><Text style={styles.sheetActionText}>Remove from queue</Text></TouchableOpacity>
        </>}
      </LiquidSheet>
    </View>
  );
}

const QUEUE_SUBTEXT = '#C9C9D4';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: THEME.background.primary,
  },
  content: {
    height: '92%',
    paddingHorizontal: SIZES.md,
    paddingTop: SIZES.sm,
    backgroundColor: 'rgba(13,14,21,0.34)',
    borderTopLeftRadius: SIZES.radius.lg,
    borderTopRightRadius: SIZES.radius.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.22)',
    overflow: 'hidden',
  },
  countsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: SIZES.sm,
  },
  countsText: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: QUEUE_SUBTEXT,
    flex: 1,
  },
  clearLink: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: QUEUE_SUBTEXT,
    textDecorationLine: 'underline',
  },
  sheetBody: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    lineHeight: 20,
    color: QUEUE_SUBTEXT,
    paddingHorizontal: SIZES.md,
    paddingBottom: SIZES.sm,
  },
  sheetDestructive: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.border.glass },
  heroControls: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm },
  heroButton: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: THEME.accent.action,
  },
  heroGhost: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass,
  },
  suggestWrap: {
    marginTop: SIZES.lg,
    paddingTop: SIZES.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: THEME.border.glass,
  },
  suggestHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  suggestTitle: { fontFamily: FONTS.medium, fontSize: 13, letterSpacing: 1, color: QUEUE_SUBTEXT },
  suggestBasis: { fontFamily: FONTS.regular, fontSize: 12, color: COLORS.text.muted, marginTop: 4, marginBottom: SIZES.sm },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, paddingVertical: 8 },
  suggestMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, minWidth: 0 },
  suggestArt: { width: 40, height: 40, borderRadius: 8, backgroundColor: THEME.surface.raised },
  suggestCopy: { flex: 1, minWidth: 0 },
  suggestTrack: { fontFamily: FONTS.medium, fontSize: 14, color: COLORS.text.primary },
  suggestReason: { fontFamily: FONTS.regular, fontSize: 12, color: QUEUE_SUBTEXT },
  suggestAdd: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    alignSelf: 'center',
    borderRadius: 2,
    backgroundColor: THEME.text.disabled,
    marginBottom: SIZES.xs,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: SIZES.md,
  },
  headerIcon: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCenter: {
    flex: 1,
    alignItems: 'center',
  },
  headerSub: {
    fontFamily: FONTS.medium,
    fontSize: 10,
    letterSpacing: 1,
    color: QUEUE_SUBTEXT,
    marginBottom: 2,
  },
  headerTitle: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.text.primary,
  },
  clearText: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    color: COLORS.accent.magenta,
  },
  clearUpNextButton: { minWidth: 94, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sectionLabel: {
    fontFamily: FONTS.medium,
    fontSize: 13,
    letterSpacing: 0.2,
    color: QUEUE_SUBTEXT,
    marginTop: SIZES.lg,
    marginBottom: SIZES.sm,
  },
  sectionIcon: {
    marginLeft: SIZES.xs,
    marginTop: SIZES.lg,
    marginBottom: SIZES.sm,
  },
  nowPlayingCard: {
    marginBottom: SIZES.sm,
  },
  nowPlayingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(13,14,21,0.62)',
    borderRadius: SIZES.radius.md,
    padding: SIZES.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  nowPlayingThumb: {
    width: 56,
    height: 56,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.surfaceLight,
  },
  nowPlayingInfo: {
    flex: 1,
    marginLeft: SIZES.md,
  },
  nowPlayingTitle: {
    fontFamily: FONTS.medium,
    fontSize: 16,
    color: COLORS.text.primary,
  },
  nowPlayingArtist: {
    fontFamily: FONTS.regular,
    fontSize: 13,
    color: QUEUE_SUBTEXT,
    marginTop: 2,
  },
  list: {
    flex: 1,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SIZES.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: COLORS.glassBorder,
  },
  dragCell: {
    backgroundColor: 'rgba(8,8,15,0.49)',
  },
  trackRowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  trackThumb: {
    width: 44,
    height: 44,
    borderRadius: SIZES.radius.sm,
    backgroundColor: COLORS.surfaceLight,
  },
  trackInfo: {
    flex: 1,
    marginLeft: SIZES.sm,
    paddingRight: SIZES.sm,
  },
  trackTitle: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.text.primary,
  },
  trackArtist: {
    fontFamily: FONTS.regular,
    fontSize: 12,
    color: QUEUE_SUBTEXT,
    marginTop: 1,
  },
  removeButton: {
    padding: SIZES.sm,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 100,
  },
  emptyTitle: {
    fontFamily: FONTS.medium,
    fontSize: 18,
    color: COLORS.text.primary,
    marginTop: SIZES.lg,
  },
  emptySubtitle: {
    fontFamily: FONTS.regular,
    fontSize: 14,
    color: QUEUE_SUBTEXT,
    marginTop: SIZES.xs,
    textAlign: 'center',
  },
  emptyButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.xs,
    marginTop: SIZES.xl,
    backgroundColor: COLORS.text.primary,
    paddingHorizontal: SIZES.lg,
    paddingVertical: SIZES.sm + 2,
    borderRadius: SIZES.radius.pill,
  },
  emptyButtonText: {
    fontFamily: FONTS.medium,
    fontSize: 14,
    color: COLORS.background,
  },
  deleteAction: {
    backgroundColor: THEME.accent.danger,
    justifyContent: 'center',
    alignItems: 'center',
    width: 80,
    height: '100%',
  },
  deleteActionText: {
    color: '#fff',
    fontFamily: FONTS.medium,
    fontSize: 13,
  },
  trackRowActive: {
    backgroundColor: COLORS.surfaceRaised,
    elevation: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
  },
  trackRowAuto: {
    opacity: 0.8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dragHandle: {
    width: 48,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetTitle: { fontFamily: FONTS.medium, fontSize: 16, color: COLORS.text.primary, marginBottom: SIZES.sm },
  sheetAction: { minHeight: 48, justifyContent: 'center', paddingHorizontal: SIZES.sm },
  sheetActionText: { fontFamily: FONTS.medium, fontSize: 15, color: COLORS.text.primary },
});
