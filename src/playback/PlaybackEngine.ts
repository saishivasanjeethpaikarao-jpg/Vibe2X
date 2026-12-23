import { Platform } from 'react-native';
import {
  AudioPlayer,
  createAudioPlayer,
  setAudioModeAsync,
  setIsAudioActiveAsync,
} from 'expo-audio';
import { appError, toAppError } from '../core/errors';
import { isNativeMediaCardEnabled } from './nativeMediaCard';
import { beginEndOfSong, recordPlaybackProblem } from './diagnostics';
import { setAppInBackground } from '../core/appVisibility';
import { localArtworkUri } from './lockScreenArtwork';
import {
  hasNativePlayer,
  nativePlayerLoad,
  nativePlayerPause,
  nativePlayerPlay,
  nativePlayerSeek,
  nativePlayerSetVolume,
  nativePlayerStatus,
  nativePlayerStop,
  nativeStatusToEngineStatus,
} from './nativePlayer';
import { ResolvedStream, Track } from '../core/types';

export type PlaybackStatus = {
  isPlaying: boolean;
  isBuffering: boolean;
  isLoaded: boolean;
  /** Seconds. */
  position: number;
  /** Seconds; 0 until the source reports one. */
  duration: number;
  volume: number;
  sleepTimerExpiration: number | null;
};

export const IDLE_STATUS: PlaybackStatus = {
  isPlaying: false,
  isBuffering: false,
  isLoaded: false,
  position: 0,
  duration: 0,
  volume: 1,
  sleepTimerExpiration: null,
};

type EngineEvents = {
  onStatus: (status: PlaybackStatus) => void;
  /** The current track played through to its end. */
  onComplete: () => void;
  /**
   * The native player started a new song by itself, with no JavaScript tick.
   * JS reconciles its queue to this when it next runs.
   */
  onNativeAdvance: (trackId: string) => void;
  /** Playback failed for the loaded track. */
  onError: (error: unknown) => void;
  /** Android media-session transport requests; ordering stays in usePlayer. */
  onNext: () => void;
  onPrevious: () => void;
  /**
   * The system asked to play or pause and the native session could not do it
   * itself (its player reference was gone). The controller acts instead.
   */
  onTransportPlay: () => void;
  onTransportPause: () => void;
  onTransportToggle: () => void;
};

/**
 * Wraps expo-audio behind a small imperative interface.
 *
 * The engine is intentionally ignorant of queues, providers and the UI: it
 * plays one resolved stream at a time and reports what happened. Everything
 * about *which* track plays next lives in the controller above it.
 */
export class PlaybackEngine {
  private player: AudioPlayer | null = null;
  private subscription: { remove: () => void } | null = null;
  private transportSubscription: { remove: () => void } | null = null;
  private listeners: Partial<EngineEvents> = {};

  private status: PlaybackStatus = { ...IDLE_STATUS };
  private currentTrackId: string | null = null;
  private desiredVolume = 1;
  private sleepTimerExpirationTime: number | null = null;

  /** Guards against a stalled load leaving the UI spinning forever. */
  private loadTimer: ReturnType<typeof setTimeout> | null = null;
  /** Set while we are swapping sources, so stale status events are ignored. */
  private loadToken = 0;
  private pendingActivation: { token: number; resolve: () => void; reject: (error: Error) => void } | null = null;
  private activeMilestone: {
    token: number;
    callback: (stage: 'nativeLoadStart' | 'nativeReady' | 'firstPlaying') => void;
    ready: boolean;
  } | null = null;
  private completionFired = false;
  /** True once THIS load has actually reported playing, so a stale completion cannot fire. */
  private tokenPlayed = false;
  /**
   * Whether this load's stale completion has already been written down. A
   * stale flag can repeat on every status tick until the new source reports,
   * and each repeat would otherwise rewrite the same record. Reporting is
   * latched; the completion itself never is.
   */
  private staleCompletionReported = false;

  private configured = false;
  /** Whether the media session/notification is currently attached. */
  /**
   * Whether the app is out of sight.
   *
   * Set by the app's own AppState listener rather than read here, so this
   * engine keeps working in tests and on web where there is no AppState.
   */
  private appBackgrounded = false;

