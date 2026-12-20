import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ChevronDown,
  Check,
  Headphones,
  Heart,
  ListPlus,
  MonitorSpeaker,
  MoreHorizontal,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  RotateCw,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Download,
  Quote,
  Timer,
  Share2,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { AddToPlaylistSheet } from '../components/lists/AddToPlaylistSheet';
import { QueueIcon } from '../components/brand/VibeGlyph';
import { useVibeTypography } from '../components/brand/VibeTypography';
import { TrackShareCard } from '../components/brand/TrackShareCard';
import { LiquidSheet } from '../components/liquid/LiquidSheet';
import { MusicArtwork } from '../components/common/MusicArtwork';
import { PressableScale } from '../components/liquid/PressableScale';
import { PlaybackSourceSheet } from '../components/player/PlaybackSourceSheet';
import { SeekBar } from '../components/player/SeekBar';
import { ArtworkPageBackground } from '../components/player/ArtworkPageBackground';
import { SleepTimerSheet } from '../components/player/SleepTimerSheet';
import { LyricsPreview } from '../components/player/LyricsPreview';
import { openArtist } from '../navigation/navigationRef';
import { COLORS, FONTS, SIZES, THEME, TYPE } from '../constants/theme';
import { Track } from '../core/types';
import { createSwipeGuard, swipeDirection } from '../core/swipeGuard';
import { useArtworkTint } from '../hooks/useArtworkTint';
import { LinearGradient } from 'expo-linear-gradient';
import { accentFor, accentInk, useTheme } from '../theme/ThemeProvider';
import { downloadManager, offlineMediaService } from '../offline/runtime';
import { readSaveFailure } from '../offline/saveDiagnostics';
import { WifiConsentNeeded } from '../offline/DownloadManager';
import { grantMobileDataConsent, hasMobileDataConsent } from '../offline/saveConsent';
import { useOfflineDownloads } from '../hooks/useOfflineDownloads';
import { hexToRgb } from '../theme/artworkTint';

