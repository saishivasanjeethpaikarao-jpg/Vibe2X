import { describe, expect, it } from 'vitest';
import { trackMenuItems } from '../trackMenu';

const base = { inPlaylist: false, hasQueue: true, canOpenAlbum: true, excludedFromTaste: false };

describe('trackMenuItems', () => {
  it('offers the items that always apply', () => {
    expect(trackMenuItems(base).map((item) => item.id)).toEqual([
      'share', 'addToPlaylist', 'addToQueue', 'goToQueue', 'goToAlbum', 'goToArtist', 'toggleTaste',
    ]);
  });

  it('offers Remove from this playlist only inside a playlist', () => {
    expect(trackMenuItems({ ...base, inPlaylist: true }).map((item) => item.id)).toContain('removeFromPlaylist');
    expect(trackMenuItems(base).map((item) => item.id)).not.toContain('removeFromPlaylist');
  });

  it('drops Go to queue when the queue is empty and Go to album when there is no album', () => {
    const ids = trackMenuItems({ ...base, hasQueue: false, canOpenAlbum: false }).map((item) => item.id);
    expect(ids).not.toContain('goToQueue');
    expect(ids).not.toContain('goToAlbum');
  });

  it('never offers song radio, credits or a Premium-only item', () => {
    const labels = trackMenuItems({ ...base, inPlaylist: true }).map((item) => item.label.toLowerCase());
    expect(labels.some((label) => label.includes('radio'))).toBe(false);
    expect(labels.some((label) => label.includes('credit'))).toBe(false);
    expect(labels.some((label) => label.includes('jam'))).toBe(false);
    expect(labels.some((label) => label.includes('premium'))).toBe(false);
  });

  it('reads the taste item the other way once the track is excluded', () => {
    const excluded = trackMenuItems({ ...base, excludedFromTaste: true }).find((item) => item.id === 'toggleTaste');
    const included = trackMenuItems(base).find((item) => item.id === 'toggleTaste');
    expect(excluded?.label).toBe('Include in your taste profile');
    expect(included?.label).toBe('Exclude from your taste profile');
  });
});
