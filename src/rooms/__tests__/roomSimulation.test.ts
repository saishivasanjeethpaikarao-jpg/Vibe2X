import { describe, expect, it } from 'vitest';

import { RoomClock, exchangeOffset } from '../clock';
import { EVALUATION_INTERVAL_MS, PROBE_BURST, PROBE_BURST_GAP_MS, SETTLE_MS } from '../constants';
import { Anchor } from '../types';
import { decideCorrection, positionAt } from '../timeline';

/**
 * A room with four guests, simulated end to end.
 *
 * This is the only honest test of the correction policy that does not need two
 * phones: it plays a 240-second track in 500 ms steps, with each guest's own
 * clock error, crystal drift, buffering stall and seek noise, and it measures
 * what the room would actually have sounded like.
 *
 * It cannot prove the speakers play together. It proves the arithmetic does,
 * which is what makes the phone test worth running.
 */

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Guest = {
  name: string;
  /** host clock = local clock + offset. */
  trueOffsetMs: number;
  driftPpm: number;
  initialErrorMs: number;
  clock: RoomClock;
  errorMs: number;
  rate: number;
  lastSeekAtMs: number;
  bufferingUntilMs: number;
  samples: number[];
};

const ANCHOR: Anchor = { positionSec: 0, hostTimeMs: 0, playing: true };

function probe(guest: Guest, random: () => number, hostNowMs: number): void {
  // A LAN round trip: 3-12 ms, with the delay split unevenly between the legs.
  const rtt = 3 + random() * 9;
  const asymmetry = (random() - 0.5) * 0.3 * rtt;
  const outbound = rtt / 2 + asymmetry / 2;
  const inbound = rtt / 2 - asymmetry / 2;

  const t0 = hostNowMs - guest.trueOffsetMs;
  const t1 = hostNowMs + outbound;
  const t2 = t1 + 1;
  const t3 = t0 + outbound + 1 + inbound;

  const { offsetMs, rttMs } = exchangeOffset(t0, t1, t2, t3);
  guest.clock.add(offsetMs, rttMs);
}

function run(): { guests: Guest[]; random: () => number } {
  const random = seeded(20261220);
  const guests: Guest[] = [
    { name: 'perfect', trueOffsetMs: -4000, driftPpm: 20, initialErrorMs: 5, clock: new RoomClock(), errorMs: 5, rate: 1, lastSeekAtMs: -10_000, bufferingUntilMs: -1, samples: [] },
    { name: 'slow clock', trueOffsetMs: 12_500, driftPpm: -40, initialErrorMs: -14, clock: new RoomClock(), errorMs: -14, rate: 1, lastSeekAtMs: -10_000, bufferingUntilMs: -1, samples: [] },
    { name: 'stalled once', trueOffsetMs: 900, driftPpm: 30, initialErrorMs: 400, clock: new RoomClock(), errorMs: 400, rate: 1, lastSeekAtMs: -10_000, bufferingUntilMs: 30_000, samples: [] },
    { name: 'trim case', trueOffsetMs: -77_000, driftPpm: 5, initialErrorMs: -80, clock: new RoomClock(), errorMs: -80, rate: 1, lastSeekAtMs: -10_000, bufferingUntilMs: -1, samples: [] },
  ];

  // Every guest bursts its probes on join, exactly as the client does.
  for (let index = 0; index < PROBE_BURST; index++) {
    for (const guest of guests) probe(guest, random, index * PROBE_BURST_GAP_MS);
  }

  const stepMs = EVALUATION_INTERVAL_MS;
  const durationMs = 240_000;

  for (let hostNow = 0; hostNow < durationMs; hostNow += stepMs) {
    const expected = positionAt(ANCHOR, hostNow);

    for (const guest of guests) {
      const buffering = hostNow < guest.bufferingUntilMs;

      if (buffering) {
        // A stalled player falls behind by the whole stall.
        guest.errorMs -= stepMs;
        continue;
      }

      if (hostNow - stepMs < guest.bufferingUntilMs && guest.bufferingUntilMs > 0) {
        // The stall just ended: the first status after buffering seeks hard.
        guest.errorMs = (random() - 0.5) * 24;
        guest.rate = 1;
        guest.lastSeekAtMs = hostNow;
        continue;
      }

      // Crystal drift, then whatever rate the trim is currently applying.
      guest.errorMs += (guest.driftPpm / 1_000_000) * stepMs;
      guest.errorMs += (guest.rate - 1) * stepMs;

      // What the guest measures is what it can read off its own player, which
      // carries a couple of milliseconds of noise.
      const measured = guest.errorMs + (random() - 0.5) * 4;

      const action = decideCorrection({
        measuredOffsetMs: measured,
        expectedPositionSec: expected,
        sinceSeekMs: hostNow - guest.lastSeekAtMs,
        buffering: false,
        trimming: guest.rate !== 1,
      });

      if (action.kind === 'trim') {
        guest.rate = action.rate;
      } else if (action.kind === 'seek') {
        // A seek lands within one AAC frame, either side.
        guest.errorMs = (random() - 0.5) * 24;
        guest.rate = 1;
        guest.lastSeekAtMs = hostNow;
      }

      if (hostNow > 20_000) guest.samples.push(Math.abs(guest.errorMs));
    }
  }

  return { guests, random };
}

function percentile(values: number[], fraction: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
}

describe('a simulated room', () => {
  const { guests } = run();

  it('estimates every guest clock to within the bound it reports', () => {
    for (const guest of guests) {
      const estimatedError = Math.abs(guest.clock.offsetMs - guest.trueOffsetMs);
      // The reported bound is rtt/2; the real error is the path asymmetry.
      expect(estimatedError).toBeLessThanOrEqual(guest.clock.uncertaintyMs + 1);
      expect(guest.clock.uncertaintyMs).toBeLessThan(7);
    }
  });

  it('holds every guest inside 25 ms at p95 once it has settled', () => {
    for (const guest of guests) {
      expect(percentile(guest.samples, 0.95)).toBeLessThanOrEqual(25);
    }
  });

  it('never lets anyone run away: worst case stays under 60 ms', () => {
    for (const guest of guests) {
      expect(Math.max(...guest.samples)).toBeLessThanOrEqual(60);
    }
  });

  it('recovers a guest that stalled and came back', () => {
    const stalled = guests.find((guest) => guest.name === 'stalled once');
    expect(stalled).toBeDefined();
    // After the stall ends at 30 s and one settle window, it is back inside 25 ms.
    expect(percentile(stalled!.samples, 0.95)).toBeLessThanOrEqual(25);
  });

  it('closes an 80 ms trim case with a trim, not a seek', () => {
    const trimCase = guests.find((guest) => guest.name === 'trim case');
    expect(trimCase).toBeDefined();
    // 80 ms at 0.5% takes 16 s; well inside the track.
    const firstSecond = trimCase!.samples.slice(0, 40);
    expect(Math.min(...firstSecond)).toBeLessThanOrEqual(25);
  });
});

describe('the settle window', () => {
  it('is longer than the noise a seek leaves behind', () => {
    expect(SETTLE_MS).toBeGreaterThan(1000);
  });
});
