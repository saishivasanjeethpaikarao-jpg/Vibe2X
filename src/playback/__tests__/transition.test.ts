import { describe, expect, it, vi } from 'vitest';
import {
  feedbackFor,
  LONG_WAIT_FEEDBACK_MS,
  PlaybackTransition,
  PREPARING_FEEDBACK_MS,
  failureClassFor,
  retryDelayFor,
  shouldAdvanceAfterFailure,
  sourceVerdict,
  MAX_CONSECUTIVE_FAILURES,
} from '../transition';
import { PlaybackTiming } from '../timing';

describe('playback transition feedback', () => {
  it('keeps instant transitions invisible and reveals real waits progressively', () => {
    expect(feedbackFor('resolving', PREPARING_FEEDBACK_MS - 1)).toBe('hidden');
    expect(feedbackFor('preparing', PREPARING_FEEDBACK_MS)).toBe('preparing');
    expect(feedbackFor('buffering', LONG_WAIT_FEEDBACK_MS)).toBe('long');
    expect(feedbackFor('playing', LONG_WAIT_FEEDBACK_MS)).toBe('hidden');
    expect(feedbackFor('failed', 0)).toBe('failed');
  });

  it('coalesces duplicate taps and rejects late completion after a newer selection', () => {
    const transition = new PlaybackTransition();
    const a = transition.begin('A');
    expect(a).not.toBeNull();
    expect(transition.begin('A')).toBeNull();
    const b = transition.begin('B');
    expect(b).not.toBeNull();
    expect(transition.advance(a!, 'playing')).toBe(false);
    expect(transition.isCurrent(b!)).toBe(true);
    expect(transition.advance(b!, 'playing')).toBe(true);
  });

  it('allows Retry after failure and latest intent wins across rapid Next requests', () => {
    const transition = new PlaybackTransition();
    const b = transition.begin('B')!;
    const c = transition.begin('C')!;
    const d = transition.begin('D')!;
    expect(transition.advance(b, 'playing')).toBe(false);
    expect(transition.advance(c, 'playing')).toBe(false);
    expect(transition.advance(d, 'failed')).toBe(true);
    const retry = transition.begin('D');
    expect(retry).not.toBeNull();
    expect(transition.advance(retry!, 'playing')).toBe(true);
  });

  it('skips a failed automatic candidate to the next item, with a bounded limit', () => {
    // Any single failure steps over the track, automatic or not: a bad song is
    // never the user's decision.
    expect(shouldAdvanceAfterFailure({ hasNext: true, skipped: 0, maximum: 3, consecutiveFailures: 1 })).toBe(true);
    expect(shouldAdvanceAfterFailure({ hasNext: true, skipped: 0, maximum: 3, consecutiveFailures: 1, maxConsecutive: 2 })).toBe(true);
    // Nothing left to play, the skip cap, or a run of failures all stop it.
    expect(shouldAdvanceAfterFailure({ hasNext: false, skipped: 0, maximum: 3, consecutiveFailures: 1 })).toBe(false);
    expect(shouldAdvanceAfterFailure({ hasNext: true, skipped: 3, maximum: 3, consecutiveFailures: 1 })).toBe(false);
    expect(shouldAdvanceAfterFailure({ hasNext: true, skipped: 0, maximum: 3, consecutiveFailures: MAX_CONSECUTIVE_FAILURES })).toBe(false);
  });

  it('retries a track quietly before giving up on it', () => {
    expect(retryDelayFor(0)).toBe(400);
    expect(retryDelayFor(1)).toBe(1_200);
    expect(retryDelayFor(2)).toBeNull();
    expect(retryDelayFor(9)).toBeNull();
  });

  it('names the class of failure so a report can be diagnosed', () => {
    expect(failureClassFor('network')).toBe('network');
    expect(failureClassFor('timeout')).toBe('network');
    expect(failureClassFor('track_unavailable')).toBe('resolution');
    expect(failureClassFor('region_restricted')).toBe('resolution');
    expect(failureClassFor('source_unavailable')).toBe('empty_source');
    expect(failureClassFor('playback_failed')).toBe('other');
  });

  it('records stage durations without a URL, title, or credentials', () => {
    let now = 1_000;
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const timing = new PlaybackTiming(true, () => now, 900);
    timing.mark('resolverStart');
    now = 1_140;
    timing.mark('resolverComplete');
    now = 1_300;
    timing.mark('nativeLoadStart');
    now = 1_600;
    timing.mark('nativeReady');
    now = 1_720;
    timing.mark('firstPlaying');
    const result = timing.finish('playing');
    expect(result).toMatchObject({
      intent: 0, resolverStart: 100, resolverComplete: 240,
      nativeLoadStart: 400, nativeReady: 700, firstPlaying: 820,
      outcome: 'playing', preloaded: true,
    });
    expect(JSON.stringify(result)).not.toContain('https');
    log.mockRestore();
  });
});

describe('what a failed stream URL tells us', () => {
  it('is unplayable when a fresh resolve hands back the same URL', () => {
    expect(sourceVerdict({ compared: true, attemptedUrl: 'https://x/a', freshUrl: 'https://x/a' })).toBe('unplayable');
  });

  it('is worth a retry when the fresh resolve hands back a different URL', () => {
    expect(sourceVerdict({ compared: true, attemptedUrl: 'https://x/a', freshUrl: 'https://x/b' })).toBe('retry');
  });

  it('says nothing when the re-resolve never ran or failed', () => {
    expect(sourceVerdict({ compared: false, attemptedUrl: 'https://x/a', freshUrl: 'https://x/a' })).toBe('unknown');
    expect(sourceVerdict({ compared: true, attemptedUrl: 'https://x/a', freshUrl: null })).toBe('unknown');
    expect(sourceVerdict({ compared: true, attemptedUrl: null, freshUrl: 'https://x/a' })).toBe('unknown');
  });
});
