/** Shared playback intent state. The native player, not the selected row, confirms Playing. */
import type { ErrorKind } from '../core/errors';

export type TransitionState =
  | 'idle'
  | 'resolving'
  | 'preparing'
  | 'buffering'
  | 'playing'
  | 'paused'
  | 'failed';

export type TransitionFeedback = 'hidden' | 'preparing' | 'long' | 'failed';

export const PREPARING_FEEDBACK_MS = 350;
export const LONG_WAIT_FEEDBACK_MS = 5_000;

export function feedbackFor(state: TransitionState, elapsedMs: number): TransitionFeedback {
  if (state === 'failed') return 'failed';
  if (state !== 'resolving' && state !== 'preparing' && state !== 'buffering') return 'hidden';
  if (elapsedMs < PREPARING_FEEDBACK_MS) return 'hidden';
  return elapsedMs >= LONG_WAIT_FEEDBACK_MS ? 'long' : 'preparing';
}

/** Quiet retries for one track before the player steps over it. */
export const MAX_QUIET_RETRIES = 2;

/**
 * Backoff for a quiet retry, or null when the track has used its attempts.
 * Short: the user should hear the song, or the next one, not a countdown.
 */
export function retryDelayFor(attempt: number): number | null {
  const delays = [400, 1_200];
  return attempt < delays.length ? delays[attempt] : null;
}

/** What actually went wrong, for the log line a report is diagnosed from. */
export type FailureClass = 'network' | 'resolution' | 'empty_source' | 'other';

export function failureClassFor(kind: ErrorKind): FailureClass {
  if (kind === 'network' || kind === 'timeout') return 'network';
  if (kind === 'track_unavailable' || kind === 'region_restricted') return 'resolution';
  if (kind === 'source_unavailable') return 'empty_source';
  return 'other';
}

/** Failures in a row that mean the connection or the source is down, not one bad track. */
export const MAX_CONSECUTIVE_FAILURES = 3;

/**
 * Whether a failure that survived its retries should step to the next track.
 *
 * It stops for two reasons: nothing is left to play, or several tracks in a row
 * have failed, which is a connection or source problem and would otherwise
 * race to the end of the queue.
 */
export function shouldAdvanceAfterFailure(args: {
  hasNext: boolean;
  skipped: number;
  maximum: number;
  consecutiveFailures: number;
  maxConsecutive?: number;
}): boolean {
  const { hasNext, skipped, maximum, consecutiveFailures, maxConsecutive = MAX_CONSECUTIVE_FAILURES } = args;
  if (!hasNext) return false;
  if (skipped >= maximum) return false;
  return consecutiveFailures < maxConsecutive;
}

/** Prevents a duplicate tap from starting another resolve and rejects stale completions. */
export class PlaybackTransition {
  private generation = 0;
  private targetId: string | null = null;
  private phase: TransitionState = 'idle';

  begin(trackId: string): number | null {
    if (this.targetId === trackId && this.isPending) return null;
    this.targetId = trackId;
    this.phase = 'resolving';
    return ++this.generation;
  }

  get isPending(): boolean {
    return this.phase === 'resolving' || this.phase === 'preparing' || this.phase === 'buffering';
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  advance(generation: number, state: TransitionState): boolean {
    if (!this.isCurrent(generation)) return false;
    this.phase = state;
    if (state === 'playing' || state === 'paused' || state === 'idle') this.targetId = null;
    return true;
  }

  reset(): void {
    this.generation++;
    this.targetId = null;
    this.phase = 'idle';
  }
}

/**
 * What a failed load's URL tells us.
 *
 * A fresh resolve that returns the same URL means the source itself cannot be
 * played from here, so retrying it only makes him wait for the same failure. A
 * different URL is worth the retry ladder, and a failed re-resolve leaves the
 * question open.
 */
export function sourceVerdict({
  compared,
  attemptedUrl,
  freshUrl,
}: {
  compared: boolean;
  attemptedUrl: string | null;
  freshUrl: string | null;
}): 'unplayable' | 'retry' | 'unknown' {
  if (!compared || !attemptedUrl) return 'unknown';
  if (freshUrl === null) return 'unknown';
  return freshUrl === attemptedUrl ? 'unplayable' : 'retry';
}
