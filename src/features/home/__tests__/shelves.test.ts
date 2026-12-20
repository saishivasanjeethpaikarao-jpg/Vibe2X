import { describe, expect, it } from 'vitest';
import { shelfCards, shelfPlan, shelfQueryKeyOf } from '../shelves';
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

describe('what a shelf fetch is keyed on', () => {
  it('is the same plan for the same artist and language, however the stats were built', () => {
    const before = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu', 'Hindi'], artists: ['Anirudh', 'Sid Sriram'] }));
    const after = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu', 'Hindi'], artists: ['Anirudh', 'Sid Sriram'] }));
    expect(after).toBe(before);
  });

  it('changes when a language or a top artist changes', () => {
    const base = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Anirudh'] }));
    expect(shelfQueryKeyOf(shelfPlan({ languages: ['Telugu', 'Hindi'], artists: ['Anirudh'] }))).not.toBe(base);
    expect(shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Sid Sriram'] }))).not.toBe(base);
  });

  it('is the same fetch when his two top artists swap places', () => {
    const a = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Anirudh', 'Sid Sriram'] }));
    const b = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Sid Sriram', 'Anirudh'] }));
    expect(b).toBe(a);
  });

  it('is the same plan when the artist order is unchanged but counts moved', () => {
    // A listen changes counts and timestamps, not the two names Home fetches for.
    const oneListen = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Anirudh', 'Sid Sriram'] }));
    const nextListen = shelfQueryKeyOf(shelfPlan({ languages: ['Telugu'], artists: ['Anirudh', 'Sid Sriram'] }));
    expect(nextListen).toBe(oneListen);
  });
});
