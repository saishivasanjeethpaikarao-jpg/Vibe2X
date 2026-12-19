import { describe, expect, it } from 'vitest';
import type { Track } from '../../core/types';
import { connectivity, downloadFallbackTracks } from '../downloadFallback';
import type { DownloadRecord } from '../types';

const track = (id: string): Track => ({ id, provider: 'youtube', sourceId: id, title: id, artist: { id: 'a', name: 'Artist' }, albumImageUrl: '', duration: 180 });
const saved = (id: string, downloadedAt: number): DownloadRecord => ({ trackId: id, track: track(id), source: 'youtube', status: 'completed', localUri: `file:///offline/${id}.m4a`, downloadedAt });

describe('offline fallback order', () => {
  it('takes upcoming downloads before unrelated recent downloads and preserves saved songs outside the queue', () => {
    const list = downloadFallbackTracks([track('stream'), track('queued'), track('queued')], [saved('recent', 3), saved('queued', 1), saved('older', 2)], new Set());
    expect(list.map(({ id }) => id)).toEqual(['queued', 'recent', 'older']);
  });
  it('skips previously attempted, incomplete and unbacked records', () => {
    const bad = { ...saved('incomplete', 2), status: 'failed' as const };
    const missing = { ...saved('missing', 3), localUri: undefined };
    expect(downloadFallbackTracks([track('missing'), track('incomplete'), track('tried')], [saved('tried', 1), bad, missing], new Set(['tried']))).toEqual([]);
  });
});

describe('network transitions', () => {
  it('distinguishes validated, offline and indeterminate network updates', () => {
    expect(connectivity({ type: 'NONE' })).toBe('offline');
    expect(connectivity({ type: 'WIFI', isConnected: true, isInternetReachable: false })).toBe('offline');
    expect(connectivity({ type: 'UNKNOWN', isConnected: false })).toBeNull();
    expect(connectivity({ type: 'UNKNOWN', isConnected: true, isInternetReachable: true })).toBe('online');
    expect(connectivity({ type: 'CELLULAR', isConnected: true, isInternetReachable: true })).toBe('online');
  });
});
