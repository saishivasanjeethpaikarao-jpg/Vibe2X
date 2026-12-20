import { PROBE_WINDOW } from './constants';

/**
 * The room clock, as a guest sees it.
 *
 * `offsetMs` is host clock minus this device's monotonic clock. Every estimate
 * carries its own error bound, because the part that cannot be measured (path
 * asymmetry) has to be reported rather than assumed away.
 */
export type ClockSample = {
  offsetMs: number;
  rttMs: number;
};

export type Exchange = {
  offsetMs: number;
  rttMs: number;
};

/**
 * One NTP-style exchange. t0/t3 are local, t1/t2 are the host's.
 *
 * The host measures t1 and t2 inside the same handler, so their difference is
 * the host's own processing time and is subtracted from the round trip.
 */
export function exchangeOffset(t0: number, t1: number, t2: number, t3: number): Exchange {
  const rttMs = Math.max(0, (t3 - t0) - (t2 - t1));
  const offsetMs = ((t1 - t0) + (t2 - t3)) / 2;
  return { offsetMs, rttMs };
}

export class RoomClock {
  private samples: ClockSample[] = [];

  add(offsetMs: number, rttMs: number): void {
    if (!Number.isFinite(offsetMs) || !Number.isFinite(rttMs)) return;
    if (rttMs < 0 || rttMs > 30_000) return;
    this.samples.push({ offsetMs, rttMs });
    // Keep the fastest round trips. Queuing delay is one-sided: it can only
    // make a round trip longer, so the minimum is the least distorted sample.
    this.samples.sort((a, b) => a.rttMs - b.rttMs);
    if (this.samples.length > PROBE_WINDOW) this.samples.length = PROBE_WINDOW;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  get ready(): boolean {
    return this.samples.length >= 3;
  }

  get best(): ClockSample | null {
    return this.samples[0] ?? null;
  }

  get offsetMs(): number {
    return this.samples[0]?.offsetMs ?? 0;
  }

  /** Half the best round trip: the bound on the offset's error. */
  get uncertaintyMs(): number {
    return this.samples[0] ? this.samples[0].rttMs / 2 : 0;
  }

  get bestRttMs(): number {
    return this.samples[0]?.rttMs ?? 0;
  }

  /** A sample this slow is congestion, not a clock reading. */
  accepts(rttMs: number): boolean {
    const best = this.samples[0]?.rttMs ?? 0;
    return best === 0 || rttMs <= best * 3;
  }

  /** The path changed: throw the window away and re-burst. */
  reset(): void {
    this.samples = [];
  }

  localToHost(localMonoMs: number): number {
    return localMonoMs + this.offsetMs;
  }

  hostToLocal(hostMonoMs: number): number {
    return hostMonoMs - this.offsetMs;
  }
}
