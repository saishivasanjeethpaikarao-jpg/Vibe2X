import { describe, expect, it } from 'vitest';
import { homeQuickPicks } from '../homeQuickPicks';
import type { Playlist } from '../../core/types';

const playlist = (id: string, updatedAt: number, pinned = false): Playlist => ({
  id, name: id, createdAt: 0, updatedAt, pinned, tracks: [], coverImageUrl: '', creator: '', description: '',
});

describe('Home quick picks', () => {
  it('shows six real destinations even with an empty collection and no saved languages', () => {
    const picks = homeQuickPicks([], [], 'All');
    expect(picks).toHaveLength(6);
    expect(picks.slice(1).every((pick) => pick.kind === 'shortcut')).toBe(true);
  });
  it('mixes the actual selections, prioritizes pinning then recency, and does not mutate the original list', () => {
    const lists = [playlist('Older', 28), playlist('Latest', 40), playlist('Pinned', 1, true)];
    expect(homeQuickPicks(lists, ['Telugu', 'telugu', 'Other', 'Hindi'], 'All').map((pick) => pick.title)).toEqual([
      'Liked Songs', 'Telugu', 'Pinned', 'Hindi', 'Latest', 'Older',
    ]);
    expect(lists[0].name).toBe('Older');
  });
  it('keeps filters honest rather than padding them with unrelated content', () => {
    expect(homeQuickPicks([], ['Telugu'], 'Languages').map((pick) => pick.title)).toEqual(['Telugu']);
    expect(homeQuickPicks([], [], 'Playlists').map((pick) => pick.title)).toEqual(['Liked Songs']);
  });
});
