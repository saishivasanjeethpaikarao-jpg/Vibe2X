import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import * as Network from 'expo-network';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import { AppError, appErrorWithMessage, messageFor, toAppError } from '../core/errors';
import { RepeatMode, Track } from '../core/types';
import { flushWrites, readJson, writeJson, writeJsonDebounced, STORAGE_KEYS } from '../core/storage';
import { playbackEngine, IDLE_STATUS, PlaybackStatus } from '../playback/PlaybackEngine';
import { Queue, QueueEntry, QueueSnapshot, EMPTY_QUEUE } from '../playback/queue';
import { preloader } from '../playback/preload';
import { endpointSource } from '../providers/stream/StreamResolver';
import { LibraryService } from '../services/LibraryService';
import { MusicService } from '../services/MusicService';
import { getSuppressedTrackIds, getRecentTrackIds } from '../core/lie';
import { logicalSongKey } from '../core/logicalSong';
import { AutoContinueManager, RecommendationSignals } from '../playback/AutoContinueManager';
import { chooseSmartContinue } from '../playback/smartContinue';
import { formatLabel } from '../playback/formatLabel';
import { fillNotice, recordQueueFill, FillSourceState } from '../playback/queueDiagnostics';
import { RemoteAIReranker } from '../playback/RecommendationReranker';
import {
  feedbackFor,
  LONG_WAIT_FEEDBACK_MS,
  PlaybackTransition,
  PREPARING_FEEDBACK_MS,
  failureClassFor,
  MAX_CONSECUTIVE_FAILURES,
  retryDelayFor,
  shouldAdvanceAfterFailure,
  sourceVerdict,
  TransitionFeedback,
  TransitionState,
} from '../playback/transition';
import { PlaybackTiming } from '../playback/timing';
import { beginEndOfSong, lastPlaybackProblemAt, noteEndOfSong, recordTransportPress } from '../playback/diagnostics';
import { isAppInBackground } from '../core/appVisibility';
import { isNativeMediaCardEnabled, nativeCardWanted, publishNativeCard, setNativeMediaCardEnabled, trackCardSource } from '../playback/nativeMediaCard';
import { onNativeTransport } from '../playback/nativePlayer';
import { cardArtworkUri } from '../playback/cardArtwork';
import { hasNativePlayer, nativePlayerSetNext, onNativePlayerStatus } from '../playback/nativePlayer';
import { getNativeCardFailure } from '../playback/nativeMediaCard';
import { filterCandidates, noteRemoved } from '../playback/removedTracks';
import { streamResolver } from '../providers/stream/StreamResolver';
import { recordPlaybackProblem } from '../playback/diagnostics';
import { downloadManager, offlineMediaService } from '../offline/runtime';
import { DOWNLOADS_ORIGIN, connectivity } from '../offline/downloadFallback';

async function connectionIsOffline(): Promise<boolean> {
  try {
    return connectivity(await Network.getNetworkStateAsync()) === 'offline';
  } catch { return false; }
}

/**
 * A name for the connection this phone is on right now.
 *
 * A stream URL is bound to the address that asked for it, so a link resolved on
 * one connection cannot be played on another. The type alone would not notice
 * moving between two Wi-Fi networks, so the address is part of the name.
 */
async function currentNetworkIdentity(): Promise<string | null> {
  try {
    const [state, address] = await Promise.all([
      Network.getNetworkStateAsync(),
      Network.getIpAddressAsync().catch(() => null),
    ]);
    const kind = state?.type ?? 'unknown';
    return `${kind}:${address ?? 'unknown'}`;
  } catch { return null; }
}

/**
 * Whether warming the next track is allowed right now.
 *
 * Prefetching spends data on a song he may never reach, so it follows the same
 * rule as downloads: on a metered connection it only runs when he has already
 * said downloads may use mobile data. Anything unknown is treated as allowed,
 * because a wrong "no" costs him an instant skip and a wrong "yes" costs a few
 * megabytes of a stream he was about to play anyway.
 */
async function prefetchAllowed(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    const kind = connectivity(state);
    if (kind === 'offline') return false;
    if (state.type !== 'CELLULAR') return true;
    return !LibraryService.getSettings().wifiOnlyDownloads;
  } catch { return true; }
}

type PlayerContextType = {
  // --- core player state used by every screen ---
  currentTrack: Track | null;
  isPlaying: boolean;
  playTrack: (track: Track, context?: { tracks?: Track[]; label?: string; candidates?: Track[]; query?: string }) => void;
  togglePlayPause: () => void;

  // --- everything the real player adds ---
  isLoading: boolean;
  isBuffering: boolean;
  error: string | null;
  clearError: () => void;
  retry: () => void;
  /**
   * Set when several tracks in a row would not play, which is a connection or
   * source problem rather than one bad song. Deliberately not track-specific.
   */
  connectionNotice: string | null;
  connectionBar: string | null;

  duration: number;
  volume: number;
  setVolume: (v: number) => void;
  sleepTimerExpiration: number | null;
  setSleepTimer: (minutes: number | null) => void;
  stopAtEndOfQueue: boolean;
  setStopAtEndOfQueue: (enabled: boolean) => void;
  seekTo: (seconds: number) => void;
  /** Jump relative to the current position. Negative rewinds. */
  seekBy: (deltaSeconds: number) => void;

  next: () => void;
  previous: () => void;
  hasNext: boolean;
  hasPrevious: boolean;

  queue: Track[];
  upcoming: Track[];
  upcomingEntries: QueueEntry[];
  manualUpcoming: Track[];
  contextUpcoming: Track[];
  autoUpcoming: Track[];
  queueContext: string;
  /** The playing stream's format, when the resolver named one. */
  streamFormat: string | null;
  /** Rebuild the automatic queue around the current track, as a mix. */
  startMix: () => void;
  isPreparingAuto: boolean;
  /** Why the last automatic fill came up short, when it did. */
  queueFillNotice: string | null;
  pendingTrack: Track | null;
  transitionState: TransitionState;
  transitionFeedback: TransitionFeedback;
  addToQueue: (tracks: Track | Track[]) => boolean;
  playNext: (tracks: Track | Track[]) => void;
  removeFromQueue: (trackId: string) => void;
  removeManualUpcoming: (trackId: string) => boolean;
  reorderQueue: (trackId: string, toManualIndex: number) => boolean;
  removeUpcoming: (trackId: string) => boolean;
  moveUpcoming: (trackId: string, toUpcomingIndex: number) => boolean;
  clearQueue: () => void;
  jumpTo: (trackId: string) => void;

  shuffle: boolean;
  toggleShuffle: () => void;
  repeat: RepeatMode;
  cycleRepeat: () => void;

  isReady: boolean;
  canPlayCurrent: boolean;
};

/**
 * How long a track must actually play before it counts as a listen.
 *
 * Tapping a track and skipping it immediately is not listening, so history is
 * gated on real playback rather than on intent. Short tracks use a proportion
 * instead, so a 30s clip is not excluded by a fixed threshold.
 */
const HISTORY_MIN_SECONDS = 20;
const HISTORY_MIN_RATIO = 0.25;

/** How many unplayable tracks in a row we step over before giving up. */
const MAX_AUTO_SKIPS = 3;
/**
 * How many automatic picks are kept ahead of playback, and the level that
 * triggers a top-up. A queue that is three tracks deep is not a queue: it runs
 * dry inside a minute of skipping and lands back on the empty state.
 */
const AUTO_QUEUE_TARGET = 15;
const AUTO_QUEUE_LOW_WATER = 5;

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

/**
 * Progress lives in its own context because it updates ~4x a second. Screens
 * that only need the current track never re-render on a position tick.
 */
const ProgressContext = createContext<{ position: number; duration: number }>({
  position: 0,
  duration: 0,
});

/** Where the app was, in the words the end-of-song record uses. */
const appStateNow = (): 'active' | 'background' | 'inactive' | 'unknown' => {
  const state = AppState.currentState;
  return state === 'active' || state === 'background' || state === 'inactive' ? state : 'unknown';
};

