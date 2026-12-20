import { describe, expect, it } from 'vitest';

import { RoomClock, exchangeOffset } from '../clock';

describe('exchangeOffset', () => {
  it('recovers the offset when the path is symmetric', () => {
    // Guest clock is 5000 ms behind the host: host = local + 5000.
    // 4 ms out, no time in the host's handler, 4 ms back.
    const t0 = 1000;
    const t1 = t0 + 5000 + 4;
    const t2 = t1;
    const t3 = t0 + 8;

    const { offsetMs, rttMs } = exchangeOffset(t0, t1, t2, t3);

    expect(offsetMs).toBeCloseTo(5000, 6);
    expect(rttMs).toBe(8);
  });

  it('takes the host processing time out of the round trip, not the offset', () => {
    // 3 ms inside the host's handler must not inflate the round trip, or every
    // guest would believe the network is worse than it is.
    const t0 = 0;
    const t1 = 5000 + 4;
    const t2 = t1 + 3;
    const t3 = 4 + 3 + 4;

    const { offsetMs, rttMs } = exchangeOffset(t0, t1, t2, t3);

    expect(rttMs).toBe(8);
    expect(offsetMs).toBeCloseTo(5000, 6);
  });

  it('is wrong by exactly half the path asymmetry, and says so through rtt', () => {
    const t0 = 0;
    // 2 ms out, 8 ms back: the true offset is 1000, the estimate leans late.
    const t1 = 1000 + 2;
    const t2 = t1 + 0;
    const t3 = 2 + 8;

    const { offsetMs, rttMs } = exchangeOffset(t0, t1, t2, t3);

    expect(rttMs).toBe(10);
    expect(offsetMs).toBeCloseTo(1000 - 3, 6);
  });
});

describe('RoomClock', () => {
  it('keeps the fastest round trip, not the average', () => {
    const clock = new RoomClock();
    clock.add(120, 40);
    clock.add(101, 6);
    clock.add(108, 22);

    expect(clock.sampleCount).toBe(3);
    expect(clock.offsetMs).toBe(101);
    expect(clock.bestRttMs).toBe(6);
    expect(clock.uncertaintyMs).toBe(3);
  });

  it('is not ready until it has enough samples to trust', () => {
    const clock = new RoomClock();
    expect(clock.ready).toBe(false);
    clock.add(10, 4);
    clock.add(11, 5);
    expect(clock.ready).toBe(false);
    clock.add(12, 6);
    expect(clock.ready).toBe(true);
  });

  it('drops the slowest samples beyond the window', () => {
    const clock = new RoomClock();
    for (let index = 1; index <= 30; index++) clock.add(index, index);
    expect(clock.sampleCount).toBe(12);
    expect(clock.bestRttMs).toBe(1);
  });

  it('rejects a sample that is congestion rather than a clock reading', () => {
    const clock = new RoomClock();
    clock.add(5, 10);
    expect(clock.accepts(25)).toBe(true);
    expect(clock.accepts(60)).toBe(false);
  });

  it('converts both ways without losing the offset', () => {
    const clock = new RoomClock();
    clock.add(4321, 8);
    const host = clock.localToHost(1000);
    expect(host).toBe(5321);
    expect(clock.hostToLocal(host)).toBe(1000);
  });

  it('ignores nonsense instead of poisoning the estimate', () => {
    const clock = new RoomClock();
    clock.add(Number.NaN, 5);
    clock.add(10, Number.POSITIVE_INFINITY);
    clock.add(10, -1);
    expect(clock.sampleCount).toBe(0);
  });
});
