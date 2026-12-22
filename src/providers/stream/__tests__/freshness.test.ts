import { describe, expect, it } from 'vitest';
import { PRELOAD_FRESH_MS, streamFreshness } from '../freshness';

describe('stream freshness', () => {
  it('trusts a URL resolved a moment ago on this network', () => {
    const now = 1_000_000;
    expect(streamFreshness({ fetchedAt: now - 5_000, network: 'wifi:10.0.0.4' }, now, 'wifi:10.0.0.4')).toBe('fresh');
  });

  it('refuses a URL older than the window even when it has not expired', () => {
    const now = 1_000_000;
    expect(streamFreshness({ fetchedAt: now - (PRELOAD_FRESH_MS + 1), network: 'wifi:10.0.0.4' }, now, 'wifi:10.0.0.4'))
      .toBe('too-old');
  });

  it('treats the edge of the window as still fresh', () => {
    const now = 1_000_000;
    expect(streamFreshness({ fetchedAt: now - PRELOAD_FRESH_MS, network: null }, now, null)).toBe('fresh');
  });

  it('refuses a URL resolved on a different network', () => {
    const now = 1_000_000;
    expect(streamFreshness({ fetchedAt: now - 1_000, network: 'WIFI:10.0.0.4' }, now, 'CELLULAR:10.9.9.9'))
      .toBe('other-network');
  });

  it('does not treat an unknown identity as a different network', () => {
    const now = 1_000_000;
    expect(streamFreshness({ fetchedAt: now - 1_000, network: null }, now, 'WIFI:10.0.0.4')).toBe('fresh');
    expect(streamFreshness({ fetchedAt: now - 1_000, network: 'WIFI:10.0.0.4' }, now, null)).toBe('fresh');
  });

  it('has nothing to trust when nothing is cached', () => {
    expect(streamFreshness(null)).toBe('unknown');
    expect(streamFreshness(undefined)).toBe('unknown');
  });
});