/** The tint as an rgba string, so the wash can fade without washing out the ground. */
function tintAlpha(hex: string, alpha: number): string {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
import { openRooms } from './rooms/RoomsRoot';
import { useLibrary } from '../hooks/useLibrary';
import { usePlayer } from '../hooks/usePlayer';
import { confirmLocalMutation } from '../core/confirmedMutation';
import { useSnackbar } from '../components/common/SnackbarContext';

/** One row of the overflow sheet: a rounded-square icon tile and a label. */
function MoreRow({ label, Icon, onPress }: { label: string; Icon: React.ComponentType<{ color?: string; size?: number }>; onPress: () => void }) {
  return (
    <TouchableOpacity style={styles.moreRow} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
      <View style={styles.moreIconTile}>
        <Icon color={THEME.text.primary} size={18} />
      </View>
      <Text style={styles.moreRowLabel} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function NowPlayingScreen() {
  const insets = useSafeAreaInsets();
  const { display, body } = useVibeTypography();
  const navigation = useNavigation();
  const { width, height, fontScale } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const {
    currentTrack,
    pendingTrack,
    transitionState,
    transitionFeedback,
    isPlaying,
    togglePlayPause,
    isBuffering,
    error,
    retry,
    seekTo,
    seekBy,
    next,
    previous,
    shuffle,
    toggleShuffle,
    repeat,
    cycleRepeat,
    upcoming,
    queueContext,
    canPlayCurrent,
    sleepTimerExpiration,
    setSleepTimer,
    stopAtEndOfQueue,
    setStopAtEndOfQueue,
    connectionNotice,
    connectionBar,
    streamFormat,
    startMix,
  } = usePlayer();
  const { isLiked, toggleLike, updateSettings } = useLibrary();
  const { show } = useSnackbar();
  const [panel, setPanel] = useState<'tools' | 'card' | 'more' | null>(null);
  const [wifiPrompt, setWifiPrompt] = useState<Track | null>(null);
  const { records } = useOfflineDownloads();
  const [showSource, setShowSource] = useState(false);
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const [addingTrack, setAddingTrack] = useState<Track | null>(null);
  const translateX = useSharedValue(0);

  // The drag itself runs on the UI thread: onUpdate writes the shared value
  // inside a worklet, so the artwork follows the finger even while JS is busy
  // decoding the next cover. Only the decision at the end crosses to JS, and
  // that decision is guarded so one swipe can only ever advance one track.
  const swipeBusy = useSharedValue(false);
  const swipeGuard = useRef(createSwipeGuard()).current;

  const commitSwipe = useCallback((direction: 1 | -1) => {
    // Runs on the JS thread, once per gesture: the guard is the last word on
    // whether this swipe is allowed to move the queue.
    if (!swipeGuard.tryAcquire()) return;
    if (direction === 1) next(); else previous();
  }, [next, previous, swipeGuard]);

  const handleSwipeEnd = useCallback((translationX: number, velocityX: number) => {
    const settle = () => { translateX.value = withSpring(0, { damping: 18, stiffness: 210 }); };
    // A second end event for the same gesture, or a fast second swipe while the
    // slide-out is still running, must not move the queue again.
    if (swipeBusy.value) return;
    const direction = swipeDirection(translationX, velocityX);
    if (direction === 0) { settle(); return; }
    if (reducedMotion) {
      commitSwipe(direction);
      translateX.value = 0;
      return;
    }
    if (swipeGuard.isHeld()) { settle(); return; }
    swipeBusy.value = true;
    translateX.value = withTiming(direction === 1 ? -width : width, { duration: 180 }, (finished) => {
      // This callback runs on the UI thread. Calling a React function here
      // crashes the app, so the queue advance is handed back through runOnJS.
      if (!finished) {
        swipeBusy.value = false;
        return;
      }
      runOnJS(commitSwipe)(direction);
      translateX.value = direction === 1 ? width : -width;
      translateX.value = withSpring(0, { damping: 19, stiffness: 220 }, () => { swipeBusy.value = false; });
    });
  }, [commitSwipe, reducedMotion, swipeBusy, swipeGuard, translateX, width]);

  const swipe = useMemo(() => Gesture.Pan()
    .activeOffsetX([-12, 12])
    // Let a vertical drag keep belonging to the scroll view underneath.
    .failOffsetY([-24, 24])
    .onUpdate((event) => {
      if (swipeBusy.value) return;
      translateX.value = reducedMotion ? 0 : event.translationX;
    })
    .onEnd((event) => {
      runOnJS(handleSwipeEnd)(event.translationX, event.velocityX);
    })
    .onFinalize(() => {
      if (!swipeBusy.value) translateX.value = withSpring(0, { damping: 18, stiffness: 210 });
    }), [handleSwipeEnd, reducedMotion, swipeBusy, translateX]);

  const artworkStyle = useAnimatedStyle(() => ({ transform: [{ translateX: translateX.value }] }));
  const shownTrack = currentTrack ?? (transitionFeedback !== 'hidden' ? pendingTrack : null);
  // Fetch the next covers while the current one plays, so a swipe shows real
  // artwork straight away instead of starting a download mid-gesture.
  const upcomingArtwork = upcoming.slice(0, 2).map((track) => track.albumImageUrl).join('|');
  useEffect(() => {
    const uris = [currentTrack, ...upcoming.slice(0, 2)]
      .map((track) => track?.albumImageUrl)
      // Remote covers only: a local file is already on disk, and a native
      // prefetch failure would not be catchable from JS.
      .filter((uri): uri is string => !!uri && /^https?:/i.test(uri));
    for (const uri of uris) void Image.prefetch(uri).catch(() => undefined);
  }, [currentTrack?.id, upcomingArtwork]);
  const theme = useTheme();
  const artworkTint = useArtworkTint(shownTrack?.albumImageUrl);
  const accent = accentFor(theme, artworkTint);
  const mixInk = accentInk(accent);
  if (!shownTrack) return null;

  /**
   * One path for saving, whether it is the first attempt or the answer to the
   * mobile-data question. A refusal by the Wi-Fi rule opens that question
   * instead of ending in a toast telling him to go change a setting.
   */
  const saveOffline = async (track: Track, allowMobileData: boolean) => {
    try {
      const summary = await downloadManager.download([track], { allowMobileData });
      if (summary.failed) {
        const last = await readSaveFailure();
        show(last?.trackId === track.id ? `Could not save offline. ${last.message} See Settings > Playback.` : 'Could not save offline. See Settings > Playback.');
        return;
      }
      show(summary.streamingOnly === summary.total ? 'This song cannot be saved offline' : 'Saved for offline');
    } catch (error) {
      if (error instanceof WifiConsentNeeded) { setWifiPrompt(track); return; }
      show(error instanceof Error ? error.message : 'Could not save offline');
    }
  };

  const liked = currentTrack ? isLiked(currentTrack.id) : false;
  const downloadRecord = currentTrack ? records.find((record) => record.trackId === currentTrack.id) : undefined;
  const savedOffline = downloadRecord?.status === 'completed' || currentTrack?.provider === 'local';
  const downloading = downloadRecord?.status === 'downloading' || downloadRecord?.status === 'queued';
  const canDownload = !!currentTrack && offlineMediaService.capability(currentTrack) === 'AUTHORIZED_DOWNLOAD';
  const transitioning = transitionState === 'resolving' || transitionState === 'preparing' || transitionState === 'buffering';
  const busy = transitionFeedback === 'preparing' || transitionFeedback === 'long';
  const pendingMessage = transitionFeedback === 'long' ? 'Taking a little longer…' : 'Getting your next vibe…';
  const usable = height - insets.top - insets.bottom;
  const artworkSize = Math.max(120, Math.min(width - SIZES.lg * 2, 350, (usable - 320) / Math.max(1, fontScale)));

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* The song's own cover, blurred, behind everything. The sampled colour
          is only the fallback for when there is no cover at all. */}
      <ArtworkPageBackground uri={shownTrack?.albumImageUrl} scrim="player" />
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + SIZES.sm, paddingBottom: insets.bottom + SIZES.lg },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {/* The offline bar is drawn once, app-wide, by AppConnectionBar. */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Close now playing"
          >
            <ChevronDown color={THEME.text.primary} size={26} />
          </TouchableOpacity>
          <View style={styles.headerCopy}>
            <Text style={[styles.sourceLabel, body()]}>{currentTrack ? 'Playing from' : 'Preparing'}</Text>
            <Text style={styles.sourceTitle} numberOfLines={1}>{shownTrack.isAutoSuggested ? 'Smart Continue' : queueContext || 'Vibe2X'}</Text>
          </View>
          <TouchableOpacity
            style={styles.headerButton}
            onPress={() => currentTrack && setPanel('more')}
            disabled={!currentTrack}
            accessibilityRole="button"
            accessibilityLabel="More options for this song"
          >
            <MoreHorizontal color={THEME.text.primary} size={24} />
          </TouchableOpacity>
        </View>

        <GestureDetector gesture={swipe}>
          <Animated.View
            style={[
              styles.artworkFrame,
              { width: artworkSize, height: artworkSize },
              artworkStyle,
            ]}
          >
            <MusicArtwork uri={shownTrack.albumImageUrl} style={styles.artwork} iconSize={58} label={shownTrack.title} />
          </Animated.View>
        </GestureDetector>

        <View style={styles.trackInfo}>
          <View style={styles.trackCopy}>
            <Text style={[styles.trackTitle, display(shownTrack.title)]} numberOfLines={2}>{shownTrack.title}</Text>
            <TouchableOpacity
              onPress={() => openArtist({ artistId: shownTrack.artist.id, name: shownTrack.artist.name, imageUrl: shownTrack.albumImageUrl })}
              accessibilityRole="button"
              accessibilityLabel={`About ${shownTrack.artist.name}`}
            >
              <Text style={[styles.trackArtist, body(shownTrack.artist.name)]} numberOfLines={1}>{shownTrack.artist.name}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={async () => {
              if (!currentTrack) return;
              const wasLiked = isLiked(currentTrack.id);
              try {
                const saved = await confirmLocalMutation(
                  () => toggleLike(currentTrack),
                  () => show(wasLiked ? 'Unliked' : 'Liked')
                );
                if (!saved) show('Could not save liked songs');
              } catch {
                show('Could not save liked songs');
              }
            }}
            accessibilityRole="button"
            accessibilityLabel={liked ? 'Remove from liked songs' : 'Add to liked songs'}
            accessibilityState={{ selected: liked }}
            disabled={!currentTrack}
          >
            <Heart
              color={liked ? theme.control : THEME.text.primary}
              fill={liked ? theme.control : 'transparent'}
              size={27}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.iconButton}
            onPress={() => (navigation as any).navigate('Lyrics')}
            accessibilityRole="button"
            accessibilityLabel="Show lyrics"
            disabled={!currentTrack}
          >
            <Quote color={THEME.text.primary} size={24} />
          </TouchableOpacity>
        </View>

        {(pendingTrack || (isBuffering && currentTrack)) && busy && (
          <View style={styles.transitionBanner} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={theme.control} />
            <View style={styles.transitionCopy}>
              <Text style={styles.transitionTitle} numberOfLines={1}>Preparing {pendingTrack?.title ?? currentTrack?.title}</Text>
              <Text style={styles.transitionHint}>{pendingMessage}</Text>
            </View>
          </View>
        )}

        <SeekBar onSeek={seekTo} />

        {connectionNotice && (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>Playback stopped</Text>
            <Text style={styles.errorHint} numberOfLines={2}>{connectionNotice}</Text>
            <View style={styles.errorActions}>
              <TouchableOpacity onPress={retry} accessibilityRole="button" accessibilityLabel="Try again" style={styles.errorAction}>
                <Text style={styles.errorActionText}>Try again</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => navigation.navigate('DownloadsStorage' as never)} accessibilityRole="button" accessibilityLabel="Open Downloads" style={styles.errorAction}>
                <Text style={styles.errorActionText}>Open Downloads</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {error && (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Text style={styles.errorText}>Couldn't play this song</Text>
            <Text style={styles.errorHint} numberOfLines={2}>{error}</Text>
            <View style={styles.errorActions}>
              <TouchableOpacity onPress={retry} accessibilityRole="button" accessibilityLabel="Retry song" style={styles.errorAction}>
                <Text style={styles.errorActionText}>Retry</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={next} accessibilityRole="button" accessibilityLabel="Skip song" style={styles.errorAction}>
                <Text style={styles.errorActionText}>Skip</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}

        <View style={styles.transport}>
          <TouchableOpacity
            style={styles.transportButton}
            onPress={toggleShuffle}
            accessibilityRole="button"
            accessibilityLabel={shuffle ? 'Turn shuffle off' : 'Turn shuffle on'}
            accessibilityState={{ selected: shuffle }}
          >
            <Shuffle color={shuffle ? theme.control : THEME.text.secondary} size={23} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.transportButton} onPress={previous} accessibilityLabel="Previous track">
            <SkipBack color={THEME.text.primary} size={30} fill={THEME.text.primary} />
          </TouchableOpacity>
          <PressableScale
            onPress={transitionState === 'failed' ? retry : togglePlayPause}
            accessibilityRole="button"
            accessibilityLabel={transitionState === 'failed' ? 'Retry song' : transitioning ? 'Preparing song' : isPlaying ? 'Pause' : 'Play'}
            accessibilityState={{ disabled: transitioning, busy }}
            disabled={transitioning}
            contentStyle={[styles.playButton, { backgroundColor: accent }]}
            pressedScale={0.96}
          >
            {busy ? (
              <ActivityIndicator color={THEME.text.inverse} />
            ) : isPlaying ? (
              <Pause color={THEME.text.inverse} size={32} fill={THEME.text.inverse} />
            ) : (
              <Play color={THEME.text.inverse} size={32} fill={THEME.text.inverse} />
            )}
          </PressableScale>
          <TouchableOpacity style={styles.transportButton} onPress={next} accessibilityLabel="Next track">
            <SkipForward color={THEME.text.primary} size={30} fill={THEME.text.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.transportButton}
            onPress={cycleRepeat}
            accessibilityRole="button"
            accessibilityLabel={`Repeat mode ${repeat}`}
            accessibilityState={{ selected: repeat !== 'off' }}
          >
            {repeat === 'one' ? (
              <Repeat1 color={theme.control} size={23} />
            ) : (
              <Repeat color={repeat === 'all' ? theme.control : THEME.text.secondary} size={23} />
            )}
          </TouchableOpacity>
        </View>

        {!!streamFormat && (
          <View style={styles.formatRow}>
            <View style={styles.formatPill}>
              <Text style={styles.formatText}>{streamFormat}</Text>
            </View>
          </View>
        )}

        <View style={styles.deviceRow}>
          <Headphones color={THEME.text.secondary} size={17} />
          <Text style={styles.deviceName} numberOfLines={1}>This device</Text>
          <View style={styles.deviceActions}>
            <TouchableOpacity
              style={styles.deviceButton}
              onPress={() => setPanel('card')}
              accessibilityRole="button"
              accessibilityLabel="Share song card"
            >
              <Share2 color={THEME.text.primary} size={19} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.deviceButton}
              onPress={() => (navigation as any).navigate('Queue')}
              accessibilityRole="button"
              accessibilityLabel="Open queue"
            >
              <QueueIcon color={THEME.text.primary} size={20} />
            </TouchableOpacity>
          </View>
        </View>

        <LyricsPreview track={shownTrack} onOpen={() => (navigation as any).navigate('Lyrics')} />

        <View style={styles.utilities}>
          <UtilityButton label={savedOffline ? 'Downloaded' : downloading ? 'Saving…' : canDownload ? 'Download' : 'Streaming only'}
            Icon={savedOffline ? Check : Download}
            saved={savedOffline}
            featured={canDownload && !savedOffline && !downloading}
            disabled={!canDownload || savedOffline || downloading}
            onPress={() => { if (currentTrack) void hasMobileDataConsent(currentTrack.id).then((allowed) => saveOffline(currentTrack, allowed)); }} />
          <UtilityButton label="Tools" Icon={MoreHorizontal} active={Boolean(sleepTimerExpiration) || !canPlayCurrent} onPress={() => setPanel('tools')} />
        </View>

        {upcoming.length > 0 && (
          <PressableScale
            onPress={() => (navigation as any).navigate('Queue')}
            accessibilityRole="button"
            accessibilityLabel={`Open queue, ${upcoming.length} tracks up next`}
            contentStyle={styles.upNext}
          >
            <View style={styles.upNextHeader}>
              <Text style={styles.upNextLabel}>{upcoming[0].isAutoSuggested ? 'Smart Continue' : 'Up next'}</Text>
              <Text style={styles.upNextCount}>{upcoming.length} tracks</Text>
            </View>
            <Text style={styles.upNextTitle} numberOfLines={1}>{upcoming[0].title}</Text>
            <Text style={styles.upNextArtist} numberOfLines={1}>{upcoming[0].artist.name}</Text>
          </PressableScale>
        )}
      </ScrollView>

      <AddToPlaylistSheet track={addingTrack} onClose={() => setAddingTrack(null)} />
      <LiquidSheet visible={wifiPrompt !== null} onClose={() => setWifiPrompt(null)} artUri={shownTrack?.albumImageUrl} accessibilityLabel="Save on mobile data">
        <Text style={styles.toolsTitle}>Save on mobile data?</Text>
        <Text style={styles.wifiReason}>
          Wi-Fi only is on and you are not on Wi-Fi. Saving now can use mobile data. We’ll remember your choice for this song.
        </Text>
        <MoreRow
          label="Save this song now"
          Icon={Download}
          onPress={() => {
            const track = wifiPrompt;
            setWifiPrompt(null);
            if (!track) return;
            void grantMobileDataConsent(track.id).then(() => saveOffline(track, true));
          }}
        />
        <MoreRow
          label="Turn off Wi-Fi only and save"
          Icon={Download}
          onPress={() => {
            const track = wifiPrompt;
            setWifiPrompt(null);
            updateSettings({ wifiOnlyDownloads: false });
            if (track) void saveOffline(track, false);
          }}
        />
        <MoreRow label="Not now" Icon={X} onPress={() => setWifiPrompt(null)} />
      </LiquidSheet>

      <LiquidSheet visible={panel !== null} onClose={() => setPanel(null)} artUri={shownTrack?.albumImageUrl} accessibilityLabel={panel === 'card' ? 'Track card' : panel === 'more' ? 'More' : 'Player tools'}>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.panelContent}>
        <View style={styles.panelHeader}>
          <Text style={[styles.toolsTitle, display()]} accessibilityRole="header">{panel === 'card' ? 'Track card' : panel === 'more' ? 'More' : 'Player tools'}</Text>
          <TouchableOpacity style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Close player panel" onPress={() => setPanel(null)}><X color={THEME.text.secondary} size={22} /></TouchableOpacity>
        </View>
        {panel === 'more' ? (
          <View style={styles.moreList}>
            <PressableScale
              onPress={() => { setPanel(null); startMix(); }}
              accessibilityRole="button"
              accessibilityLabel="Start a mix with this song"
              contentStyle={[styles.mixPill, accent ? { backgroundColor: accent } : null]}
            >
              <View style={styles.mixPillIcon}><Sparkles color={mixInk} size={18} /></View>
              <Text style={[styles.mixPillText, { color: mixInk }]}>Start Mix with this song</Text>
            </PressableScale>
            <MoreRow
              label={savedOffline && downloadRecord ? 'Remove offline copy' : 'Save for offline'}
              Icon={savedOffline ? Trash2 : Download}
              onPress={() => {
                setPanel(null);
                if (!currentTrack) return;
                if (savedOffline && downloadRecord) { void offlineMediaService.remove(currentTrack.id).then(() => show('Offline copy removed')); return; }
                void (async () => {
                  const allowed = await hasMobileDataConsent(currentTrack.id);
                  await saveOffline(currentTrack, allowed);
                })();
              }}
            />
            <MoreRow
              label="Add to playlist"
              Icon={ListPlus}
              onPress={() => { setPanel(null); if (currentTrack) setAddingTrack(currentTrack); }}
            />
            <MoreRow
              label="Listen together"
              Icon={Users}
              onPress={() => { setPanel(null); openRooms(); }}
            />
            <MoreRow
              label={`Go to artist${currentTrack ? ` (${currentTrack.artist.name})` : ''}`}
              Icon={UserRound}
              onPress={() => {
                const artist = currentTrack?.artist.name;
                setPanel(null);
                // SearchTab lives inside the tab navigator under Main, so a
                // root-stack screen has to name the parent route first. The
                // bare navigate was unhandled and the row did nothing.
                if (artist) {
                  (navigation as any).navigate('Main', {
                    screen: 'SearchTab',
                    params: { queryRequest: Date.now(), initialQuery: artist },
                  });
                }
              }}
            />
            <MoreRow
              label={`Queue and Smart Continue${upcoming.length ? ` (${upcoming.length} tracks)` : ''}`}
              Icon={QueueIcon}
              onPress={() => { setPanel(null); (navigation as any).navigate('Queue'); }}
            />
          </View>
        ) : panel === 'card' ? <TrackShareCard key={shownTrack.id} track={shownTrack} /> : <>
        <View style={styles.toolsRow}>
          <UtilityButton label="Playback source" Icon={MonitorSpeaker} active={!canPlayCurrent} onPress={() => { setPanel(null); setShowSource(true); }} />
          <UtilityButton label="Sleep timer" Icon={Timer} active={Boolean(sleepTimerExpiration)} onPress={() => { setPanel(null); setShowSleepTimer(true); }} />
        </View>
        <View style={styles.toolsRow}>
          <UtilityButton label="Back 10 sec" Icon={RotateCcw} onPress={() => seekBy(-10)} />
          <UtilityButton label="Forward 10 sec" Icon={RotateCw} onPress={() => seekBy(10)} />
        </View>
        </>}
        </ScrollView>
      </LiquidSheet>
      <PlaybackSourceSheet visible={showSource} onClose={() => setShowSource(false)} />
      <SleepTimerSheet
        visible={showSleepTimer}
        onClose={() => setShowSleepTimer(false)}
        expiration={sleepTimerExpiration}
        onSetTimer={setSleepTimer}
        stopAtEndOfQueue={stopAtEndOfQueue}
        onStopAtEndOfQueue={setStopAtEndOfQueue}
      />
    </View>
  );
}

