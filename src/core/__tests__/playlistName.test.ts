import { describe, expect, it } from 'vitest';
import { playlistInitial, playlistName } from '../playlistName';

describe('playlist names', () => {
  it('reads a normal name', () => {
    expect(playlistName({ name: 'Morning' })).toBe('Morning');
  });

  it('falls back instead of throwing when the name is missing', () => {
    // His library held exactly this: 41 tracks, a cover, no name.
    expect(playlistName({})).toBe('Playlist');
    expect(playlistName({ name: undefined })).toBe('Playlist');
    expect(playlistName({ name: null })).toBe('Playlist');
    expect(playlistName({ name: '   ' })).toBe('Playlist');
    expect(playlistName(undefined)).toBe('Playlist');
  });

  it('never returns a non-string for a non-string name', () => {
    expect(playlistName({ name: 41 as unknown as string })).toBe('Playlist');
  });

  it('gives a coverless playlist a real initial', () => {
    expect(playlistInitial({ name: 'late night' })).toBe('L');
    expect(playlistInitial({})).toBe('P');
  });

  it('keeps an emoji-only name whole, and does not call it empty', () => {
    expect(playlistName({ name: '❤️' })).toBe('❤️');
    expect(playlistInitial({ name: '❤️' })).toBe('❤️');
    // A surrogate pair must not be cut in half.
    expect(playlistInitial({ name: '🎧 Night' })).toBe('🎧');
  });
});
