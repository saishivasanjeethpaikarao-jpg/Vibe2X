import { Track } from '../core/types';

/**
 * What he took out of the queue, for as long as he is in this session.
 *
 * Removing a track used to be a queue edit and nothing else: the next Smart
 * Continue fill rebuilt its candidates from the catalogue, his library and his
 * history, none of which knew about the removal, so the song came straight
 * back. A removal is a decision about this session, so it is remembered for
 * exactly that long and no longer.
 */
export type RemovedTracks = Set<string>;

export function noteRemoved(removed: RemovedTracks, trackId: string): void {
  removed.add(trackId);
}

/**
 * The candidates that may still be added: not removed this session, and not
 * excluded from his taste profile. One filter for both routes, so a track he
 * removed cannot return through the catalogue side while being blocked on the
 * local side.
 */
export function filterCandidates(
  candidates: readonly Track[],
  removed: ReadonlySet<string>,
  excluded: ReadonlySet<string>
): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const track of candidates) {
    if (!track?.id || seen.has(track.id)) continue;
    if (removed.has(track.id) || excluded.has(track.id)) continue;
    seen.add(track.id);
    out.push(track);
  }
  return out;
}
