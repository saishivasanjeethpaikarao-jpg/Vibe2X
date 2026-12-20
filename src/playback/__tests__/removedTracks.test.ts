import { describe, expect, it } from 'vitest';
import { filterCandidates, noteRemoved } from '../removedTracks';
import { Track } from '../../core/types';

const track = (id: string): Track => ({
  id, sourceId: id, provider: 'youtube', title: id, artist: { id: 'a', name: 'A' }, albumImageUrl: '', duration: 200,
});

describe('what he removed from the queue', () => {
  it('does not come back in the same session, by either route', () => {
    const removed = new Set<string>();
    noteRemoved(removed, 'b');
    const candidates = [track('a'), track('b'), track('c')];
    expect(filterCandidates(candidates, removed, new Set()).map((t) => t.id)).toEqual(['a', 'c']);
  });

  it('still respects the taste exclusion', () => {
    expect(filterCandidates([track('a'), track('b')], new Set(), new Set(['b'])).map((t) => t.id)).toEqual(['a']);
  });

  it('keeps the order and drops duplicates', () => {
    const out = filterCandidates([track('a'), track('b'), track('a')], new Set(), new Set());
    expect(out.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('lets the same track back in once the session is over', () => {
    const removed = new Set<string>();
    noteRemoved(removed, 'b');
    expect(filterCandidates([track('b')], removed, new Set())).toHaveLength(0);
    // A new selection starts a new set, which is how a removal expires.
    expect(filterCandidates([track('b')], new Set<string>(), new Set())).toHaveLength(1);
  });

  it('ignores candidates with no id', () => {
    expect(filterCandidates([{ ...track('a'), id: '' }], new Set(), new Set())).toHaveLength(0);
  });
});
