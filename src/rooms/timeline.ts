import {
  DEADBAND_MS,
  HARD_SEEK_MS,
  SETTLE_MS,
  STARTUP_LEAD_MS,
  TRIM_EXIT_MS,
  TRIM_RATE,
} from './constants';
import { Anchor } from './types';

/** Where the track should be, in seconds, at a given host-clock instant. */
export function positionAt(anchor: Anchor, hostNowMs: number): number {
  if (!anchor.playing) return anchor.positionSec;
  const deltaSec = (hostNowMs - anchor.hostTimeMs) / 1000;
  return Math.max(0, anchor.positionSec + deltaSec);
}

/** Whether a scheduled anchor has arrived. */
export function hasStarted(anchor: Anchor, hostNowMs: number): boolean {
  return !anchor.playing || hostNowMs >= anchor.hostTimeMs;
}

export type StartPlan = {
  /** Start now (the track is already running). */
  immediate: boolean;
  /** Milliseconds to wait before calling play(). */
  waitMs: number;
  /** Where to seek before starting, in seconds. */
  seekToSec: number;
};

/**
 * Pre-roll: never call play() at the agreed instant, because the player takes
 * 20-80 ms to make sound. Start early by the measured lead, or (for a join in
 * the middle of a song) start at the position the room will be at.
 */
export function planStart(input: {
  anchor: Anchor;
  hostNowMs: number;
  startupLeadMs?: number;
}): StartPlan {
  const leadMs = input.startupLeadMs ?? STARTUP_LEAD_MS;
  const { anchor, hostNowMs } = input;

  if (hasStarted(anchor, hostNowMs)) {
    return {
      immediate: true,
      waitMs: 0,
      seekToSec: positionAt(anchor, hostNowMs) + leadMs / 1000,
    };
  }

  const waitMs = anchor.hostTimeMs - hostNowMs - leadMs;
  if (waitMs <= 0) {
    // We are already late: join where the room will be, not at 0:00.
    return {
      immediate: true,
      waitMs: 0,
      seekToSec: positionAt(anchor, hostNowMs) + leadMs / 1000,
    };
  }
  return { immediate: false, waitMs, seekToSec: anchor.positionSec };
}

export type Correction =
  | { kind: 'none' }
  | { kind: 'trim'; rate: number }
  | { kind: 'seek'; toSec: number };

/**
 * What to do about a measured offset.
 *
 * `measuredOffsetMs` is positive when this device is ahead of the room.
 * Trims are inaudible and are used for everything a trim can close; a seek is
 * audible and is reserved for real trouble.
 */
export function decideCorrection(input: {
  measuredOffsetMs: number;
  expectedPositionSec: number;
  sinceSeekMs: number;
  buffering: boolean;
  trimming: boolean;
  startupLeadMs?: number;
}): Correction {
  const { measuredOffsetMs, expectedPositionSec, sinceSeekMs, buffering, trimming } = input;

  // A player that is buffering is not telling the truth, and a player that has
  // just been seeked has not settled yet.
  if (buffering) return { kind: 'none' };
  if (sinceSeekMs < SETTLE_MS) return { kind: 'none' };
  if (!Number.isFinite(measuredOffsetMs)) return { kind: 'none' };

  const magnitude = Math.abs(measuredOffsetMs);

  if (magnitude > HARD_SEEK_MS) {
    const lead = (input.startupLeadMs ?? STARTUP_LEAD_MS) / 1000;
    return { kind: 'seek', toSec: Math.max(0, expectedPositionSec + lead) };
  }

  if (magnitude <= DEADBAND_MS) {
    // Inside the deadband: stop trimming if we were, otherwise leave it alone.
    if (trimming && magnitude <= TRIM_EXIT_MS) return { kind: 'trim', rate: 1 };
    return { kind: 'none' };
  }

  // Ahead means play slower; behind means play faster.
  const direction = measuredOffsetMs > 0 ? -1 : 1;
  return { kind: 'trim', rate: 1 + direction * TRIM_RATE };
}

/** A buffer that has just ended leaves the device behind. Seek once, hard. */
export function resumeAfterBuffering(expectedPositionSec: number, startupLeadMs = STARTUP_LEAD_MS): number {
  return Math.max(0, expectedPositionSec + startupLeadMs / 1000);
}

/** How long a trim of this size takes to close this much error. */
export function trimDurationMs(offsetMs: number): number {
  const rate = TRIM_RATE;
  if (rate <= 0) return 0;
  return Math.abs(offsetMs) / rate;
}
