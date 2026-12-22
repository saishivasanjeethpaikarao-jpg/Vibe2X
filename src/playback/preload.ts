import { Track } from '../core/types';
import { PRELOAD_FRESH_MS } from '../providers/stream/freshness';
import { streamResolver } from '../providers/stream/StreamResolver';

/**
 * Keeping the warm target young.
 *
 * A URL is only trusted for PRELOAD_FRESH_MS, and the next song starts minutes
 * after it was warmed, so one warm would be stale by the time it plays and every
 * song change would pay for a fresh resolve -- which is the wait preloading
 * exists to remove. Re-warming just before the window closes means the hand-off
 * is both instant and fresh.
 */
/** How much of the window to leave for the resolve itself. */
const REARM_MARGIN_MS = 5_000;
/** Never re-warm more often than this, however old the stamp looks. */
const MIN_REARM_MS = 5_000;

/** The same rule the player uses before preloading: metered data needs permission. */
export type PrefetchGate = () => Promise<boolean>;

/**
 * Rolling next-track preloader.
 *
 * Only ever one track ahead is in flight. The queue decides *what* should be
 * warm; this decides *when* to stop caring about it. If the user skips A -> C
 * while B was being resolved, B's request is aborted rather than left to
 * finish and occupy bandwidth the current track may need.
 *
 * De-duplication of concurrent resolves for the *same* track is already
 * handled one layer down by StreamResolverChain's in-flight map, so this only
 * has to avoid starting work that has become pointless.
 */
class PreloadManager {
  /** The track we are currently warming, if any. */
  private targetId: string | null = null;
  private controller: AbortController | null = null;
  /** The track whose warm URL is being kept young, if any. */
  private target: Track | null = null;
  /** Fires to re-warm the target before its URL ages out of the trusted window. */
  private rearm: ReturnType<typeof setTimeout> | null = null;
  private gate: PrefetchGate = async () => true;

  /** The player supplies the rule it already applies before preloading. */
  setGate(gate: PrefetchGate): void {
    this.gate = gate;
  }

  /**
   * Warm `track` unless it is already warm or already being warmed.
   *
   * Passing null (or a track nothing can resolve) simply cancels whatever was
   * in flight -- reaching the end of a queue should not leave a request open.
   */
  schedule(track: Track | null): void {
    if (!track) {
      this.cancel();
      return;
    }

    // Already the active target: leave the in-flight request alone.
    if (this.targetId === track.id) return;

    // A different track is wanted now, so the previous one is obsolete.
    this.cancel();
    this.target = track;

    if (!streamResolver.canResolve(track)) return;
    // Already cached and still trusted: nothing to do but keep it trusted.
    if (streamResolver.peek(track)) {
      this.arm(track);
      return;
    }

    const controller = new AbortController();
    this.targetId = track.id;
    this.controller = controller;

    if (__DEV__) console.log('[preload] warming', track.title);

    void streamResolver
      .resolve(track, controller.signal)
      .catch(() => {
        // A preload failure is not a user-visible event: the track will be
        // resolved again (and the error surfaced) if it ever becomes current.
      })
      .finally(() => {
        // Only clear if this is still the active attempt.
        if (this.controller === controller) {
          this.controller = null;
          this.targetId = null;
        }
        if (this.target?.id === track.id) this.arm(track);
      });
  }

  /**
   * Keep the warm URL inside the trusted window.
   *
   * The re-warm is scheduled from how old the cached URL already is, so it
   * lands just before the window closes rather than on a fixed tick that could
   * drift past it. It runs only while this track is still the one being kept
   * warm, and it asks the same permission preloading asks, so a metered
   * connection does not spend data re-warming without his say-so.
   */
  private arm(track: Track): void {
    this.clearRearm();
    const age = streamResolver.ageMs(track);
    if (age === null) return; // nothing warm to keep
    const wait = Math.max(MIN_REARM_MS, PRELOAD_FRESH_MS - age - REARM_MARGIN_MS);
    this.rearm = setTimeout(() => {
      this.rearm = null;
      if (this.target?.id !== track.id || this.targetId) return;
      void this.gate()
        .then((allowed) => {
          if (!allowed || this.target?.id !== track.id || this.targetId) return;
          // Replace the URL while it is still inside the window, so whatever
          // plays next was resolved seconds ago rather than a song ago.
          streamResolver.forget(track);
          this.schedule(track);
        })
        .catch(() => undefined);
    }, wait);
    // A pending re-warm must never hold a process open (tests, Node).
    (this.rearm as unknown as { unref?: () => void }).unref?.();
  }

  private clearRearm(): void {
    if (this.rearm) clearTimeout(this.rearm);
    this.rearm = null;
  }

  /**
   * Stop tracking a track that is becoming current, WITHOUT aborting it.
   *
   * This distinction matters. StreamResolverChain de-duplicates concurrent
   * resolves by handing every caller the same in-flight promise, and that
   * promise is driven by whichever AbortController started it. If the player
   * cancelled a preload for the very track it was about to play, it would
   * abort the request it then awaited -- the resolve would reject as a
   * timeout and playback would stop instead of advancing.
   *
   * So: adopt the request when it is the one we want, cancel otherwise.
   */
  adopt(trackId: string | null): void {
    if (trackId && this.targetId === trackId) {
      // Let it finish; loadCurrent is about to await this exact promise.
      this.controller = null;
      this.targetId = null;
      // It is about to play, so stop keeping it warm and stop re-warming it.
      this.clearRearm();
      this.target = null;
      return;
    }
    this.cancel();
  }

  /** Abort any in-flight preload. Safe to call repeatedly. */
  cancel(): void {
    if (__DEV__ && this.targetId) console.log('[preload] cancelled', this.targetId);
    this.controller?.abort();
    this.controller = null;
    this.targetId = null;
    this.clearRearm();
    this.target = null;
  }

  /** The track currently being warmed, for diagnostics. */
  get pending(): string | null {
    return this.targetId;
  }
}

export const preloader = new PreloadManager();
