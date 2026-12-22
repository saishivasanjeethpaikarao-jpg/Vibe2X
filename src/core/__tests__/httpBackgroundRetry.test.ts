import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchJson } from '../http';
import { setAppInBackground } from '../appVisibility';

const failing = vi.fn(async () => {
  throw new Error('Network request failed');
});

beforeEach(() => {
  failing.mockClear();
  vi.stubGlobal('fetch', failing);
  setAppInBackground(false);
});

afterEach(() => {
  vi.useRealTimers();
  setAppInBackground(false);
});

describe('a retry while the app is in the background', () => {
  it('retries at once instead of waiting on a timer that will not run', async () => {
    setAppInBackground(true);
    await expect(fetchJson('https://example.test/x', { retries: 5 })).rejects.toBeTruthy();
    // The first attempt plus the two the cap allows. Without the cap a caller
    // asking for five retries would spin in the background.
    expect(failing).toHaveBeenCalledTimes(3);
  });

  it('still spaces retries out when the app is in front of him', async () => {
    vi.useFakeTimers();
    const pending = fetchJson('https://example.test/x', { retries: 1 });
    const settled = expect(pending).rejects.toBeTruthy();
    await Promise.resolve();
    expect(failing).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await settled;
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
