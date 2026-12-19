import type { Track } from '../core/types';
import type { DownloadRecord } from './types';

export const DOWNLOADS_ORIGIN = 'Downloads';

/** Prefer saved songs already coming up, then the most recently saved copies. */
export function downloadFallbackTracks(queued: readonly Track[], records: readonly DownloadRecord[], attempted: ReadonlySet<string>): Track[] {
  const downloaded = records.filter((record) => record.status === 'completed' && record.localUri);
  const byId = new Map(downloaded.map((record) => [record.trackId, record]));
  const seen = new Set(attempted);
  const result: Track[] = [];
  const add = (track: Track | undefined) => {
    if (!track || seen.has(track.id)) return;
    seen.add(track.id);
    result.push(track);
  };
  for (const track of queued) if (byId.has(track.id)) add(track);
  for (const record of downloaded.sort((a, b) => (b.downloadedAt ?? 0) - (a.downloadedAt ?? 0))) add(record.track);
  return result;
}

/** Unknown connectivity is not itself an offline/online transition. */
export function connectivity(state: { type?: string; isConnected?: boolean; isInternetReachable?: boolean }): 'online' | 'offline' | null {
  if (state.type === 'NONE') return 'offline';
  if (state.isInternetReachable === true && state.isConnected === true) return 'online';
  if (state.type === 'UNKNOWN') return null;
  if (state.isConnected === false || state.isInternetReachable === false) return 'offline';
  if (state.isInternetReachable === true || state.isConnected === true) return 'online';
  return null;
}