  setAppBackgrounded(value: boolean): void {
    this.appBackgrounded = value;
    // One place records it, so the http client and the retry path do not each
    // need their own AppState listener.
    setAppInBackground(value);
  }

  /** Whether playback should go through the module's own player. */
  private useNativePlayer = false;
  /** Whether the current load actually went to the native player. */
  private nativePlaying = false;

  /**
   * True while the native player holds a resolved next song and will start it
   * itself at the end of this one.
   *
   * Exactly one path may advance the queue. When the player is armed it owns
   * the transition, and the JavaScript completion must stay out of it: both
   * running meant the same song was loaded twice, once by the player and once
   * from here, and the queue was reset while the player was mid-transition.
   */
  private nativeNextArmed = false;

  /** Told by the app whenever the native player is or is not holding a next song. */
  setNativeNextArmed(value: boolean): void {
    this.nativeNextArmed = value;
  }

  isNativeNextArmed(): boolean {
    return this.nativeNextArmed;
  }

  /**
   * Choose who owns the audio.
   *
   * One owner at a time. Turning the native player on stops expo-audio's player
   * and drops its lock screen session, so two players never both claim to be
   * the thing that is playing; turning it off lets the native player go and
   * leaves expo-audio exactly as it was.
   */
  setNativePlayback(enabled: boolean): void {
    const next = enabled && hasNativePlayer();
    if (this.useNativePlayer === next) return;
    this.useNativePlayer = next;
    if (next) {
      try {
        this.player?.pause();
        this.player?.replace(null);
      } catch {
        // A player that is already gone needs no stopping.
      }
      this.clearLockScreen();
    } else {
      nativePlayerStop();
      this.nativePlaying = false;
      this.nativeNextArmed = false;
    }
  }

  isUsingNativePlayer(): boolean {
    return this.useNativePlayer && hasNativePlayer();
  }

  /**
   * Status from the native player, in the shape the rest of the engine already
   * reads. The completion path is shared, so the queue behaves identically
   * whichever player is behind it.
   */
  handleNativeStatus(raw: Record<string, unknown>): void {
    if (!this.useNativePlayer) return;

    // A player error is the reason a song can be silent, so it must never be
    // swallowed: it goes down the same path as every other playback failure.
    const playerError = typeof raw.error === 'string' ? raw.error : '';
    if (playerError) {
      const detail = typeof raw.errorMessage === 'string' && raw.errorMessage ? `${playerError}: ${raw.errorMessage}` : playerError;
      this.listeners.onError?.(appError('playback_failed', detail));
      return;
    }

    // A different song id from the player means it moved on by itself, which is
    // the whole reason the player lives in the module. JS is told afterwards,
    // not asked first.
    const incoming = typeof raw.trackId === 'string' ? raw.trackId : '';
    if (incoming && incoming !== this.currentTrackId) {
      this.currentTrackId = incoming;
      // The song it was holding has just been used up by the player.
      this.nativeNextArmed = false;
      this.completionFired = false;
      this.tokenPlayed = true;
      this.staleCompletionReported = false;
      this.listeners.onNativeAdvance?.(incoming);
    }

    this.handleStatus(nativeStatusToEngineStatus(raw));
  }

  private lockScreenActive = false;
  /** Track the notification is currently showing. */
  private lockScreenTrack: Track | null = null;
  /** Whether metadata has been re-asserted since playback actually began. */
  private lockScreenSynced = false;

  on<K extends keyof EngineEvents>(event: K, handler: EngineEvents[K]): void {
    this.listeners[event] = handler;
  }

  getStatus(): PlaybackStatus {
    return this.status;
  }