export const PlayerProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const queueRef = useRef(new Queue());
  const autoManager = useRef(new AutoContinueManager({
    related: (track, signal) => MusicService.getRelated(track, signal),
    search: async (query, signal) => (await MusicService.search(query, { signal, filter: 'Songs', limit: 20 })).tracks,
    canPlay: (track) => MusicService.canPlay(track),
  }, process.env.EXPO_PUBLIC_RECOMMENDATION_ENDPOINT ? new RemoteAIReranker(process.env.EXPO_PUBLIC_RECOMMENDATION_ENDPOINT) : undefined));
  const autoSession = useRef(0);
  const autoFill = useRef<Promise<void> | null>(null);
  const lastAutoEnabled = useRef<boolean | null>(null);
  const lastOfflineEnabled = useRef<boolean | null>(null);
  const sessionSkippedIds = useRef(new Set<string>());
  const refreshAfterNext = useRef(false);
  const lastLikedSignature = useRef<string | null>(null);
  const lastTasteSignature = useRef<string | null>(null);
  const confirmedTrack = useRef<Track | null>(null);

  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [status, setStatus] = useState<PlaybackStatus>(IDLE_STATUS);
  /**
   * Mirror of  for callbacks that only READ it.
   *
   * Position ticks ~4x a second. A callback that lists status.position in its
   * deps is rebuilt just as often, and because these callbacks sit in the
   * context value, that rebuilt the whole value 4x a second -- re-rendering
   * every screen using usePlayer and undoing the progress isolation.
   */
  const statusRef = useRef<PlaybackStatus>(IDLE_STATUS);
  statusRef.current = status;
  const [isLoading, setIsLoading] = useState(false);
  const [pendingTrack, setPendingTrack] = useState<Track | null>(null);
  const [transitionState, setTransitionState] = useState<TransitionState>('idle');
  const [transitionFeedback, setTransitionFeedback] = useState<TransitionFeedback>('hidden');
  const transition = useRef(new PlaybackTransition());
  const feedbackTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const bufferingTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const bufferingSince = useRef<number | null>(null);
  const activeTiming = useRef<PlaybackTiming | null>(null);
  const nextIntent = useRef(0);
  const failureActive = useRef(false);
  const transitioning = useRef(false);
  const [isPreparingAuto, setIsPreparingAuto] = useState(false);
  const [queueFillNotice, setQueueFillNotice] = useState<string | null>(null);
  const [streamFormat, setStreamFormat] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [networkStatus, setNetworkStatus] = useState<'online' | 'offline' | null>(null);
  const [reconnected, setReconnected] = useState(false);
  const [usingDownload, setUsingDownload] = useState(false);
  const networkRef = useRef<'online' | 'offline' | null>(null);
  const interruptedQueue = useRef<{ queue: QueueSnapshot; startPosition?: number } | null>(null);
  /** Tracks he took out of the queue: they may not come back this session. */
  const removedThisSession = useRef<Set<string>>(new Set());
  const [queueVersion, setQueueVersion] = useState(0);
  const [volume, setVolumeState] = useState(1);
  const [sleepTimerExpiration, setSleepTimerExpiration] = useState<number | null>(null);
  const sleepTimerUntil = useRef<number | null>(null);
  const stopAtEndRef = useRef(false);
  const [stopAtEndOfQueue, setStopAtEndState] = useState(false);

  /** Cancels an in-flight load when the user starts another one. */
  const loadAbort = useRef<AbortController | null>(null);
  /** Identifies the newest load so stale async work can bail out. */
  const loadId = useRef(0);
  /** The track we most recently attempted, for retry(). */
  const lastAttempt = useRef<{ track: Track; position: number } | null>(null);
  /** Which track the in-flight load belongs to, so we never abort our own. */
  const loadingTrackId = useRef<string | null>(null);
  /**
   * Consecutive tracks auto-skipped because they would not play. Bounded so a
   * queue full of dead videos stops instead of racing to the end.
   */
  const autoSkips = useRef(0);
  /** Quiet retries used by the track being loaded now. */
  const quietRetries = useRef(0);
  /** What the failed load was actually given, for the one line that names it. */
  const attemptMeta = useRef<{ url: string; resolvedAt: number; hadExpire: boolean; network: string | null } | null>(null);
  /** The load id whose URL has already been re-resolved and compared. */
  const reResolvedFor = useRef<number | null>(null);
  /** Pending quiet retry, cancelled by any newer intent. */
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Tracks that failed in a row, reset by any track that plays. */
  const consecutiveFailures = useRef(0);
  /**
   * Tracks that would not play across this session, not just in a row. A track
   * that starts and then dies resets consecutiveFailures, so a run of dead
   * tracks could otherwise skip through his whole queue without a word.
   */
  const sessionFailures = useRef(0);
  const [connectionNotice, setConnectionNotice] = useState<string | null>(null);
  /** Load id whose listen has already been written to history. */
  const historyWrittenFor = useRef<number | null>(null);

  const bumpQueue = useCallback(() => setQueueVersion((v) => v + 1), []);

  const clearFeedbackTimers = useCallback(() => {
    feedbackTimers.current.forEach(clearTimeout);
    feedbackTimers.current = [];
  }, []);

  const clearBufferingTimers = useCallback(() => {
    bufferingTimers.current.forEach(clearTimeout);
    bufferingTimers.current = [];
    bufferingSince.current = null;
  }, []);

  const startFeedbackTimers = useCallback((id: number) => {
    clearFeedbackTimers();
    setTransitionFeedback('hidden');
    feedbackTimers.current = [
      setTimeout(() => {
        if (transition.current.isCurrent(id) && transition.current.isPending) {
          setTransitionFeedback(feedbackFor('resolving', PREPARING_FEEDBACK_MS));
        }
      }, PREPARING_FEEDBACK_MS),
      setTimeout(() => {
        if (transition.current.isCurrent(id) && transition.current.isPending) {
          setTransitionFeedback(feedbackFor('resolving', LONG_WAIT_FEEDBACK_MS));
        }
      }, LONG_WAIT_FEEDBACK_MS),
    ];
  }, [clearFeedbackTimers]);

  useEffect(() => {
    if (transitionFeedback === 'hidden') return;
    const message = transitionFeedback === 'failed'
      ? "Couldn't play this song. Retry or skip."
      : transitionFeedback === 'long'
        ? 'Taking a little longer…'
        : 'Getting your next vibe…';
    AccessibilityInfo.announceForAccessibility(message);
  }, [transitionFeedback]);

  const persistQueue = useCallback(() => {
    // Written through immediately: a phone that kills the app from recents can
    // drop a debounced write, and then the next launch has nothing to restore.
    void writeJson(STORAGE_KEYS.queue, queueRef.current.snapshot());
  }, []);

  const scheduleNext = useCallback(() => {
    if (LibraryService.getSettings().offlineMode || networkRef.current === 'offline' || queueRef.current.context === DOWNLOADS_ORIGIN) {
      preloader.cancel();
      return;
    }
    const next = queueRef.current.peekNext();
    if (!next) {
      preloader.cancel();
      return;
    }
    void prefetchAllowed().then((allowed) => {
      if (!allowed) {
        preloader.cancel();
        return;
      }
      // The queue can move while the network state is being read, so warm
      // whatever is next NOW; schedule() cancels anything that is no longer it.
      const current = queueRef.current.peekNext();
      if (current) {
        preloader.schedule(current);
        // With the native player, the next song is handed over resolved: when
        // this one ends the player starts it itself, whether or not Android
        // runs JavaScript at that moment.
        if (playbackEngine.isUsingNativePlayer()) {
          void streamResolver.resolve(current)
            .then((stream) => {
              if (!playbackEngine.isUsingNativePlayer()) return;
              // The queue can move while this resolve is in flight. Arming a
              // song that is no longer next would make the player replay the
              // song it is playing now.
              if (queueRef.current.peekNext()?.id !== current.id) return;
              // The engine has to know, or its own completion would advance the
              // queue a second time over the song the player starts.
              playbackEngine.setNativeNextArmed(nativePlayerSetNext(stream.url, stream.headers ?? {}, current.id));
            })
            .catch(() => undefined);
        } else {
          playbackEngine.setNativeNextArmed(false);
        }
      } else {
        // Nothing is next, so the end of this song belongs to JavaScript.
        playbackEngine.setNativeNextArmed(false);
        preloader.cancel();
      }
    });
  }, []);

  const signals = useCallback((recentIds = new Set<string>(), suppressedIds = new Set<string>()): RecommendationSignals => {
    const history = LibraryService.getHistory();
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;
    return {
      liked: LibraryService.getLiked(),
      history,
      searches: LibraryService.getSearchHistory(),
      recentIds: new Set([...recentIds, ...history.filter((entry) => entry.playedAt >= cutoff).map((entry) => entry.track.id)]),
      suppressedIds: new Set([...suppressedIds, ...sessionSkippedIds.current]),
      preferences: LibraryService.getSettings().musicPreferences,
      useAIReranking: LibraryService.getSettings().aiRecommendationsEnabled,
      now: Date.now(),
    };
  }, []);

  /**
   * Whether the sleep timer has just fired, clearing it as it does.
   *
   * A fired timer is an event, not a mode. The deadline used to stay in the
   * ref forever, so every later check read "the timer has passed" and the app
   * behaved as if it were permanently stopped: no next track at the end of a
   * song, no Smart Continue, no resume. It is true once, for the moment it
   * fires, and null after that, which is what the sheet already showed.
   */
  const sleepExpired = useCallback((): boolean => {
    const until = sleepTimerUntil.current;
    if (until === null || Date.now() < until) return false;
    sleepTimerUntil.current = null;
    playbackEngine.setSleepTimer(null);
    return true;
  }, []);

  const fillAuto = useCallback((refresh = false): Promise<void> => {
    if (!LibraryService.getSettings().autoplayRelated || LibraryService.getSettings().offlineMode || networkRef.current === 'offline' || queueRef.current.context === DOWNLOADS_ORIGIN || !queueRef.current.current || stopAtEndRef.current) return Promise.resolve();
    if (sleepExpired()) return Promise.resolve();
    const automaticCount = queueRef.current.autoUpcoming.length;
    if (!refresh && automaticCount >= AUTO_QUEUE_LOW_WATER) return Promise.resolve();
    if (autoFill.current) return autoFill.current;
    const session = autoSession.current;
    setIsPreparingAuto(true);
    const requested = refresh ? AUTO_QUEUE_TARGET : Math.max(1, AUTO_QUEUE_TARGET - queueRef.current.autoUpcoming.length);
    // A fill belongs to the selection that started it. If the queue is replaced
    // while it is in flight, its result must not land on the new queue: that is
    // how a sixteen-deep queue collapsed to three.
    const startedWith = queueRef.current.current?.id ?? null;
    const work = (async () => {
      try {
        // Every source is independent. One failing read must never end the
        // fill: that is exactly how a queue came back four tracks deep.
        const settled = await Promise.allSettled([getRecentTrackIds(12), getSuppressedTrackIds()]);
        const history: FillSourceState = settled[0].status === 'fulfilled' && settled[1].status === 'fulfilled' ? 'ok' : 'failed';
        const recentIds = settled[0].status === 'fulfilled' ? settled[0].value : new Set<string>();
        const suppressedIds = settled[1].status === 'fulfilled' ? settled[1].value : new Set<string>();
        if (session !== autoSession.current) return;
        const replaceableIds = new Set(refresh ? queueRef.current.autoUpcoming.map((track) => track.id) : []);
        const retained = queueRef.current.items.filter((track) => !replaceableIds.has(track.id));
        let discovered: Track[] = [];
        let catalogue: FillSourceState = 'empty';
        try {
          discovered = await autoManager.current.refill(
            new Set(retained.map((track) => track.id)),
            { ...signals(recentIds, suppressedIds), excludedSongKeys: new Set(retained.map(logicalSongKey)), excludedTracks: retained },
            requested
          );
          catalogue = discovered.length ? 'ok' : 'empty';
        } catch {
          catalogue = 'failed';
        }
        if (session !== autoSession.current || queueRef.current.current?.id !== startedWith) return;
        if (!LibraryService.getSettings().autoplayRelated || LibraryService.getSettings().offlineMode || stopAtEndRef.current) return;
        if (sleepExpired()) return;
        const current = queueRef.current.current;
        let liked: Track[] = [];
        let library: FillSourceState = 'empty';
        try {
          liked = LibraryService.getLiked();
          library = liked.length ? 'ok' : 'empty';
        } catch {
          library = 'failed';
        }
        let local: Track[] = [];
        try {
          // A refresh is replacing the automatic tail, so those tracks must be
          // eligible again; otherwise a refresh can only find what is left.
          const exclude = new Set([...retained.map((track) => track.id), ...discovered.map((track) => track.id)]);
          local = current && discovered.length < requested
            ? chooseSmartContinue(current, LibraryService.getHistory(), liked, exclude, requested - discovered.length + 2, {
              // His own picks -- languages and favourite artists -- weigh in
              // alongside what the listen log says he actually plays.
              preferences: LibraryService.getSettings().musicPreferences,
            })
            : [];
        } catch {
          local = [];
          library = 'failed';
        }
        const seen = new Set(discovered.map((track) => track.id));
        // A track he excluded from his taste profile never fills the queue, by
        // either route. Home picks read the same list, so the exclusion means
        // one thing across the app.
        const excluded = new Set(LibraryService.getSettings().excludedFromTaste ?? []);
        // One filter for both routes: a track he removed from the queue must
        // not come back through the catalogue side while being blocked on the
        // local side. That is exactly how Smart Continue re-added it.
        //
        // Then cut to what was asked for. The local side is asked for a couple
        // extra so a duplicate cannot leave the queue short, but those two are
        // a buffer, not picks: a fifteen-deep fill used to add seventeen and
        // say so on the Settings row.
        const candidates = filterCandidates(
          [...discovered, ...local.filter((track) => !seen.has(track.id))],
          removedThisSession.current,
          excluded
        ).slice(0, Math.max(0, requested));
        let added = 0;
        if (refresh && candidates.length) {
          const replaced = candidates.slice(0, AUTO_QUEUE_TARGET);
          queueRef.current.replaceAutoUpcoming(replaced);
          added = replaced.length;
          bumpQueue();
          persistQueue();
          scheduleNext();
        } else if ((added = queueRef.current.add(candidates))) {
          bumpQueue();
          persistQueue();
          scheduleNext();
        }
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.info('[queue] fill', JSON.stringify({ requested, discovered: discovered.length, local: local.length, candidates: candidates.length, added, len: queueRef.current.length, auto: queueRef.current.autoUpcoming.length, up: queueRef.current.upcoming.length, catalogue, history, library }));
        const report = { at: Date.now(), requested, added, catalogue, history, library, detail: null };
        recordQueueFill(report);
        setQueueFillNotice(fillNotice(report));
      } finally {
        if (session === autoSession.current) setIsPreparingAuto(false);
      }
    })().catch(() => undefined).finally(() => { if (autoFill.current === work) autoFill.current = null; });
    autoFill.current = work;
    return work;
  }, [bumpQueue, persistQueue, signals, scheduleNext]);

  const refreshAuto = useCallback(() => {
    const session = autoSession.current;
    const current = autoFill.current;
    if (current) {
      // A settings edit may arrive while discovery is in flight. The current
      // request already captured old signals, so refresh once it settles.
      void current.finally(() => {
        if (session === autoSession.current) void fillAuto(true);
      });
    } else void fillAuto(true);
  }, [fillAuto]);

  useEffect(() => {
    lastLikedSignature.current = LibraryService.getLiked().map((track) => track.id).sort().join('|');
    lastTasteSignature.current = JSON.stringify({
      preferences: LibraryService.getSettings().musicPreferences,
      ai: LibraryService.getSettings().aiRecommendationsEnabled,
    });
    return LibraryService.subscribe(() => {
      const likedSignature = LibraryService.getLiked().map((track) => track.id).sort().join('|');
      if (lastLikedSignature.current !== null && likedSignature !== lastLikedSignature.current) refreshAuto();
      lastLikedSignature.current = likedSignature;
      const tasteSignature = JSON.stringify({
        preferences: LibraryService.getSettings().musicPreferences,
        ai: LibraryService.getSettings().aiRecommendationsEnabled,
      });
      if (lastTasteSignature.current !== null && tasteSignature !== lastTasteSignature.current) refreshAuto();
      lastTasteSignature.current = tasteSignature;
      const enabled = LibraryService.getSettings().autoplayRelated;
      const offline = LibraryService.getSettings().offlineMode;
      if (lastOfflineEnabled.current !== offline) {
        lastOfflineEnabled.current = offline;
        if (offline) {
          if (transitioning.current && queueRef.current.current && !offlineMediaService.isAvailable(queueRef.current.current)) {
            loadAbort.current?.abort();
            transition.current.reset();
            transitioning.current = false;
            loadingTrackId.current = null;
            clearFeedbackTimers();
            clearBufferingTimers();
            setPendingTrack(null);
            setTransitionState('paused');
            setTransitionFeedback('hidden');
            setIsLoading(false);
          }
          autoManager.current.cancel();
          autoSession.current++;
          autoFill.current = null;
          queueRef.current.clearAutoUpcoming();
          bumpQueue();
          persistQueue();
          preloader.cancel();
          if (confirmedTrack.current && !offlineMediaService.isAvailable(confirmedTrack.current)) playbackEngine.pause();
        } else void fillAuto();
      }
      if (lastAutoEnabled.current === enabled) return;
      lastAutoEnabled.current = enabled;
      if (!enabled) {
        autoManager.current.cancel();
        autoFill.current = null;
        queueRef.current.clearAutoUpcoming();
        bumpQueue();
        persistQueue();
        scheduleNext();
      } else void fillAuto();
    });
  }, [bumpQueue, fillAuto, persistQueue, refreshAuto, scheduleNext, clearFeedbackTimers, clearBufferingTimers]);

  // ---- loading a track --------------------------------------------------

  const loadCurrent = useCallback(
    async (options: { autoPlay?: boolean; startPosition?: number; intentAt?: number; fallbackAttempted?: ReadonlySet<string> } = {}) => {
      const track = queueRef.current.current;
      if (!track) {
        failureActive.current = false;
        loadAbort.current?.abort();
        activeTiming.current?.finish('superseded');
        activeTiming.current = null;
        loadingTrackId.current = null;
        transition.current.reset();
        clearFeedbackTimers();
        clearBufferingTimers();
        setTransitionState('idle');
        setTransitionFeedback('hidden');
        setPendingTrack(null);
        transitioning.current = false;
        setCurrentTrack(null);
        setIsLoading(false);
        playbackEngine.stop();
        return;
      }

      // A newer intent always wins: a quiet retry still waiting its turn is
      // dropped, and a different track starts with a full set of attempts.
      if (retryTimer.current) {
        clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
      if (lastAttempt.current?.track.id !== track.id) quietRetries.current = 0;

      const id = transition.current.begin(track.id);
      if (id === null) return; // repeated tap on the same resolving selection
      failureActive.current = false;
      clearBufferingTimers();
      loadId.current = id;
      transitioning.current = true;
      activeTiming.current?.finish('superseded');

      // Only abort the previous load if it was for a DIFFERENT track. Aborting
      // a load of this same track would kill the shared in-flight resolve that
      // this load is about to join (double-tap on a row does exactly that).
      if (loadingTrackId.current !== track.id) {
        loadAbort.current?.abort();
      }

      const controller = new AbortController();
      loadAbort.current = controller;
      loadingTrackId.current = track.id;

      const preloadedThis = preloader.pending === track.id || Boolean(streamResolver.peek(track));
      const timing = new PlaybackTiming(preloadedThis, Date.now, options.intentAt);
      activeTiming.current = timing;
      timing.mark('resolverStart');
      startFeedbackTimers(id);
      setTransitionState('resolving');

      // Stop warming anything that is no longer next -- but if we were warming
      // THIS track, adopt that request instead of aborting it: resolveStream
      // below will be handed the very same in-flight promise.
      preloader.adopt(track.id);

      if (__DEV__) {
        console.log('[playback] load', track.title, '| preloaded:', preloadedThis);
      }

      // Keep the confirmed native track visible while the next stream resolves.
      playbackEngine.pause();
      setStatus((previous) => ({ ...previous, isPlaying: false, isBuffering: true }));
      setPendingTrack(track);
      setError(null);
      setIsLoading(true);
      lastAttempt.current = { track, position: options.startPosition ?? 0 };
      setConnectionNotice(null);
      setUsingDownload(false);
      let offline = Boolean(options.fallbackAttempted) || LibraryService.getSettings().offlineMode;
      let usingDownloadedFile = false;

      try {
        let stream = await offlineMediaService.localStream(track, false);
        if (!transition.current.isCurrent(id)) return;
        usingDownloadedFile = Boolean(stream);
        if (!stream && track.provider !== 'local') {
          offline = offline || networkRef.current === 'offline' || await connectionIsOffline();
          if (!transition.current.isCurrent(id)) return;
          if (offline) throw appErrorWithMessage('network', 'This song is not downloaded.');
        }
        stream ??= await MusicService.resolveStream(track, controller.signal);
        if (!transition.current.isCurrent(id)) return; // superseded by a newer load
        attemptMeta.current = {
          url: stream.url,
          resolvedAt: Date.now(),
          hadExpire: /[?&]expire=/.test(stream.url),
          network: networkRef.current,
        };
        timing.mark('resolverComplete');
        setStreamFormat(formatLabel(stream.mimeType, stream.bitrate));
        transition.current.advance(id, 'preparing');
        setTransitionState('preparing');

        await playbackEngine.load(track, stream, {
          autoPlay: options.autoPlay,
          startPosition: options.startPosition,
          isCurrent: () => transition.current.isCurrent(id),
          onMilestone: (stage) => {
            if (!transition.current.isCurrent(id)) return;
            timing.mark(stage);
            if (stage === 'nativeLoadStart' || stage === 'nativeReady') {
              transition.current.advance(id, 'buffering');
              setTransitionState('buffering');
            }
          },
        });
        if (!transition.current.isCurrent(id)) return;

        timing.finish('playing');
        activeTiming.current = null;
        clearFeedbackTimers();
        transition.current.advance(id, options.autoPlay === false ? 'paused' : 'playing');
        setTransitionState(options.autoPlay === false ? 'paused' : 'playing');
        setTransitionFeedback('hidden');
        setCurrentTrack(track);
        setUsingDownload(usingDownloadedFile);
        confirmedTrack.current = track;
        transitioning.current = false;
        setStatus(playbackEngine.getStatus());
        historyWrittenFor.current = null;
        setPendingTrack(null);
        setIsLoading(false);
        autoSkips.current = 0;
        quietRetries.current = 0;
        consecutiveFailures.current = 0;
        setConnectionNotice(null);
        // A track loaded, so any snapshot kept from an earlier failure is now
        // stale: restoring it at the end of this song would replace the queue
        // he has been building since with the one from before the drop.
        interruptedQueue.current = null;
        loadingTrackId.current = null;
        if (__DEV__) console.log('[playback] started', track.title);
        LibraryService.recordPlay(track);

        if (autoManager.current.seedId !== track.id) {
          autoSession.current++;
          autoFill.current = null;
          autoManager.current.advance(track);
        }

        // Warm exactly one track ahead, so pressing skip is instant.
        scheduleNext();
        if (refreshAfterNext.current) {
          refreshAfterNext.current = false;
          void fillAuto(true);
        } else void fillAuto();
      } catch (e) {
        if (!transition.current.isCurrent(id)) return;

        // Always leave the loading state, whatever went wrong.
        timing.finish('failed');
        activeTiming.current = null;
        clearFeedbackTimers();
        transitioning.current = false;
        setStatus({ ...playbackEngine.getStatus(), isBuffering: false, isPlaying: false });
        setIsLoading(false);
        loadingTrackId.current = null;
        const err = toAppError(e, 'playback_failed');
        if (__DEV__) console.log('[playback] FAILED', track.title, '|', err.kind, '|', err.detail ?? '');

        // A dead stream URL should not be reused on retry.
        if (err.kind !== 'network' && err.kind !== 'timeout') {
          MusicService.invalidateStream(track);
        }

        // A URL that fails to load is usually one this phone can no longer use:
        // googlevideo binds a URL to the address and client that requested it,
        // so a track preloaded on one network and played on another comes back
        // 403 even with the extractor's User-Agent attached. Discard it, resolve
        // once more, and compare. A different URL is worth retrying. The same
        // URL twice means this source cannot be played here at all, and
        // retrying it would only make him wait for the same failure.
        const attempt = attemptMeta.current;
        let freshUrl: string | null = null;
        let compared = false;
        if (err.kind !== 'network' && err.kind !== 'timeout' && attempt && reResolvedFor.current !== id) {
          reResolvedFor.current = id;
          compared = true;
          try {
            const fresh = await MusicService.resolveStream(track, controller.signal);
            freshUrl = fresh.url;
          } catch {
            freshUrl = null;
          }
          if (!transition.current.isCurrent(id)) return;
        }
        const attemptDetail = attempt
          ? [
            `url age ${Math.round((Date.now() - attempt.resolvedAt) / 1000)}s`,
            attempt.hadExpire ? 'carried expire' : 'no expire',
            `network ${attempt.network ?? 'unknown'} to ${networkRef.current ?? 'unknown'}`,
            !compared
              ? 'not re-resolved'
              : freshUrl === null
                ? 'fresh resolve failed'
                : freshUrl === attempt.url
                  ? 'same url after a fresh resolve'
                  : 'fresh url differed',
          ].join(', ')
          : null;

        // Always say what class of failure this was, in a form a bug report can
        // be diagnosed from: a dead resolve, a dropped connection, or a source
        // that returned nothing.
        recordPlaybackProblem({
          phase: 'load',
          kind: err.kind,
          detail: [err.detail ?? err.message ?? null, attemptDetail].filter(Boolean).join(' | ') || null,
          at: Date.now(),
        });
        noteEndOfSong({
          problemAt: Date.now(),
          resolveError: [err.detail ?? err.message ?? null, attemptDetail].filter(Boolean).join(' | ') || null,
        });

        // The same URL twice: this song cannot be played from here. Skip it and
        // say so, so a skipped song is never silent, including when he is in
        // another app and only sees it afterwards in Settings.
        if (sourceVerdict({ compared, attemptedUrl: attempt?.url ?? null, freshUrl }) === 'unplayable') {
          recordPlaybackProblem({
            phase: 'load',
            kind: 'source_unplayable',
            detail: `${track.title}: ${attemptDetail ?? 'same url after a fresh resolve'}`,
            at: Date.now(),
          });
          setConnectionNotice('Skipped a song this phone could not play. Your queue is kept.');
          autoSkips.current += 1;
          sessionFailures.current += 1;
          queueRef.current.next(false);
          bumpQueue();
          persistQueue();
          void loadCurrent({ autoPlay: true, intentAt: options.intentAt });
          return;
        }
        console.info('[playback] failure', JSON.stringify({
          failureClass: failureClassFor(err.kind),
          kind: err.kind,
          detail: err.detail ?? null,
          attempt: quietRetries.current,
          consecutive: consecutiveFailures.current,
          automatic: Boolean(track.isAutoSuggested),
        }));

        // Offline playback never walks streaming-only tracks or waits out their retries.
        // A file that disappeared or could not decode is tried at most once here.
        const retryDelayForNetwork = retryDelayFor(quietRetries.current);
        const exhaustedConnectionRetries = retryDelayForNetwork === null && (err.kind === 'network' || err.kind === 'timeout');
        offline = offline || networkRef.current === 'offline' || await connectionIsOffline() || (!usingDownloadedFile && exhaustedConnectionRetries);
        if (!transition.current.isCurrent(id)) return;
        if (offline && options.autoPlay !== false) {
          // His queue is his. A dropped connection used to replace it with the
          // downloads list, which is how a queue he built at 3am turned into
          // "only downloaded songs played" and the queue disappeared. Nothing
          // here touches the queue: it is kept exactly as it is, the failure is
          // said plainly, and resumeStreamingQueue() picks it up again from the
          // same track and position when the connection returns.
          if (!interruptedQueue.current && queueRef.current.context !== DOWNLOADS_ORIGIN) {
            interruptedQueue.current = { queue: queueRef.current.snapshot(), startPosition: options.startPosition };
          }
          failureActive.current = true;
          transition.current.advance(id, 'failed');
          setTransitionState('failed');
          setTransitionFeedback('failed');
          setPendingTrack(track);
          setError(null);
          setConnectionNotice(
            options.fallbackAttempted
              ? 'No connection yet. Your queue is kept; playback resumes when it is back.'
              : 'No connection right now. Your queue is kept; playback resumes when the connection is back.'
          );
          return;
        }

        // One bad track must never become his decision. Try it again, quietly.
        const retryDelay = retryDelayFor(quietRetries.current);
        if (retryDelay !== null) {
          quietRetries.current += 1;
          setError(null);
          transition.current.advance(id, 'paused');
          setTransitionState('paused');
          setTransitionFeedback('hidden');
          const retry = () => {
            retryTimer.current = null;
            // A newer load or a different track means this retry is stale.
            if (loadId.current !== id) return;
            if (queueRef.current.current?.id !== track.id) return;
            void loadCurrent({ autoPlay: true, intentAt: options.intentAt });
          };
          if (isAppInBackground()) {
            // A JavaScript timer does not run while the app is in the
            // background, so a scheduled retry waits until he opens the app:
            // that is why the next song only ever started when he looked at his
            // phone. Retry at once instead. retryDelayFor still caps this at two
            // attempts, so a dead source falls through to the skip-or-stop path
            // below instead of spinning.
            Promise.resolve().then(retry);
          } else {
            retryTimer.current = setTimeout(retry, retryDelay);
          }
          return;
        }

        consecutiveFailures.current += 1;

        // Still not playable: step over it and keep the music going.
        if (
          shouldAdvanceAfterFailure({
            hasNext: queueRef.current.hasNext,
            skipped: autoSkips.current,
            maximum: MAX_AUTO_SKIPS,
            consecutiveFailures: consecutiveFailures.current,
          }) &&
          sessionFailures.current < MAX_CONSECUTIVE_FAILURES
        ) {
          autoSkips.current += 1;
          sessionFailures.current += 1;
          console.info('[playback] auto-skip', JSON.stringify({ skipped: autoSkips.current, consecutive: consecutiveFailures.current }));
          queueRef.current.next(false);
          bumpQueue();
          persistQueue();
          void loadCurrent({ autoPlay: true, intentAt: options.intentAt });
          return;
        }

        // Stop here. Either nothing is left to play, or several tracks in a row
        // have failed, which is the connection or the source, not this song.
        autoSkips.current = 0;
        failureActive.current = true;
        transition.current.advance(id, 'failed');
        setTransitionState('failed');
        setTransitionFeedback('hidden');
        setPendingTrack(null);
        if (consecutiveFailures.current >= MAX_CONSECUTIVE_FAILURES || sessionFailures.current >= MAX_CONSECUTIVE_FAILURES) {
          sessionFailures.current = 0;
          setError(null);
          setConnectionNotice("Can't reach your music right now. Check your connection, then try again.");
        } else {
          setError(messageFor(err));
        }
      } finally {
        // Every exit from a load gives the transport back. A superseded load
        // used to return without clearing this flag, and from that moment
        // pause, the next track and Smart Continue were all silently dropped
        // for the rest of the process: the audio kept playing and the app
        // looked deaf. The guard keeps a newer load's ownership of the flag.
        if (loadId.current === id) transitioning.current = false;
      }
    },
    [bumpQueue, persistQueue, fillAuto, clearFeedbackTimers, clearBufferingTimers, startFeedbackTimers, scheduleNext]
  );

  const resumeStreamingQueue = useCallback(() => {
    const previous = interruptedQueue.current;
    if (!previous || networkRef.current !== 'online' || LibraryService.getSettings().offlineMode || transitioning.current) return false;
    if (sleepExpired()) return false;
    interruptedQueue.current = null;
    queueRef.current.restore(previous.queue);
    const track = queueRef.current.current;
    if (!track) return false;
    autoSession.current++;
    autoFill.current = null;
    autoManager.current.start(track);
    bumpQueue();
    persistQueue();
    void loadCurrent({ autoPlay: true, startPosition: previous.startPosition });
    return true;
  }, [bumpQueue, loadCurrent, persistQueue]);

  useEffect(() => {
    // Keeping a warm URL young is the same request as warming it, so it asks
    // the same question about metered data.
    preloader.setGate(prefetchAllowed);
  }, []);

  useEffect(() => {
    let alive = true;
    let seenEvent = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const apply = (state: Network.NetworkState) => {
      const next = connectivity(state);
      if (!alive || !next || networkRef.current === next) return;
      const before = networkRef.current;
      networkRef.current = next;
      // A changed connection invalidates every stream URL resolved on the old
      // one: they are bound to the address that requested them.
      void currentNetworkIdentity().then((identity) => streamResolver.setNetworkIdentity(identity));
      setNetworkStatus(next);
      if (timer) clearTimeout(timer);
      const back = before === 'offline' && next === 'online';
      setReconnected(back);
      if (next === 'offline') preloader.cancel();
      if (back) {
        timer = setTimeout(() => setReconnected(false), 2600);
        // If a saved song is playing, let it finish rather than cutting it off.
        // With no saved song and an active failure, resume the interrupted request now.
        if (failureActive.current) resumeStreamingQueue();
      }
    };
    const subscription = Network.addNetworkStateListener((state) => { seenEvent = true; apply(state); });
    void Network.getNetworkStateAsync().then((state) => { if (!seenEvent) apply(state); }).catch(() => undefined);
    return () => { alive = false; subscription.remove(); if (timer) clearTimeout(timer); };
  }, [resumeStreamingQueue]);

  // ---- engine wiring ----------------------------------------------------

  useEffect(() => {
    playbackEngine.on('onStatus', (s) => {
      statusRef.current = s;
      if (!transitioning.current) {
        setStatus(s);
        if (!failureActive.current) {
          setTransitionState(s.isPlaying ? 'playing' : s.isBuffering ? 'buffering' : s.isLoaded ? 'paused' : 'idle');
        }
        if (!failureActive.current && s.isBuffering && !s.isPlaying && bufferingSince.current === null) {
          bufferingSince.current = Date.now();
          bufferingTimers.current = [
            setTimeout(() => {
              if (bufferingSince.current !== null && !transitioning.current) {
                setTransitionFeedback('preparing');
              }
            }, PREPARING_FEEDBACK_MS),
            setTimeout(() => {
              if (bufferingSince.current !== null && !transitioning.current) {
                setTransitionFeedback('long');
              }
            }, LONG_WAIT_FEEDBACK_MS),
          ];
        } else if ((!s.isBuffering || s.isPlaying) && bufferingSince.current !== null) {
          clearBufferingTimers();
          setTransitionFeedback('hidden');
        }
      }
    });

    // The native player moved to the next song by itself. Nothing here starts
    // audio: it is already playing. This is the queue catching up.
    playbackEngine.on('onNativeAdvance', (trackId: string) => {
      const queue = queueRef.current;
      const known = queue.items.find((item) => item.id === trackId)
        ?? queue.upcoming.find((item) => item.id === trackId)
        ?? null;
      if (!known) return;
      queue.jumpTo(known.id);
      bumpQueue();
      persistQueue();
      transitioning.current = false;
      loadingTrackId.current = null;
      setPendingTrack(null);
      setIsLoading(false);
      setTransitionState('playing');
      setTransitionFeedback('hidden');
      setCurrentTrack(known);
      confirmedTrack.current = known;
      historyWrittenFor.current = null;
      LibraryService.recordPlay(known);
      autoManager.current.advance(known);
      scheduleNext();
      void fillAuto();
    });

    playbackEngine.on('onComplete', () => {
      // Every branch below writes to the same record, so a song that ends with
      // nothing following it says which branch stopped it. This is the only way
      // to tell "the end never arrived" from "the app decided not to advance".
      beginEndOfSong({
        at: Date.now(),
        appState: appStateNow(),
        fired: true,
        trackId: confirmedTrack.current?.id ?? null,
        nextTrackId: null,
        nextReason: null,
        resolved: false,
        resolveError: null,
        started: null,
        problemAt: lastPlaybackProblemAt(),
      });
      if (transitioning.current) {
        noteEndOfSong({ nextReason: 'a load was already in flight' });
        return;
      }
      if (sleepExpired()) {
        noteEndOfSong({ nextReason: 'the sleep timer had run out' });
        return;
      }
      if (!stopAtEndRef.current && resumeStreamingQueue()) {
        noteEndOfSong({ nextReason: 'refilled the queue from the provider' });
        return;
      }
      if (LibraryService.getSettings().offlineMode) {
        if (queueRef.current.repeat === 'one') {
          noteEndOfSong({ nextTrackId: queueRef.current.current?.id ?? null, nextReason: 'repeat one' });
          void loadCurrent({ autoPlay: true });
          return;
        }
        const snapshot = queueRef.current.snapshot();
        const nextLocal = queueRef.current.upcoming.find((track) => offlineMediaService.isAvailable(track))
          ?? (queueRef.current.repeat === 'all' ? snapshot.order?.map((index) => snapshot.tracks[index]).find((track) => offlineMediaService.isAvailable(track)) : undefined);
        if (!nextLocal) {
          noteEndOfSong({ nextReason: 'offline mode and no downloaded song was next' });
          return;
        }
        noteEndOfSong({ nextTrackId: nextLocal.id, nextReason: 'offline mode, next downloaded song' });
        queueRef.current.jumpTo(nextLocal.id);
        bumpQueue();
        persistQueue();
        void loadCurrent({ autoPlay: true });
        return;
      }
      // `auto` so repeat-one replays rather than advances.
      const nextTrack = queueRef.current.next(true);
      bumpQueue();
      persistQueue();

      if (!nextTrack) {
        noteEndOfSong({ nextReason: 'the queue had nothing next, asked the provider to fill it' });
        const completedId = queueRef.current.current?.id;
        const session = autoSession.current;
        void fillAuto().then(() => {
          if (session !== autoSession.current || queueRef.current.current?.id !== completedId) return;
          if (stopAtEndRef.current || sleepExpired()) {
            noteEndOfSong({ nextReason: 'stopped after the refill' });
            return;
          }
          const filled = queueRef.current.next(true);
          if (filled) {
            noteEndOfSong({ nextTrackId: filled.id, nextReason: 'the refill found a next song' });
            bumpQueue();
            persistQueue();
            void loadCurrent({ autoPlay: true });
          } else {
            noteEndOfSong({ nextReason: 'the queue was still empty after a refill' });
          }
        });
        return;
      }
      noteEndOfSong({ nextTrackId: nextTrack.id });
      void loadCurrent({ autoPlay: true });
    });

    playbackEngine.on('onError', (e) => {
      const native = e instanceof AppError ? e : toAppError(e, 'playback_failed');
      // Recorded before the transition guard: a native error that lands during
      // a load is still the reason the track did not play, and it must not
      // disappear just because the load is in flight.
      recordPlaybackProblem({ phase: 'native', kind: native.kind, detail: native.detail ?? native.message ?? null, at: Date.now() });
      noteEndOfSong({ problemAt: Date.now(), resolveError: native.detail ?? native.message ?? null });
      if (transitioning.current) {
        console.info('[playback] native error during load', native.kind);
        return;
      }
      clearBufferingTimers();
      if (networkRef.current === 'offline' && queueRef.current.current?.id === confirmedTrack.current?.id) {
        void loadCurrent({ autoPlay: true, startPosition: statusRef.current.position });
        return;
      }
      failureActive.current = true;
      setIsLoading(false);
      setTransitionState('failed');
      setTransitionFeedback('failed');
      setPendingTrack(confirmedTrack.current);
      setError(messageFor(e instanceof AppError ? e : toAppError(e, 'playback_failed')));
    });

    return () => {
      clearFeedbackTimers();
      clearBufferingTimers();
      activeTiming.current?.finish('superseded');
      transition.current.reset();
      preloader.cancel();
      void playbackEngine.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- startup: restore library, settings, queue and position -----------

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        // One failing subsystem must not cost the others: a failed offline
        // library used to take the queue restore down with it, so the app
        // opened with no queue and no explanation.
        const startup = await Promise.allSettled([MusicService.init(), LibraryService.load(), offlineMediaService.init()]);
        if (cancelled) return;
        const offlineStart = startup[2];
        if (offlineStart.status === 'rejected' && __DEV__) {
          console.log('[offline] library did not load', String(offlineStart.reason));
        }
        void downloadManager.recoverInterrupted();

        const settings = LibraryService.getSettings();
        lastAutoEnabled.current = settings.autoplayRelated;
        lastOfflineEnabled.current = settings.offlineMode;
        endpointSource.setEndpoints(settings.resolverEndpoints);

        playbackEngine.setVolume(settings.volume);
        setVolumeState(settings.volume);
        void playbackEngine.configure();

        const snapshot = await readJson<QueueSnapshot>(STORAGE_KEYS.queue, EMPTY_QUEUE);
        if (cancelled) return;

        if (snapshot.tracks?.length) {
          queueRef.current.restore(snapshot);
          bumpQueue();

          const restored = queueRef.current.current;
          if (restored) {
            // Restore the track and its position, but never auto-play on
            // launch -- starting audio unprompted is hostile.
            const saved = await LibraryService.getSavedPlayback();
            if (cancelled) return;

            setCurrentTrack(restored);
            setTransitionState('paused');
            confirmedTrack.current = restored;
            lastAttempt.current = {
              track: restored,
              position: saved.trackId === restored.id ? saved.position : 0,
            };
          }
        }
      } catch {
        // A corrupt restore must never prevent the app from starting.
      } finally {
        if (!cancelled) setIsReady(true);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- persist playback position ---------------------------------------

  // Position ticks ~4x a second but is persisted in whole seconds, so only
  // react when the second actually changes.
  const positionSecond = Math.floor(status.position);

  useEffect(() => {
    if (!currentTrack || playbackEngine.trackId !== currentTrack.id || !status.isPlaying) return;
    LibraryService.savePlayback(currentTrack.id, positionSecond);

    // A listen is logged once, mid-playback, not on tap and not on finish --
    // so skipping away early leaves no trace, and a track abandoned near the
    // end still counts.
    if (historyWrittenFor.current === loadId.current) return;

    const trackDuration = status.duration || currentTrack.duration || 0;

    const threshold = Math.min(
      HISTORY_MIN_SECONDS,
      trackDuration > 0 ? trackDuration * HISTORY_MIN_RATIO : HISTORY_MIN_SECONDS
    );

    if (positionSecond >= threshold && positionSecond > 0) {
      historyWrittenFor.current = loadId.current;
      LibraryService.recordListen(currentTrack);
      if (__DEV__) console.log('[history] logged', currentTrack.title);
    }
  }, [currentTrack, positionSecond, status.duration]);

  // ---- the native media card -------------------------------------------

  // The module's player reports its own status, and the engine turns it into
  // the shape it already handles, so the queue, the card and the resume
  // position do not care which player is behind them.
  useEffect(() => onNativePlayerStatus((status) => playbackEngine.handleNativeStatus(status)), []);

  // A song that actually starts finishes the end-of-song record: that is the
  // fact that separates "it chose the next song" from "it played the next song".
  useEffect(() => {
    if (!status.isPlaying) return;
    noteEndOfSong({ started: true, resolved: true });
  }, [status.isPlaying]);

  // Which player owns the audio. Changing it mid-song reloads the song on the
  // new owner at the position it had reached, so flipping the switch never
  // leaves him in silence.
  useEffect(() => {
    const apply = () => {
      const wanted = LibraryService.getSettings().nativePlayback === true && hasNativePlayer();
      const wasNative = playbackEngine.isUsingNativePlayer();
      playbackEngine.setNativePlayback(wanted);
      if (wasNative === wanted) return;
      const track = confirmedTrack.current;
      if (!track) return;
      void loadCurrent({ autoPlay: statusRef.current.isPlaying, startPosition: statusRef.current.position });
    };
    apply();
    return LibraryService.subscribe(apply);
  }, [loadCurrent]);

  // The switch decides which card is in charge. Reading it here means the
  // engine can gate itself without importing the library service.
  useEffect(() => {
    // The card is also the lock screen for the native player, so while the
    // native player owns the audio the card is on even if he turned the card
    // off: without it there would be no lock screen at all. A card that has
    // already failed itself is left alone rather than retried on every tick.
    const apply = () => {
      const settings = LibraryService.getSettings();
      setNativeMediaCardEnabled(nativeCardWanted(settings, getNativeCardFailure()));
    };
    apply();
    return LibraryService.subscribe(apply);
  }, []);

  // Push state to the card while it is the one in charge. The position is the
  // one the player reports, so the bar moves with the audio instead of with a
  // guess.
  //
  // Artwork is the exception: Android draws the card and fetches the cover
  // itself, and a remote URL often never arrives there, which is how the card
  // ended up showing the app icon. So the card gets the cached file the lock
  // screen already uses, fetched once per cover, and a song with no art at all
  // is the only case that falls back to the icon.
  const cardArtwork = useRef<{ trackId: string; uri: string } | null>(null);
  const cardTrackId = useRef<string | null>(null);
  cardTrackId.current = currentTrack?.id ?? null;
  useEffect(() => {
    // The same switch the publish itself checks. Reading the saved setting
    // here instead meant a phone with the card switch saved off published
    // nothing at all, even though the native player had switched the card on.
    if (!isNativeMediaCardEnabled()) return;
    const source = trackCardSource(currentTrack, { isPlaying: status.isPlaying, position: status.position, duration: status.duration }, {
      hasNext: queueRef.current.hasNext,
      hasPrevious: queueRef.current.hasPrevious,
    });
    if (!source) {
      publishNativeCard(null);
      return;
    }
    const trackId = source.mediaId ?? '';
    const known = cardArtwork.current?.trackId === trackId ? cardArtwork.current.uri : null;
    publishNativeCard(known ? { ...source, artworkUri: known } : source);
    if (known || !source.artworkUri) return;
    const remote = source.artworkUri;
    void cardArtworkUri(remote).then((uri) => {
      // A newer song may have taken over while the cover was downloading.
      if (!uri || uri === remote || cardTrackId.current !== trackId) return;
      cardArtwork.current = { trackId, uri };
      publishNativeCard({ ...source, artworkUri: uri });
    });
  }, [currentTrack, status.isPlaying, positionSecond, queueVersion]);

  // Flush pending writes when the app goes to the background or the tab closes.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      // The engine records where the app was when a song ended; it cannot ask
      // react-native itself without dragging it into tests and web.
      playbackEngine.setAppBackgrounded(state === 'background' || state === 'inactive');
      if (state === 'background' || state === 'inactive') void flushWrites();
    });
    const initialAppState = appStateNow();
    playbackEngine.setAppBackgrounded(initialAppState === 'background' || initialAppState === 'inactive');

    let onHide: (() => void) | undefined;
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      onHide = () => void flushWrites();
      window.addEventListener('pagehide', onHide);
    }

    return () => {
      sub.remove();
      if (onHide && typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onHide);
      }
    };
  }, []);

  // ---- actions ----------------------------------------------------------

  const playTrack = useCallback(
    (track: Track, context?: { tracks?: Track[]; label?: string; candidates?: Track[]; query?: string }) => {
      if (transitioning.current && loadingTrackId.current === track.id) return;
      interruptedQueue.current = null;
      // A new selection is a new session: what he removed from the last queue
      // is fair game again.
      removedThisSession.current.clear();
      nextIntent.current++;
      sessionFailures.current = 0;
      refreshAfterNext.current = false;
      const intentAt = Date.now();
      autoSession.current++;
      autoFill.current = null;
      autoManager.current.start(track, context?.candidates, context?.query);
      const list = context?.tracks?.some((item) => item.id === track.id) ? context.tracks : [track];
      const startIndex = Math.max(
        0,
        list.findIndex((t) => t.id === track.id)
      );

      queueRef.current.setTracks(list, startIndex, context?.label ?? '');
      if (LibraryService.getSettings().autoplayRelated && !LibraryService.getSettings().offlineMode && context?.label !== DOWNLOADS_ORIGIN && !stopAtEndRef.current) {
        queueRef.current.add(autoManager.current.immediate(
          new Set(queueRef.current.items.map((item) => item.id)),
          { ...signals(), excludedSongKeys: new Set(queueRef.current.items.map(logicalSongKey)) }
        ));
      }
      bumpQueue();
      persistQueue();

      void loadCurrent({ autoPlay: true, intentAt });
      void fillAuto();
    },
    [bumpQueue, fillAuto, loadCurrent, persistQueue, signals]
  );

  const togglePlayPause = useCallback(() => {
    const track = queueRef.current.current ?? currentTrack;
    if (!track) return;
    // Decide from the engine's live status, never from the React copy. While a
    // load is in flight the status handler deliberately stops updating React
    // state so the transition UI is not clobbered, which means the React copy
    // can say "not playing" while audio is coming out of the speaker. Trusting
    // it turned a pause press into a play press, so the song kept playing and
    // pressing again did the same thing.
    const playing = statusRef.current.isPlaying;
    const note = (decided: 'pause' | 'play' | 'load' | 'ignored') => recordTransportPress({
      at: Date.now(),
      decided,
      uiPlaying: status.isPlaying,
      enginePlaying: playing,
      transitioning: transitioning.current,
      source: 'app',
    });
    if (transitioning.current) {
      // A pause is always the user's to make, even mid-load. Play waits for
      // the load; stop does not.
      if (playing) playbackEngine.pause();
      note(playing ? 'pause' : 'ignored');
      return;
    }
    // Restored-but-never-loaded track: the first press starts it.
    if (playbackEngine.trackId !== track.id) {
      if (!queueRef.current.current) {
        queueRef.current.setTracks([track], 0, '');
        bumpQueue();
      }
      note('load');
      void loadCurrent({
        autoPlay: true,
        startPosition: lastAttempt.current?.position ?? 0,
      });
      return;
    }

    note(playing ? 'pause' : 'play');
    if (playing) playbackEngine.pause();
    else playbackEngine.play();
  }, [bumpQueue, currentTrack, loadCurrent, status.isPlaying]);

  const next = useCallback(async () => {
    const intent = ++nextIntent.current;
    const intentAt = Date.now();
    if (LibraryService.getSettings().offlineMode) {
      const snapshot = queueRef.current.snapshot();
      const nextLocal = queueRef.current.upcoming.find((track) => offlineMediaService.isAvailable(track))
        ?? (queueRef.current.repeat !== 'off' ? snapshot.order?.map((index) => snapshot.tracks[index]).find((track) => offlineMediaService.isAvailable(track)) : undefined);
      if (!nextLocal) return;
      queueRef.current.jumpTo(nextLocal.id);
      bumpQueue();
      persistQueue();
      void loadCurrent({ autoPlay: true, intentAt });
      return;
    }
    if (!transitioning.current && statusRef.current.isPlaying && statusRef.current.position < 10 && confirmedTrack.current) {
      sessionSkippedIds.current.add(confirmedTrack.current.id);
      autoManager.current.noteSkip(confirmedTrack.current);
      refreshAfterNext.current = true;
    }
    const session = autoSession.current;
    // Advance from the queue we already hold. The network top-up must never sit
    // between a system transport press and the track changing, and a press must
    // never end in a silent no-op.
    const nextTrack = queueRef.current.next(false);
    bumpQueue();
    persistQueue();

    if (!nextTrack) {
      refreshAfterNext.current = false;
      // Nothing after this track: restart it, which is visible, and refill the
      // queue in the background so the next press has somewhere to go.
      void playbackEngine.seekTo(0);
      if (!queueRef.current.hasNext || queueRef.current.autoUpcoming.length < AUTO_QUEUE_LOW_WATER) void fillAuto();
      return;
    }
    if (session !== autoSession.current || intent !== nextIntent.current) return;
    if (!queueRef.current.hasNext || queueRef.current.autoUpcoming.length < AUTO_QUEUE_LOW_WATER) void fillAuto();
    // Consecutive presses in one JS turn coalesce into the latest selection.
    Promise.resolve().then(() => {
      if (intent === nextIntent.current) void loadCurrent({ autoPlay: true, intentAt });
    });
  }, [bumpQueue, fillAuto, loadCurrent, persistQueue]);

  const previous = useCallback(() => {
    nextIntent.current++;
    if (LibraryService.getSettings().offlineMode) {
      if (!transitioning.current && statusRef.current.position > 3) {
        void playbackEngine.seekTo(0);
        return;
      }
      const snapshot = queueRef.current.snapshot();
      const ordered = (snapshot.order ?? snapshot.tracks.map((_, index) => index)).map((index) => snapshot.tracks[index]);
      const prior = ordered.slice(0, snapshot.position ?? 0).reverse().find((track) => offlineMediaService.isAvailable(track))
        ?? (queueRef.current.repeat === 'all' ? [...ordered].reverse().find((track) => offlineMediaService.isAvailable(track)) : undefined);
      if (!prior) { void playbackEngine.seekTo(0); return; }
      queueRef.current.jumpTo(prior.id);
      bumpQueue();
      persistQueue();
      void loadCurrent({ autoPlay: true });
      return;
    }
    if (transitioning.current) {
      const previousTrack = queueRef.current.previous();
      if (previousTrack) {
        bumpQueue();
        persistQueue();
        void loadCurrent({ autoPlay: true, intentAt: Date.now() });
      }
      return;
    }
    // Standard behaviour: restart the track if we are more than 3s in.
    if (statusRef.current.position > 3) {
      void playbackEngine.seekTo(0);
      return;
    }

    const prevTrack = queueRef.current.previous();
    bumpQueue();
    persistQueue();

    if (!prevTrack) {
      // First track, no repeat: just restart from the beginning.
      void playbackEngine.seekTo(0);
      return;
    }
    void loadCurrent({ autoPlay: true });
  }, [bumpQueue, loadCurrent, persistQueue]);

  useEffect(() => {
    playbackEngine.on('onNext', () => { void next(); });
    playbackEngine.on('onPrevious', previous);
    // These only fire when the native session could not carry out the request,
    // so they are a fallback rather than a second opinion on the same tap.
    playbackEngine.on('onTransportPlay', () => playbackEngine.play());
    playbackEngine.on('onTransportPause', () => playbackEngine.pause());
    playbackEngine.on('onTransportToggle', () => togglePlayPause());
    // Presses the card could not answer itself, previous above all. The module
    // forwarded them to nobody: the old listener only ever watched expo-audio's
    // player, so a previous press on the card did nothing at all.
    const stopNativeTransport = onNativeTransport((command) => {
      if (command === 'next') void next();
      else if (command === 'previous') previous();
      else if (command === 'togglePlayPause') togglePlayPause();
      else if (command === 'play') playbackEngine.play();
      else if (command === 'pause') playbackEngine.pause();
      else if (command.startsWith('seek:')) {
        const ms = Number(command.slice('seek:'.length));
        if (Number.isFinite(ms)) void playbackEngine.seekTo(ms / 1000);
      }
    });
    return () => stopNativeTransport();
  }, [next, previous, togglePlayPause]);

  const seekTo = useCallback((seconds: number) => {
    void playbackEngine.seekTo(seconds);
  }, []);

  /**
   * Relative seek, matching the +/-10s the lock screen offers.
   * Clamped to the track so it cannot run past either end.
   */
  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const { duration, position } = statusRef.current;
      const total = duration || currentTrack?.duration || 0;
      const target = position + deltaSeconds;
      const clamped = total > 0 ? Math.min(total, Math.max(0, target)) : Math.max(0, target);
      void playbackEngine.seekTo(clamped);
    },
    [currentTrack?.duration]
  );

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    playbackEngine.setVolume(clamped);
    setVolumeState(clamped);
    LibraryService.updateSettings({ volume: clamped });
  }, []);

  const setSleepTimer = useCallback((minutes: number | null) => {
    const wasStopping = stopAtEndRef.current;
    sleepTimerUntil.current = minutes === null ? null : Date.now() + minutes * 60000;
    stopAtEndRef.current = false;
    setStopAtEndState(false);
    playbackEngine.setSleepTimer(minutes);
    if (wasStopping) void fillAuto();
  }, [fillAuto]);

  const setStopAtEndOfQueue = useCallback((enabled: boolean) => {
    stopAtEndRef.current = enabled;
    setStopAtEndState(enabled);
    if (enabled) {
      autoManager.current.cancel();
      autoFill.current = null;
      queueRef.current.clearAutoUpcoming();
      bumpQueue();
      persistQueue();
      scheduleNext();
    } else void fillAuto();
  }, [bumpQueue, fillAuto, persistQueue, scheduleNext]);

  const retry = useCallback(() => {
    const attempt = lastAttempt.current;
    if (!attempt) return;

    nextIntent.current++;
    setError(null);
    setConnectionNotice(null);
    quietRetries.current = 0;
    consecutiveFailures.current = 0;
    autoSkips.current = 0;
    MusicService.invalidateStream(attempt.track);
    void loadCurrent({ autoPlay: true, startPosition: attempt.position });
  }, [loadCurrent]);

  const clearError = useCallback(() => {
    failureActive.current = false;
    setError(null);
    setTransitionFeedback('hidden');
    setPendingTrack(null);
    setTransitionState(playbackEngine.getStatus().isPlaying ? 'playing' : 'paused');
  }, []);

  // ---- queue operations -------------------------------------------------

  const addToQueue = useCallback(
    (tracks: Track | Track[]) => {
      const wasEmpty = queueRef.current.length === 0;
      const manual = (Array.isArray(tracks) ? tracks : [tracks]).map((track) =>
        track.isAutoSuggested ? { ...track, isAutoSuggested: false } : track
      ).filter((track) => !LibraryService.getSettings().offlineMode || offlineMediaService.isAvailable(track));
      if (!manual.length) return false;
      const added = queueRef.current.add(manual);
      if (!added) return false;
      autoManager.current.noteManual(manual);
      bumpQueue();
      persistQueue();

      if (wasEmpty) void loadCurrent({ autoPlay: true });
      else scheduleNext();
      if (!wasEmpty) refreshAuto();
      return true;
    },
    [bumpQueue, loadCurrent, persistQueue, refreshAuto, scheduleNext]
  );

  const playNextInQueue = useCallback(
    (tracks: Track | Track[]) => {
      const wasEmpty = queueRef.current.length === 0;
      const manual = (Array.isArray(tracks) ? tracks : [tracks]).map((track) =>
        track.isAutoSuggested ? { ...track, isAutoSuggested: false } : track
      ).filter((track) => !LibraryService.getSettings().offlineMode || offlineMediaService.isAvailable(track));
      if (!manual.length) return;
      queueRef.current.playNext(manual);
      autoManager.current.noteManual(manual);
      bumpQueue();
      persistQueue();

      if (wasEmpty) void loadCurrent({ autoPlay: true });
      else scheduleNext();
      if (!wasEmpty) refreshAuto();
    },
    [bumpQueue, loadCurrent, persistQueue, refreshAuto, scheduleNext]
  );

  const removeFromQueue = useCallback(
    (trackId: string) => {
      const removedAuto = queueRef.current.autoUpcoming.find((track) => track.id === trackId);
      if (removedAuto) autoManager.current.noteSkip(removedAuto);
      noteRemoved(removedThisSession.current, trackId);
      const removedCurrent = queueRef.current.remove(trackId);
      bumpQueue();
      persistQueue();

      // Removing the playing track slides the next one into its place.
      if (removedCurrent) {
        if (queueRef.current.current) void loadCurrent({ autoPlay: true });
        else void loadCurrent();
      } else if (removedAuto) refreshAuto();
    },
    [bumpQueue, loadCurrent, persistQueue, refreshAuto]
  );

  const removeManualUpcoming = useCallback((trackId: string): boolean => {
    if (!queueRef.current.removeManualUpcoming(trackId)) return false;
    noteRemoved(removedThisSession.current, trackId);
    bumpQueue();
    persistQueue();
    scheduleNext();
    return true;
  }, [bumpQueue, persistQueue, scheduleNext]);

  const reorderQueue = useCallback(
    (trackId: string, toManualIndex: number): boolean => {
      if (!queueRef.current.moveManualUpcoming(trackId, toManualIndex)) return false;
      bumpQueue();
      persistQueue();
      scheduleNext();
      return true;
    },
    [bumpQueue, persistQueue, scheduleNext]
  );

  const removeUpcoming = useCallback((trackId: string): boolean => {
    const autoTrack = queueRef.current.autoUpcoming.find((track) => track.id === trackId);
    const origin = queueRef.current.removeUpcoming(trackId);
    if (!origin) return false;
    if (autoTrack) autoManager.current.noteSkip(autoTrack);
    noteRemoved(removedThisSession.current, trackId);
    bumpQueue();
    persistQueue();
    scheduleNext();
    if (origin === 'smartContinue') refreshAuto();
    return true;
  }, [bumpQueue, persistQueue, refreshAuto, scheduleNext]);

  const moveUpcoming = useCallback((trackId: string, toUpcomingIndex: number): boolean => {
    const moved = queueRef.current.moveUpcoming(trackId, toUpcomingIndex);
    if (!moved) return false;
    const track = queueRef.current.manualUpcoming.find((item) => item.id === trackId);
    if (track) autoManager.current.noteManual([track]);
    bumpQueue();
    persistQueue();
    scheduleNext();
    return true;
  }, [bumpQueue, persistQueue, scheduleNext]);

  const clearQueue = useCallback(() => {
    queueRef.current.clearManualUpcoming();
    bumpQueue();
    persistQueue();
    scheduleNext();
  }, [bumpQueue, persistQueue, scheduleNext]);

  const jumpTo = useCallback(
    (trackId: string) => {
      const track = queueRef.current.jumpTo(trackId);
      if (!track) return;

      nextIntent.current++;
      bumpQueue();
      persistQueue();
      void loadCurrent({ autoPlay: true });
    },
    [bumpQueue, loadCurrent, persistQueue]
  );

  const toggleShuffle = useCallback(() => {
    queueRef.current.toggleShuffle();
    bumpQueue();
    persistQueue();
    scheduleNext();
  }, [bumpQueue, persistQueue, scheduleNext]);

  const cycleRepeat = useCallback(() => {
    queueRef.current.cycleRepeat();
    bumpQueue();
    persistQueue();
  }, [bumpQueue, persistQueue]);

  // ---- context values ---------------------------------------------------

  const queueSnapshot = useMemo(
    () => ({
      items: queueRef.current.items,
      upcoming: queueRef.current.upcoming,
      upcomingEntries: queueRef.current.upcomingEntries,
      manualUpcoming: queueRef.current.manualUpcoming,
      contextUpcoming: queueRef.current.contextUpcoming,
      autoUpcoming: queueRef.current.autoUpcoming,
      context: queueRef.current.context,
      isPreparingAuto,
      streamFormat,
      queueFillNotice,
      pendingTrack,
      shuffle: queueRef.current.shuffle,
      repeat: queueRef.current.repeat,
      hasNext: queueRef.current.hasNext,
      hasPrevious: queueRef.current.hasPrevious,
    }),
    // queueVersion is the explicit invalidation signal for the mutable Queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queueVersion, isPreparingAuto, queueFillNotice, pendingTrack]
  );

  // Prefer the source-reported duration, falling back to provider metadata
  // so the scrubber is usable before the stream reports one.
  const duration = status.duration || currentTrack?.duration || 0;

  const connectionBar = networkStatus === 'offline'
    ? (usingDownload ? 'Offline · Playing from Downloads' : 'Offline')
    : reconnected ? 'Back online' : null;

  const value = useMemo<PlayerContextType>(
    () => ({
      currentTrack,
      isPlaying: status.isPlaying,
      playTrack,
      togglePlayPause,

      isLoading,
      isBuffering: status.isBuffering,
      error,
      clearError,
      retry,
      connectionNotice,
      connectionBar,

      duration,
      volume,
      setVolume,
      sleepTimerExpiration: status.sleepTimerExpiration || null,
      setSleepTimer,
      stopAtEndOfQueue,
      setStopAtEndOfQueue,
      seekTo,
      seekBy,

      next,
      previous,
      hasNext: queueSnapshot.hasNext,
      hasPrevious: queueSnapshot.hasPrevious,

      queue: queueSnapshot.items,
      upcoming: queueSnapshot.upcoming,
      upcomingEntries: queueSnapshot.upcomingEntries,
      manualUpcoming: queueSnapshot.manualUpcoming,
      contextUpcoming: queueSnapshot.contextUpcoming,
      autoUpcoming: queueSnapshot.autoUpcoming,
      queueContext: queueSnapshot.context,
      isPreparingAuto: queueSnapshot.isPreparingAuto,
      streamFormat,
      startMix: () => { void fillAuto(true); },
      queueFillNotice: queueSnapshot.queueFillNotice,
      pendingTrack: queueSnapshot.pendingTrack,
      transitionState,
      transitionFeedback,
      addToQueue,
      playNext: playNextInQueue,
      removeFromQueue,
      removeManualUpcoming,
      reorderQueue,
      removeUpcoming,
      moveUpcoming,
      clearQueue,
      jumpTo,

      shuffle: queueSnapshot.shuffle,
      toggleShuffle,
      repeat: queueSnapshot.repeat,
      cycleRepeat,

      isReady,
      canPlayCurrent: currentTrack ? MusicService.canPlay(currentTrack) : false,
    }),
    [
      currentTrack,
      status.isPlaying,
      status.isBuffering,
      playTrack,
      togglePlayPause,
      isLoading,
      error,
      clearError,
      retry,
      connectionNotice,
      connectionBar,
      duration,
      volume,
      setVolume,
      status.sleepTimerExpiration,
      setSleepTimer,
      stopAtEndOfQueue,
      setStopAtEndOfQueue,
      seekTo,
      seekBy,
      next,
      previous,
      queueSnapshot,
      transitionState,
      transitionFeedback,
      addToQueue,
      playNextInQueue,
      removeFromQueue,
      removeManualUpcoming,
      reorderQueue,
      removeUpcoming,
      moveUpcoming,
      clearQueue,
      jumpTo,
      toggleShuffle,
      cycleRepeat,
      isReady,
    ]
  );

  const progressValue = useMemo(
    () => ({ position: status.position, duration }),
    [status.position, duration]
  );

  return (
    <PlayerContext.Provider value={value}>
      <ProgressContext.Provider value={progressValue}>{children}</ProgressContext.Provider>
    </PlayerContext.Provider>
  );
};

export const usePlayer = () => {
  const context = useContext(PlayerContext);
  if (context === undefined) {
    throw new Error('usePlayer must be used within a PlayerProvider');
  }
  return context;
};

/** Subscribe to playback position without re-rendering on every other change. */
export const useProgress = () => useContext(ProgressContext);

