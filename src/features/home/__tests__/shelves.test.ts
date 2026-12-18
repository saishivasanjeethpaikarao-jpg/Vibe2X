import { describe, expect, it } from 'vitest';
import { shelfCards, shelfPlan } from '../shelves';
import { Track } from '../../../core/types';

const track = (title: string, artist = 'Anirudh', art = '/a.jpg'): Track => ({
  id: `youtube:${title}:${artist}`, provider: 'youtube', sourceId: title, title,
  artist: { id: artist, name: artist }, albumImageUrl: art, duration: 200,
});

describe('home shelves', () => {
  it('names every shelf for the query behind it', () => {
    const plan = shelfPlan({ languages: ['Telugu', 'Hindi'], artists: ['Arijit Singh'] });
    expect(plan[0]).toEqual({ id: 'artist:Arijit Singh', title: 'More like Arijit Singh', query: 'Arijit Singh songs' });
    expect(plan.find((entry) => entry.id === 'language:Telugu')).toEqual({
      id: 'language:Telugu', title: 'Popular in Telugu', query: 'Telugu hit songs',
    });
    expect(plan.some((entry) => /spotify/i.test(entry.title))).toBe(false);
  });

  it('never puts a song he already has in a shelf', () => {
    const seed = track('Hukum');
    const cards = shelfCards([seed, track('Naa Ready'), track('Badass'), track('Ratata'), track('Vikram')], {
      excludeKeys: new Set(['anirudh|hukum']),
    });
    expect(cards.map((card) => card.title)).not.toContain('Hukum');
    expect(cards).toHaveLength(4);
  });

  it('drops a shelf that cannot fill a row', () => {
    expect(shelfCards([track('One'), track('Two')], { excludeKeys: new Set() })).toEqual([]);
    // Three is still under the four-card minimum.
    expect(shelfCards([track('One'), track('Two'), track('Three')], { excludeKeys: new Set() })).toEqual([]);
  });

  it('drops a shelf when the query returns nothing at all', () => {
    expect(shelfCards([], { excludeKeys: new Set() })).toEqual([]);
  });

  it('drops a shelf when every hit is a song he already owns', () => {
    const owned = [track('Hukum'), track('Naa Ready'), track('Badass'), track('Ratata')];
    const keys = new Set(owned.map((item) => `${item.artist.name.toLowerCase()}|${item.title.toLowerCase()}`));
    expect(shelfCards(owned, { excludeKeys: keys })).toEqual([]);
  });

  it('keeps one card per song even across duplicate uploads', () => {
    const a = track('Hukum');
    const b = { ...track('Hukum'), id: 'youtube:hukum2' };
    const cards = shelfCards([a, b, track('A'), track('B'), track('C')], { excludeKeys: new Set() });
    expect(cards.filter((card) => card.title === 'Hukum')).toHaveLength(1);
  });
});
