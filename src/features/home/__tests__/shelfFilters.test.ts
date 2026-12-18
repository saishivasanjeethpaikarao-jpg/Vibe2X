import { describe, expect, it } from 'vitest';
import {
  SHELF_FILTERS,
  familyOfShelfId,
  shelfVisible,
} from '../shelves';

describe('shelf families', () => {
  it('reads the family from the shelf id', () => {
    expect(familyOfShelfId('artist:Anirudh Ravichander')).toBe('artist');
    expect(familyOfShelfId('language:Telugu')).toBe('language');
    expect(familyOfShelfId('playlist:evening')).toBe('playlist');
    expect(familyOfShelfId('pinned:late-drive')).toBe('playlist');
    expect(familyOfShelfId('trending')).toBe('song');
    expect(familyOfShelfId('on-repeat')).toBe('song');
  });

  it('shows every shelf on All', () => {
    for (const family of ['song', 'artist', 'playlist', 'language'] as const) {
      expect(shelfVisible(family, 'all')).toBe(true);
    }
  });

  it('keeps language tiles with the songs they play', () => {
    expect(shelfVisible('language', 'songs')).toBe(true);
    expect(shelfVisible('artist', 'songs')).toBe(false);
    expect(shelfVisible('playlist', 'songs')).toBe(false);
  });

  it('splits playlists and artists apart', () => {
    expect(shelfVisible('playlist', 'playlists')).toBe(true);
    expect(shelfVisible('song', 'playlists')).toBe(false);
    expect(shelfVisible('artist', 'artists')).toBe(true);
    expect(shelfVisible('language', 'artists')).toBe(false);
  });

  it('offers four chips and no chip for content the app does not have', () => {
    expect(SHELF_FILTERS.map((chip) => chip.label)).toEqual([
      'All',
      'Songs',
      'Playlists',
      'Artists',
    ]);
  });
});
