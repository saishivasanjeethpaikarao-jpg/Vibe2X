import { describe, expect, it } from 'vitest';
import { Track } from '../../../core/types';
import { languageTile, scriptFor } from '../languageTile';

const track = (art: string): Track => ({ id: 't', sourceId: 't', provider: 'youtube', title: 'Song',
  artist: { id: 'a', name: 'Artist' }, album: 'Film', duration: 200, albumImageUrl: art });

describe('languageTile', () => {
  it('shows the cover of the track the tap plays', () => {
    expect(languageTile('Telugu', track('https://img/now.jpg'), 'https://img/old.jpg').artworkUri).toBe('https://img/now.jpg');
  });

  it('falls back to the most-played cover while the first search is in flight', () => {
    expect(languageTile('Telugu', undefined, 'https://img/old.jpg').artworkUri).toBe('https://img/old.jpg');
  });

  it('leaves the artwork empty when nothing can be loaded, so the tile goes typographic', () => {
    const tile = languageTile('Tamil');
    expect(tile.artworkUri).toBeUndefined();
    expect(tile.script).toBe('தமிழ்');
  });

  it('describes what the tap does instead of counting plays', () => {
    expect(languageTile('Telugu').subtitle).toBe('Plays Telugu songs');
  });

  it('writes a language it does not know as the name given', () => {
    expect(scriptFor('Konkani')).toBe('Konkani');
  });
});