  /**
   * Configure the global audio session: keep playing when the device is
   * silenced or the app is backgrounded.
   */
  async configure(): Promise<void> {
    if (this.configured) return;

    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: true,
        interruptionMode: 'doNotMix',
      });

      // release() deactivates the audio session, and setting the mode does not
      // bring it back. Re-activating explicitly is what lets the engine play
      // again after a teardown.
      await setIsAudioActiveAsync(true);
      this.configured = true;
    } catch {
      // Best effort, and deliberately not latched. This used to mark itself
      // configured before doing the work, so one failed activation after the
      // app was killed left every later press of play loading a stream into a
      // session that was never active: the UI said playing, nothing came out,
      // and nothing said why. The next load retries instead.
      this.configured = false;
    }
  }

  private ensurePlayer(): AudioPlayer {
    if (this.player) return this.player;

    // 250ms keeps the progress bar smooth without flooding React with updates.
    const player = createAudioPlayer(null, { updateInterval: 250 });
    player.volume = this.desiredVolume;

    this.subscription = player.addListener('playbackStatusUpdate', (s) => {
      this.handleStatus(s);
    });
    if (Platform.OS === 'android') {
      // The pinned expo-audio native patch emits only a transport intent. The
      // same JS queue controller handles it as an in-app Next/Previous press.
      const transportPlayer = player as unknown as {
        addListener: (name: 'transportControl', callback: (event: { action?: string }) => void) => { remove: () => void };
      };
      this.transportSubscription = transportPlayer.addListener('transportControl', (event) => {
        if (process.env.EXPO_PUBLIC_PLAYBACK_QA_TIMING === '1') {
          console.info('[Vibe2XTransport] JS command received', event?.action === 'next' ? 'next' : event?.action === 'previous' ? 'previous' : 'unknown');
        }
        const action = event?.action;
        if (action === 'next') this.listeners.onNext?.();
        else if (action === 'previous') this.listeners.onPrevious?.();
        else if (action === 'play') this.listeners.onTransportPlay?.();
        else if (action === 'pause') this.listeners.onTransportPause?.();
        else if (action === 'togglePlayPause') this.listeners.onTransportToggle?.();
      });
    }

    this.player = player;
    return player;
  }

  setSleepTimer(minutes: number | null): void {
    if (minutes === null) {
      this.sleepTimerExpirationTime = null;
    } else {
      this.sleepTimerExpirationTime = Date.now() + minutes * 60000;
    }
    // Force a status emit so UI updates immediately
    this.status.sleepTimerExpiration = this.sleepTimerExpirationTime;
    this.listeners.onStatus?.(this.status);
  }

  private handleStatus(s: any): void {
    // Captured before this update overwrites the status: a completion that
    // arrives while this load has never played is a leftover from the source
    // that was just replaced, not the end of this track.
    const wasPlaying = this.status.isPlaying;
    const playingBefore = this.status.isPlaying;
    const duration = Number.isFinite(s?.duration) && s.duration > 0 ? s.duration : 0;
    const position = Number.isFinite(s?.currentTime) ? Math.max(0, s.currentTime) : 0;

    // A source that has started reporting time is no longer "loading".
    if (s?.isLoaded && s?.playing && this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }

    if (s?.error) {
      this.clearLoadTimer();
      this.pendingActivation?.reject(new Error(String(s.error)));
      this.pendingActivation = null;
      this.activeMilestone = null;
      this.listeners.onError?.(appError('playback_failed', String(s.error)));
      return;
    }

    if (s?.isLoaded && this.activeMilestone?.token === this.loadToken && !this.activeMilestone.ready) {
      this.activeMilestone.ready = true;
      this.activeMilestone.callback('nativeReady');
    }
    
    // Sleep Timer background check via native status ticks
    if (this.sleepTimerExpirationTime && Date.now() >= this.sleepTimerExpirationTime) {
      this.sleepTimerExpirationTime = null;
      void this.pause();
    }

    this.status = {
      isPlaying: Boolean(s?.playing),
      isBuffering: Boolean(s?.isBuffering),
      isLoaded: Boolean(s?.isLoaded),
      position,
      duration,
      volume: Number.isFinite(s?.volume) ? s.volume : this.desiredVolume,
      sleepTimerExpiration: this.sleepTimerExpirationTime,
    };

    this.listeners.onStatus?.(this.status);

    // A play/pause flip that came from anywhere -- our UI, the notification, a
    // headset button -- re-asserts the session so the notification's icon and
    // state follow the audio.
    if (playingBefore !== Boolean(s?.playing)) this.refreshLockScreen();

    // Any update from this load that reports playing is proof the source the
    // player holds has actually played. It is set here rather than only on
    // activation so the fact outlives the activation promise: a load that is
    // started paused still knows its own completion is real.
    if (s?.isLoaded && s?.playing) this.tokenPlayed = true;

    if (s?.isLoaded && s?.playing && this.pendingActivation?.token === this.loadToken) {
      this.activeMilestone?.callback('firstPlaying');
      this.tokenPlayed = true;
      this.activeMilestone = null;
      this.pendingActivation.resolve();
      this.pendingActivation = null;
    }

    // Once the source is genuinely playing, the service is bound and the
    // notification will accept metadata.
    if (s?.isLoaded && s?.playing) this.syncLockScreenOnce();

    // `didJustFinish` can repeat across updates; fire completion only once.
    //
    // It can also arrive from the source that was just replaced, a moment
    // after a new load starts. That stale flag used to advance the queue and
    // start loading the next track while the current one was still playing,
    // which killed playback a few seconds in. A completion only counts when
    // this load has actually played and the position is at the end.
    if (s?.didJustFinish && !this.completionFired) {
      if (this.useNativePlayer && this.nativeNextArmed) {
        // The player already has the next song and starts it itself. Letting
        // this path advance as well is how a track ends up loaded twice, or
        // skipped: the player moves on, and this loads a second one over it.
        this.completionFired = true;
        return;
      }
      // position and duration are SECONDS. The tolerance is three seconds.
      const nearEnd = duration === 0 || position >= Math.max(0, duration - 3);
      const started = this.tokenPlayed || wasPlaying;
      if (started && nearEnd) {
        this.completionFired = true;
        this.listeners.onComplete?.();
      } else if (!this.staleCompletionReported) {
        // Ignored, and deliberately NOT latched: completionFired stays clear so
        // this track's real end still fires once it has played to it. Setting
        // it here would swallow the end of a track that is playing fine.
        this.staleCompletionReported = true;
        console.info('[playback] ignored early completion', JSON.stringify({
          position: Math.round(position),
          duration: Math.round(duration),
          started,
        }));
        recordPlaybackProblem({
          phase: 'complete',
          kind: 'early_completion',
          detail: `position ${Math.round(position)} of ${Math.round(duration)}, started ${started}`,
          at: Date.now(),
        });
        // An end that was thrown away is the loudest possible answer to "why
        // did nothing follow the song", so it gets its own end-of-song record
        // instead of leaving the previous one standing.
        beginEndOfSong({
          at: Date.now(),
          appState: this.appBackgrounded ? 'background' : 'active',
          fired: false,
          trackId: this.currentTrackId,
          nextTrackId: null,
          nextReason: 'the end arrived before the position reached it, so it was ignored',
          resolved: false,
          resolveError: null,
          started: null,
          problemAt: Date.now(),
        });
      }
    }
  }

  private clearLoadTimer(): void {
    if (this.loadTimer) {
      clearTimeout(this.loadTimer);
      this.loadTimer = null;
    }
  }

  /** Load a resolved stream and begin playing it. */
  async load(
    track: Track,
    stream: ResolvedStream,
    options: {
      autoPlay?: boolean;
      startPosition?: number;
      isCurrent?: () => boolean;
      onMilestone?: (stage: 'nativeLoadStart' | 'nativeReady' | 'firstPlaying') => void;
    } = {}
  ): Promise<void> {
    const { autoPlay = true, startPosition = 0 } = options;
    const token = ++this.loadToken;
    this.pendingActivation?.reject(new Error('Playback request superseded'));
    this.pendingActivation = null;
    this.activeMilestone = null;

    try {
      const player = this.ensurePlayer();
      await this.configure();
      if (token !== this.loadToken || options.isCurrent?.() === false) return;

      this.completionFired = false;
      this.tokenPlayed = false;
      this.staleCompletionReported = false;

      this.status = { ...IDLE_STATUS, isBuffering: true, volume: this.desiredVolume };
      this.listeners.onStatus?.(this.status);

      // Headers matter: a googlevideo URL fetched with a different User-Agent
      // than the one that extracted it comes back 403.
      if (options.onMilestone) {
        this.activeMilestone = { token, callback: options.onMilestone, ready: false };
        options.onMilestone('nativeLoadStart');
      }
      if (this.useNativePlayer) {
        // Remember the song before the player can report anything. Its first
        // status carries this id, and an id the engine does not know reads as
        // "the player moved on by itself", which fired a false advance at the
        // start of every native load.
        this.currentTrackId = track.id;
        // The module's player takes the same URL and the same headers; the
        // status events it emits drive the rest of the engine.
        const started = nativePlayerLoad(stream.url, stream.headers ?? {}, Math.round(startPosition * 1000), autoPlay, track.id);
        if (!started) throw appError('playback_failed', 'The player could not take the stream');
        this.nativePlaying = true;
        // The module's player starts at its own default volume; the app's
        // volume has to be applied to it explicitly or the slider does nothing.
        nativePlayerSetVolume(this.desiredVolume);
      } else {
        this.nativePlaying = false;
        player.replace({ uri: stream.url, headers: stream.headers });
        player.volume = this.desiredVolume;
      }

      // If the source never loads, surface a real error instead of hanging.
      this.clearLoadTimer();
      this.loadTimer = setTimeout(() => {
        if (token !== this.loadToken) return;
        if (this.status.isLoaded && this.status.isPlaying) return;
        this.activeMilestone = null;
        // A load that never starts is the case where the screen says nothing
        // and the reason is invisible. Record what the player itself reported
        // so the settings card shows a fact instead of a guess.
        const snapshot = this.useNativePlayer ? nativePlayerStatus() : null;
        const detail = snapshot
          ? `The player never started playing. It reported: ${JSON.stringify(snapshot)}`
          : 'The stream did not start playing.';
        recordPlaybackProblem({ phase: 'load', kind: 'load_timeout', detail, at: Date.now() });
        this.pendingActivation?.reject(new Error(detail));
        this.pendingActivation = null;
        this.listeners.onError?.(appError('playback_failed', detail));
      }, 20_000);

      if (startPosition > 0 && !this.nativePlaying) {
        try {
          await player.seekTo(startPosition);
        } catch {
          // Seeking before the source is ready is not fatal.
        }
      }

      if (token !== this.loadToken || options.isCurrent?.() === false) return;

      const activated = autoPlay ? new Promise<void>((resolve, reject) => {
        this.pendingActivation = { token, resolve, reject };
      }) : Promise.resolve();
      if (autoPlay && !this.nativePlaying) player.play();
      await activated;
      if (token !== this.loadToken || options.isCurrent?.() === false) return;
      this.currentTrackId = track.id;
      // The expo-audio session must not describe a track it is not playing: the
      // native player owns the audio in this mode, and the card is published
      // from the status listener either way.
      if (!this.nativePlaying) {
        this.setLockScreenMetadata(track);
        // Attach whether or not it is playing. A song that loaded paused used
        // to reach neither attach point, which left the app with a loaded
        // track and no player outside it at all: Android had no session
        // because one was never created. Playing changes the card's state now,
        // not whether the card exists.
        this.syncLockScreenOnce();
        this.clearLoadTimer();
      } else {
        this.clearLoadTimer();
      }
    } catch (e) {
      // An older rejected load can settle after a newer one started. It must
      // never clear the newer load's timeout or pending native confirmation.
      if (token === this.loadToken) {
        this.clearLoadTimer();
        if (this.activeMilestone?.token === token) this.activeMilestone = null;
        this.pendingActivation = null;
      }
      throw toAppError(e, 'playback_failed');
    }
  }

  play(): void {
    if (this.nativePlaying) {
      if (!nativePlayerPlay()) this.listeners.onError?.(appError('playback_failed', 'Nothing loaded to play'));
      return;
    }
    const player = this.player;
    if (!player) {
      // A press with nothing loaded is not a no-op the user can see: say so,
      // so a media button or a play tap never disappears into silence.
      this.listeners.onError?.(appError('playback_failed', 'Nothing loaded to play'));
      return;
    }
    try {
      player.play();
    } catch (e) {
      this.listeners.onError?.(toAppError(e, 'playback_failed'));
    }
    // The card is published from the status listener, which fires on the
    // playing flag itself. Publishing here as well posted the same state to
    // the notification twice per press, which is the flicker he saw.
  }

  pause(): void {
    if (this.nativePlaying) {
      nativePlayerPause();
      return;
    }
    try {
      this.player?.pause();
    } catch {
      /* pausing a released player is harmless */
    }
    // See play(): the status listener publishes the card, once.
  }

  /**
   * Push the current track back onto the live session.
   *
   * The notification's play/pause icon is the session's own state, and a
   * session that is never told about a change keeps drawing the old one, which
   * is how it came to show a Play button while audio was playing. Re-sending
   * the metadata is the cheap, safe way to make the session re-read the player.
   */
  private refreshLockScreen(): void {
    if (Platform.OS === 'web') return;
    // Two cards cannot share a notification. While the native card is switched
    // on, this engine never touches the expo-audio session at all.
    if (isNativeMediaCardEnabled()) return;
    if (!this.lockScreenActive) {
      // Nothing is attached yet: this is the moment to attach, not to return.
      this.syncLockScreenOnce();
      return;
    }
    const track = this.lockScreenTrack;
    if (!track) return;
    try {
      this.player?.updateLockScreenMetadata(this.metadataFor(track));
    } catch {
      // The session is native state we do not own, and an update that failed
      // means it is no longer the session we think we have. Forget it here so
      // the next publish attaches instead of updating something that is gone.
      this.lockScreenActive = false;
      this.lockScreenSynced = false;
    }
  }

  async seekTo(seconds: number): Promise<void> {
    if (!this.player && !this.nativePlaying) return;

    // A non-finite target would poison the media element's currentTime and
    // put the player into a permanent error state.
    if (!Number.isFinite(seconds)) return;

    const duration = this.status.duration;
    const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds);

    try {
      // Seeking backwards after a finish should allow completion to fire again.
      this.completionFired = false;
      if (this.nativePlaying) nativePlayerSeek(Math.round(target * 1000));
      else await this.player?.seekTo(target);

      // Reflect the new position immediately so the UI does not lag a tick.
      this.status = { ...this.status, position: target };
      this.listeners.onStatus?.(this.status);
    } catch (e) {
      this.listeners.onError?.(toAppError(e, 'playback_failed'));
    }
  }

  setVolume(volume: number): void {
    this.desiredVolume = Math.max(0, Math.min(1, volume));
    if (this.player) this.player.volume = this.desiredVolume;
    if (this.nativePlaying) nativePlayerSetVolume(this.desiredVolume);

    this.status = { ...this.status, volume: this.desiredVolume };
    this.listeners.onStatus?.(this.status);
  }

  getVolume(): number {
    return this.desiredVolume;
  }

  /** Stop and unload, returning the engine to idle. */
  stop(): void {
    if (this.nativePlaying) {
      nativePlayerStop();
      this.nativePlaying = false;
    }
    this.clearLoadTimer();
    this.loadToken++;
    this.pendingActivation?.reject(new Error('Playback stopped'));
    this.pendingActivation = null;
    this.activeMilestone = null;
    this.currentTrackId = null;
    this.completionFired = false;
    this.tokenPlayed = false;
    this.staleCompletionReported = false;

    try {
      this.player?.pause();
      this.player?.replace(null);
    } catch {
      /* already torn down */
    }

    this.clearLockScreen();

    this.status = { ...IDLE_STATUS, volume: this.desiredVolume };
    this.listeners.onStatus?.(this.status);
  }

  /**
   * Native lock-screen / notification controls.
   *
   * expo-audio owns the single MediaSession; Vibe2X must not create a second
   * one. Play/pause and the scrub bar act directly on this same player, while
   * standard skip commands enter the existing Vibe2X queue controller.
   *
   * Attaching and updating are deliberately different calls:
   *
   *   setActiveForLockScreen  rebuilds the MediaSession from scratch
   *                           (AudioControlsService.setPlayerOptions releases
   *                           the session and builds a new one)
   *   updateLockScreenMetadata swaps the metadata on the live session
   *
   * So attach runs once. Calling it per track looked like it fixed stale
   * titles, but it rebuilt the session at the instant each track started --
   * when position and duration are still 0 -- leaving the notification stuck
   * at 00:00 with a dead progress bar.
   *
   * The pinned expo-audio patch exposes standard previous/next capabilities
   * and forwards those commands as transportControl events.
   */
  private setLockScreenMetadata(track: Track): void {
    if (Platform.OS === 'web') return;
    if (isNativeMediaCardEnabled()) return;

    this.lockScreenTrack = track;
    this.lockScreenSynced = false;
  }

  private metadataFor(track: Track, artworkUrl?: string) {
    return {
      title: track.title,
      artist: track.artist.name,
      albumTitle: track.album,
      artworkUrl: artworkUrl ?? (track.albumImageUrl || undefined),
    };
  }

  /**
   * Re-assert metadata once the source is actually playing.
   *
   * updateLockScreenMetadata only applies while the playback service is
   * BOUND; during BINDING it logs a warning and discards the metadata. That
   * window is what previously left the notification showing an older track.
   * Re-sending once playback has genuinely started closes it. The native
   * player caches metadata during binding; once attached, update the existing
   * MediaSession rather than rebuilding it for every song.
   */
  private syncLockScreenOnce(): void {
    if (Platform.OS === 'web') return;
    if (isNativeMediaCardEnabled()) return;
    // Synced means "the session is active with this track". If the session is
    // not active, a sync that happened earlier did not stick, and the next
    // status update has to try again: a missed attach used to latch forever,
    // which is why the card only ever appeared after a cold start.
    if (this.lockScreenSynced && this.lockScreenActive) return;

    const track = this.lockScreenTrack;
    if (!track) return;

    this.lockScreenSynced = true;
    void this.applyLockScreen(track);
  }

  /** Push one track's metadata onto the session, if it is still the track. */
  private publishLockScreen(track: Track, artworkUrl?: string): void {
    if (this.lockScreenTrack?.id !== track.id) return;
    const player = this.player;
    // No player yet is not success: re-arm so the next status update attaches.
    if (!player) {
      this.lockScreenSynced = false;
      return;
    }
    try {
      if (this.lockScreenActive) {
        player.updateLockScreenMetadata(this.metadataFor(track, artworkUrl));
        return;
      }
      player.setActiveForLockScreen(true, this.metadataFor(track, artworkUrl), {
        showSeekForward: false,
        showSeekBackward: false,
      });
      this.lockScreenActive = true;
    } catch {
      // The session is native state we do not own; a failed attach must not
      // look like a successful one, or nothing will ever try again.
      this.lockScreenActive = false;
      this.lockScreenSynced = false;
    }
  }

  /**
   * Publish the track to the session, with a cover the system can load.
   *
   * Android draws the card itself and fetches the artwork in its own process,
   * where a remote URL often never arrives. The cover is cached to a file and
   * the file URI published instead; if that fails the remote URL is used,
   * which is no worse than before.
   *
   * The metadata goes out first, without waiting for the download: a new title
   * must never be held back by its cover. The file URI upgrades it after.
   */
  private async applyLockScreen(track: Track): Promise<void> {
    this.publishLockScreen(track);
    const artworkUrl = await localArtworkUri(track.albumImageUrl);
    if (!artworkUrl || artworkUrl === track.albumImageUrl) return;
    // A newer track may have taken over while the cover was downloading.
    this.publishLockScreen(track, artworkUrl);
  }
  /** Tear down the notification/session when playback is genuinely over. */
  private clearLockScreen(): void {
    if (Platform.OS === 'web' || !this.lockScreenActive) return;

    try {
      this.player?.clearLockScreenControls();
    } catch {
      /* best effort */
    }
    this.lockScreenActive = false;
    this.lockScreenTrack = null;
    this.lockScreenSynced = false;
  }

  get trackId(): string | null {
    return this.currentTrackId;
  }

  async release(): Promise<void> {
    this.transportSubscription?.remove();
    this.transportSubscription = null;
    this.clearLoadTimer();
    this.loadToken++;
    this.pendingActivation?.reject(new Error('Playback released'));
    this.pendingActivation = null;
    this.activeMilestone = null;
    this.clearLockScreen();

    // The audio session is about to be deactivated, so the next player must
    // reconfigure it. Without this the engine silently never plays again: a
    // new player is created and reports "started", but the session it needs is
    // still inactive, so playback sits at 0. Fast Refresh unmounts and
    // remounts the provider in development, which hits this on every edit.
    this.configured = false;
    this.subscription?.remove();
    this.subscription = null;

    try {
      this.player?.remove();
    } catch {
      /* best effort */
    }
    this.player = null;

    try {
      await setIsAudioActiveAsync(false);
    } catch {
      /* best effort */
    }
  }
}

export const playbackEngine = new PlaybackEngine();
