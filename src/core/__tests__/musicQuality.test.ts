import { describe, expect, it } from 'vitest';
import { looksLikeRealTrack, realTracksOnly } from '../musicQuality';
import { Track } from '../types';

const base = {
  id: 'x', title: 'Premante', artist: { id: 'a', name: 'Sid Sriram' }, album: 'Album',
  albumImageUrl: 'https://img/cover.jpg', audioUrl: '', duration: 240, provider: 'youtube' as const,
  sourceId: 'x',
} as unknown as Track;

const variant = (patch: Record<string, unknown>): Track => ({ ...base, ...patch } as unknown as Track);

describe('what Home is allowed to lead with', () => {
  it('keeps a released track', () => {
    expect(looksLikeRealTrack(base)).toBe(true);
  });

  it('drops edits, jukeboxes, karaoke and episodes by title', () => {
    for (const title of [
      'Nee Gunde Lona 8D Telugu Song',
      'Barsaat (Bass Boosted)',
      'Dude - Jukebox',
      'Karaoke Night',
      'All Songs Non Stop',
      'Episode 12 - Telugu Podcast',
      'Slowed and Reverb Mix',
    ]) {
      expect(looksLikeRealTrack(variant({ title })), title).toBe(false);
    }
  });

  it('drops re-upload channels but keeps label and artist channels', () => {
    expect(looksLikeRealTrack(variant({ artist: { id: 'a', name: 'SR COPIES' } }))).toBe(false);
    expect(looksLikeRealTrack(variant({ artist: { id: 'a', name: 'VocalVenue' } }))).toBe(false);
    expect(looksLikeRealTrack(variant({ artist: { id: 'a', name: 'Sid Sriram - Topic' } }))).toBe(true);
    expect(looksLikeRealTrack(variant({ artist: { id: 'a', name: 'Think Music India' } }))).toBe(true);
  });

  it('drops a result with no artwork, which is the re-upload fingerprint', () => {
    expect(looksLikeRealTrack(variant({ albumImageUrl: '' }))).toBe(false);
  });

  it('drops mixes and clips by length', () => {
    expect(looksLikeRealTrack(variant({ duration: 45 * 60 }))).toBe(false);
    expect(looksLikeRealTrack(variant({ duration: 8 }))).toBe(false);
  });

  it('never second-guesses the user own files', () => {
    expect(looksLikeRealTrack(variant({ provider: 'local', albumImageUrl: '', title: 'voice note 8d' }))).toBe(true);
  });

  it('keeps the order of what survives', () => {
    const kept = realTracksOnly([base, variant({ id: 'y', title: 'Dude - Jukebox' }), variant({ id: 'z', title: 'Kanna Veo' })]);
    expect(kept.map((track) => track.id)).toEqual(['x', 'z']);
  });
});
