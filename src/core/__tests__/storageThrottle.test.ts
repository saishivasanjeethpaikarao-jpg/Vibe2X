import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { setItem } = vi.hoisted(() => ({ setItem: vi.fn(async (_key: string, _value: string) => undefined) }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { setItem, getItem: vi.fn(async () => null), removeItem: vi.fn(async () => undefined) },
}));

const { writeJsonThrottled } = await import('../storage');

beforeEach(() => {
  setItem.mockClear();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a write that must not wait for playback to stop', () => {
  it('lands on the first call, then at the interval boundary however often it is called', async () => {
    // Once a second, like the position tick.
    writeJsonThrottled('position:a', { position: 1 }, 2000);
    expect(setItem).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    writeJsonThrottled('position:a', { position: 2 }, 2000);
    expect(setItem).toHaveBeenCalledTimes(1);

    // A second call inside the window must not push the write back.
    vi.advanceTimersByTime(500);
    writeJsonThrottled('position:a', { position: 3 }, 2000);
    expect(setItem).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(500);
    expect(setItem).toHaveBeenCalledTimes(2);
    // The newest value is the one that lands.
    expect(JSON.parse(String(setItem.mock.calls[1][1]))).toEqual({ position: 3 });
  });

  it('keeps writing as the music plays, so a kill loses at most one interval', async () => {
    writeJsonThrottled('position:b', { position: 1 }, 2000);
    for (let second = 2; second <= 6; second += 1) {
      vi.advanceTimersByTime(1000);
      writeJsonThrottled('position:b', { position: second }, 2000);
    }
    // 0s, 2s and 4s landed; 6s is scheduled.
    expect(setItem.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
