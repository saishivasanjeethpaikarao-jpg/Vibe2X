import { describe, expect, it } from 'vitest';
import { EndOfSong, endOfSongSummary } from '../diagnostics';

const run = (patch: Partial<EndOfSong>): EndOfSong => ({
  at: Date.now(),
  appState: 'background',
  fired: true,
  trackId: 'A',
  nextTrackId: null,
  nextReason: null,
  resolved: false,
  resolveError: null,
  started: null,
  problemAt: null,
  ...patch,
});

describe('the last end of song, in words he can screenshot', () => {
  it('says when the app was in the background and nothing followed', () => {
    const summary = endOfSongSummary(run({ nextReason: 'the queue was still empty after a refill' }));
    expect(summary.value).toBe('Nothing was chosen after the song ended, with the app in the background');
    expect(summary.detail).toContain('the queue was still empty after a refill');
    expect(summary.detail).toContain('audio unknown');
    expect(summary.detail).toContain('no problem recorded');
  });

  it('separates choosing the next song from playing it', () => {
    const chosen = endOfSongSummary(run({ nextTrackId: 'B' }));
    expect(chosen.value).toBe('A next song was chosen but never started, with the app in the background');
    expect(chosen.detail).toContain('next B');

    const played = endOfSongSummary(run({ nextTrackId: 'B', started: true, resolved: true }));
    expect(played.value).toBe('The next song started, with the app in the background');
    expect(played.detail).toContain('audio started');
  });

  it('carries the reason a stream failed', () => {
    const summary = endOfSongSummary(run({ nextTrackId: 'B', resolveError: 'source_unavailable' }));
    expect(summary.detail).toContain('stream failed: source_unavailable');
  });

  it('says when nothing has been recorded at all', () => {
    expect(endOfSongSummary(null).value).toBe('Nothing recorded yet.');
  });
});