function UtilityButton({
  label,
  Icon,
  active = false,
  featured = false,
  saved = false,
  disabled = false,
  onPress,
}: {
  label: string;
  Icon: React.ComponentType<{ color: string; size: number }>;
  active?: boolean;
  featured?: boolean;
  /** A saved song: the accent check, the way a download reads at a glance. */
  saved?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const ink = featured || saved ? theme.accent : active ? theme.control : THEME.text.secondary;
  return (
    <TouchableOpacity style={[styles.utilityButton, (featured || saved) && { backgroundColor: `${theme.accent}1F` }]} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}>
      <Icon color={ink} size={22} />
      <Text style={[styles.utilityLabel, { color: ink }]}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.background.primary },
  content: { flexGrow: 1, paddingHorizontal: SIZES.lg },
  connectionBar: { minHeight: 28, backgroundColor: '#1C1D24', marginHorizontal: -SIZES.lg, paddingHorizontal: SIZES.md, paddingVertical: 5, alignItems: 'center', justifyContent: 'center' },
  connectionBarText: { color: '#F4F4F5', fontFamily: FONTS.medium, fontSize: 12 },
  header: { minHeight: 56, flexDirection: 'row', alignItems: 'center', marginBottom: SIZES.md },
  headerButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1, alignItems: 'center', paddingHorizontal: SIZES.sm },
  sourceLabel: { ...TYPE.caption, textTransform: 'uppercase', letterSpacing: 1.2, color: '#C5C5CF' },
  sourceTitle: { marginTop: 2, fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  artworkFrame: {
    alignSelf: 'center',
    overflow: 'hidden',
    borderRadius: 22,
    backgroundColor: THEME.surface.interactive,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.36,
    shadowRadius: 22,
    elevation: 11,
    marginBottom: SIZES.md,
  },
  artwork: { width: '100%', height: '100%' },
  trackInfo: { flexDirection: 'row', alignItems: 'center', marginBottom: SIZES.md },
  trackCopy: { flex: 1, paddingRight: SIZES.sm },
  trackTitle: { ...TYPE.title, fontSize: 27, lineHeight: 34, fontFamily: FONTS.bold, color: THEME.text.primary, letterSpacing: -0.65 },
  trackArtist: { marginTop: SIZES.xs, fontFamily: FONTS.regular, fontSize: 16, color: THEME.text.secondary },
  iconButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: SIZES.md },
  transportButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  formatRow: { alignItems: 'center', marginTop: SIZES.sm },
  moreList: { gap: SIZES.xs, paddingBottom: SIZES.lg },
  mixPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SIZES.sm,
    borderRadius: 999,
    paddingVertical: SIZES.sm,
    paddingHorizontal: SIZES.md,
    backgroundColor: THEME.surface.raised,
    marginBottom: SIZES.sm,
  },
  mixPillIcon: {
    width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  mixPillText: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.md, paddingVertical: SIZES.sm },
  moreIconTile: {
    width: 38, height: 38, borderRadius: SIZES.radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: THEME.surface.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  moreRowLabel: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary, flex: 1 },
  formatPill: {
    paddingHorizontal: SIZES.md,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: THEME.surface.raised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: THEME.border.glass,
  },
  formatText: { fontFamily: FONTS.medium, fontSize: 11, letterSpacing: 1.2, color: THEME.text.secondary },
  playButton: {
    width: 66,
    height: 66,
    borderRadius: 33,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.accent.action,
  },
  panelContent: { paddingBottom: SIZES.sm }, panelHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  toolsTitle: { ...TYPE.section, color: THEME.text.primary, paddingHorizontal: SIZES.sm },
  wifiReason: { fontFamily: FONTS.regular, fontSize: 13, lineHeight: 19, color: THEME.text.secondary, paddingHorizontal: SIZES.sm, paddingBottom: SIZES.sm },
  toolsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', gap: SIZES.sm },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginTop: SIZES.md, paddingHorizontal: SIZES.xs },
  deviceName: { flex: 1, fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  deviceActions: { flexDirection: 'row', alignItems: 'center' },
  deviceButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  utilities: { marginTop: SIZES.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: THEME.border.glass,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  utilityButton: { minWidth: 88, borderRadius: SIZES.radius.sm, minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: SIZES.xs, paddingVertical: SIZES.xs },
  utilityLabel: { marginTop: 4, ...TYPE.caption, color: THEME.text.secondary, textAlign: 'center' },
  utilityLabelActive: { color: THEME.accent.secondary },
  errorBanner: {
    marginTop: SIZES.sm,
    marginBottom: SIZES.sm,
    padding: SIZES.sm,
    borderRadius: SIZES.radius.sm,
    backgroundColor: THEME.accent.softDanger,
  },
  errorText: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.primary },
  errorHint: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  errorActions: { flexDirection: 'row', gap: SIZES.md, marginTop: SIZES.sm },
  errorAction: { minWidth: 64, minHeight: 48, justifyContent: 'center', alignItems: 'center' },
  errorActionText: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  transitionBanner: { flexDirection: 'row', alignItems: 'center', gap: SIZES.sm, marginBottom: SIZES.md, padding: SIZES.sm, borderRadius: SIZES.radius.sm, backgroundColor: THEME.surface.interactive },
  transitionCopy: { flex: 1 },
  transitionTitle: { fontFamily: FONTS.medium, fontSize: 14, color: THEME.text.primary },
  transitionHint: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  upNext: {
    marginTop: SIZES.md,
    padding: SIZES.md,
    borderRadius: SIZES.radius.md,
    backgroundColor: THEME.surface.interactive,
  },
  upNextHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: SIZES.xs },
  upNextLabel: { fontFamily: FONTS.medium, fontSize: 13, color: THEME.text.secondary },
  upNextCount: { fontFamily: FONTS.regular, fontSize: 12, color: THEME.text.secondary },
  upNextTitle: { fontFamily: FONTS.medium, fontSize: 15, color: THEME.text.primary },
  upNextArtist: { marginTop: 2, fontFamily: FONTS.regular, fontSize: 13, color: THEME.text.secondary },
});
