import { describe, expect, it } from 'vitest';

import { Anchor } from '../types';
import { decideCorrection, hasStarted, planStart, positionAt, resumeAfterBuffering } from '../timeline';

const anchor = (positionSec: number, hostTimeMs: number, playing = true): Anchor => ({
  positionSec,
  hostTimeMs,
  playing,
});

describe('positionAt', () => {
  it('advances with the host clock', () => {
    expect(positionAt(anchor(10, 1000), 3000)).toBeCloseTo(12, 6);
  });

  it('never runs before zero for an anchor that has not started', () => {
    expect(positionAt(anchor(0, 5000), 1000)).toBe(0);
  });

  it('freezes while paused', () => {
    expect(positionAt(anchor(42, 1000, false), 9999)).toBe(42);
  });
});

describe('hasStarted', () => {
  it('is false before a scheduled start and true after', () => {
    expect(hasStarted(anchor(0, 5000), 4999)).toBe(false);
    expect(hasStarted(anchor(0, 5000), 5000)).toBe(true);
  });

  it('is true for a paused anchor, which is always "now"', () => {
    expect(hasStarted(anchor(5, 9999, false), 0)).toBe(true);
  });
});

describe('planStart', () => {
  it('waits for a scheduled start and starts a little early', () => {
    const plan = planStart({ anchor: anchor(0, 10_000), hostNowMs: 1000, startupLeadMs: 60 });
    expect(plan.immediate).toBe(false);
    expect(plan.waitMs).toBe(8940);
    expect(plan.seekToSec).toBe(0);
  });

  it('joins a running track where the room is, not at zero', () => {
    const plan = planStart({ anchor: anchor(30, 1000), hostNowMs: 6000, startupLeadMs: 60 });
    expect(plan.immediate).toBe(true);
    expect(plan.seekToSec).toBeCloseTo(35.06, 6);
  });

  it('joins late at the current position when the start moment has passed', () => {
    const plan = planStart({ anchor: anchor(0, 1000), hostNowMs: 4000, startupLeadMs: 60 });
    expect(plan.immediate).toBe(true);
    expect(plan.seekToSec).toBeCloseTo(3.06, 6);
  });
});

describe('decideCorrection', () => {
  const base = { expectedPositionSec: 100, sinceSeekMs: 5000, buffering: false, trimming: false };

  it('does nothing inside the deadband', () => {
    expect(decideCorrection({ ...base, measuredOffsetMs: 9 }).kind).toBe('none');
    expect(decideCorrection({ ...base, measuredOffsetMs: -14 }).kind).toBe('none');
  });

  it('trims rather than seeks for the small stuff', () => {
    const ahead = decideCorrection({ ...base, measuredOffsetMs: 60 });
    expect(ahead).toEqual({ kind: 'trim', rate: 0.995 });

    const behind = decideCorrection({ ...base, measuredOffsetMs: -60 });
    expect(behind).toEqual({ kind: 'trim', rate: 1.005 });
  });

  it('seeks when a trim cannot close the gap in reasonable time', () => {
    const action = decideCorrection({ ...base, measuredOffsetMs: -400, startupLeadMs: 60 });
    expect(action.kind).toBe('seek');
    if (action.kind === 'seek') expect(action.toSec).toBeCloseTo(100.06, 6);
  });

  it('stops trimming once the offset is small again', () => {
    const action = decideCorrection({ ...base, measuredOffsetMs: 4, trimming: true });
    expect(action).toEqual({ kind: 'trim', rate: 1 });
  });

  it('keeps trimming when it is still outside the exit threshold', () => {
    const action = decideCorrection({ ...base, measuredOffsetMs: 12, trimming: true });
    expect(action.kind).toBe('none');
  });

  it('never touches a buffering or freshly seeked player', () => {
    expect(decideCorrection({ ...base, measuredOffsetMs: 900, buffering: true }).kind).toBe('none');
    expect(decideCorrection({ ...base, measuredOffsetMs: 900, sinceSeekMs: 200 }).kind).toBe('none');
  });

  it('ignores a measurement that is not a number', () => {
    expect(decideCorrection({ ...base, measuredOffsetMs: Number.NaN }).kind).toBe('none');
  });
});

describe('resumeAfterBuffering', () => {
  it('comes back at the room position plus the start lead', () => {
    expect(resumeAfterBuffering(120, 60)).toBeCloseTo(120.06, 6);
    expect(resumeAfterBuffering(0.01, 60)).toBeGreaterThan(0);
  });
});
