import { describe, expect, it } from 'vitest';
import { Track } from '../../core/types';
import { DEFAULT_MUSIC_PREFERENCES } from '../../core/musicPreferences';
import { AutoContinueManager, rankContinuationDetailed } from '../AutoContinueManager';
import { RecommendationReranker, readRankedMoods, validateRankedIds } from '../RecommendationReranker';

const track = (id: string, title: string, artist: string, album?: string): Track => ({
  id: `youtube:${id}`, sourceId: id, provider: 'youtube', title, artist: { id: artist, name: artist }, album,
  albumImageUrl: '', duration: 190,
});
const seed = track('seed', 'Soft English Song', 'Indie Artist', 'Indie Album');
const prefs = { ...DEFAULT_MUSIC_PREFERENCES, languages: ['Telugu', 'Hindi'], favoriteArtists: [
  { artistId: 'fav', name: 'Telugu Artist', provider: 'youtube' },
] };
const empty = { liked: [], history: [], recentIds: new Set<string>(), suppressedIds: new Set<string>() };

describe('hybrid Smart Continue', () => {
  it('keeps current-song relevance ahead of conflicting taste and history', () => {
    const english = track('english', 'Related Song', 'Indie Artist', 'Indie Album');
    const telugu = track('telugu', 'Old Telugu Hit', 'Telugu Artist');
    const ranks = rankContinuationDetailed(seed, [
      { track: telugu, origin: 'favoriteArtistSearch' }, { track: english, origin: 'related' },
    ], new Set(), { ...empty, preferences: prefs, history: [{ track: telugu, playedAt: Date.now() - 86400000 }] }, () => true);
    expect(ranks[0].track.id).toBe(english.id);
    expect(ranks[0].reasons).toContain('current artist');
  });
  it('accepts only supplied, unique structured AI IDs', () => {
    const allowed = new Set(['a', 'b']);
    expect(validateRankedIds({ tracks: [{ candidateId: 'b', score: 0.9 }] }, allowed)).toEqual(['b']);
    expect(validateRankedIds({ tracks: [{ candidateId: 'invented', score: 1 }] }, allowed)).toBeNull();
    expect(validateRankedIds({ tracks: [{ candidateId: 'a', score: 1 }, { candidateId: 'a', score: 0.8 }] }, allowed)).toBeNull();
    expect(validateRankedIds({ tracks: [{ candidateId: 'a', score: 'high' }] }, allowed)).toBeNull();
  });
  it('uses deterministic candidates when AI times out or returns malformed output', async () => {
    const candidate = track('related', 'Another Indie Song', 'Indie Artist');
    const second = track('related-2', 'New Related Indie Song', 'Another Indie Artist');
    let attempted = false;
    const failing: RecommendationReranker = { rerank: async () => { attempted = true; throw new Error('timeout'); } };
    const manager = new AutoContinueManager({ related: async () => [candidate, second], search: async () => [], canPlay: () => true }, failing);
    manager.start(seed);
    const result = await manager.refill(new Set([seed.id]), { ...empty, preferences: prefs, useAIReranking: true });
    expect(attempted).toBe(true);
    expect(result.map((item) => item.id)).toContain(candidate.id);
    expect(result.map((item) => item.id)).toContain(second.id);
  });
  it('rejects a current-song alternate upload before model ranking', async () => {
    const duplicate = track('duplicate', 'Soft English Song Lyrics', 'Indie Artist');
    const related = track('related', 'New Indie Song', 'Indie Artist');
    const another = track('another', 'Another Indie Song', 'Different Artist');
    let supplied: string[] = [];
    const spy: RecommendationReranker = { rerank: async (_context, candidates) => {
      supplied = candidates.map((item) => item.track.id); return supplied;
    } };
    const manager = new AutoContinueManager({ related: async () => [duplicate, related, another], search: async () => [], canPlay: () => true }, spy);
    manager.start(seed);
    const result = await manager.refill(new Set([seed.id]), { ...empty, useAIReranking: true });
    expect(result.map((item) => item.id)).toContain(related.id);
    expect(result.map((item) => item.id)).toContain(another.id);
    expect(supplied).not.toContain(duplicate.id);
  });
  it('does not let an unknown mocked AI ID replace valid provider tracks', async () => {
    const one = track('one', 'New Indie Song', 'Indie Artist');
    const two = track('two', 'New Related Song', 'Indie Artist');
    const bad: RecommendationReranker = { rerank: async () => ['invented'] };
    const manager = new AutoContinueManager({ related: async () => [one, two], search: async () => [], canPlay: () => true }, bad);
    manager.start(seed);
    const result = await manager.refill(new Set([seed.id]), { ...empty, useAIReranking: true });
    expect(result.map((item) => item.id)).toEqual(expect.arrayContaining([one.id, two.id]));
    expect(result.map((item) => item.id)).not.toContain('invented');
  });
  it('applies a valid AI order and reports when deterministic fallback is used', async () => {
    const one = track('order-one', 'First related track', 'Indie Artist');
    const two = track('order-two', 'Second related track', 'Other Artist');
    const manager = new AutoContinueManager({ related: async () => [one, two], search: async () => [], canPlay: () => true }, {
      rerank: async () => [two.id, one.id],
    });
    manager.start(seed);
    expect((await manager.refill(new Set([seed.id]), { ...empty, useAIReranking: true })).map((item) => item.id)).toEqual([two.id, one.id]);
    expect(manager.diagnostics).toMatchObject({ aiEnabled: true, aiRequestSent: true, responseValid: true, aiOrderingApplied: true, fallbackUsed: false });

    const fallback = new AutoContinueManager({ related: async () => [one, two], search: async () => [], canPlay: () => true }, {
      rerank: async () => { throw new Error('recommendation_http_429'); },
    });
    fallback.start(seed);
    expect((await fallback.refill(new Set([seed.id]), { ...empty, useAIReranking: true })).length).toBe(2);
    expect(fallback.diagnostics).toMatchObject({ aiRequestSent: true, aiOrderingApplied: false, fallbackUsed: true, fallbackReason: 'rate_limited' });
  });
});

describe('mood in the Smart Continue score', () => {
  it('reads only the fixed mood vocabulary', () => {
    const { mood, moods } = readRankedMoods({
      mood: 'calm',
      tracks: [{ candidateId: 'a', score: 0.9, mood: 'calm' }, { candidateId: 'b', score: 0.8, mood: 'screaming' }, { candidateId: 'c', score: 0.7 }],
    });
    expect(mood).toBe('calm');
    expect(moods.get('a')).toBe('calm');
    expect(moods.has('b')).toBe(false);
    expect(moods.has('c')).toBe(false);
  });

  it('lifts a pick that matches the session mood and records why', async () => {
    const calm = track('calm', 'Quiet Evening Song', 'Indie Artist');
    const loud = track('loud', 'Very Loud Song', 'Indie Artist');
    const reranker: RecommendationReranker = {
      rerank: async () => [loud.id, calm.id],
      getLastMoods: () => ({ mood: 'calm', moods: new Map([[calm.id, 'calm'], [loud.id, 'intense']]) }),
    };
    const manager = new AutoContinueManager({ related: async () => [calm, loud], search: async () => [], canPlay: () => true }, reranker);
    manager.start(seed);
    const picks = await manager.refill(new Set(), { ...empty, useAIReranking: true }, 2);
    expect(picks[0].id).toBe(calm.id);
    expect(manager.diagnostics?.mood).toBe('calm');
  });
});

describe('mood failure handling', () => {
  it('stops calling the service for the session after a payment error', async () => {
    const candidate = track('related', 'Another Indie Song', 'Indie Artist');
    const second = track('related-2', 'New Related Indie Song', 'Another Indie Artist');
    let calls = 0;
    const reranker: RecommendationReranker = {
      rerank: async () => { calls += 1; throw new Error('recommendation_billing'); },
    };
    const manager = new AutoContinueManager({ related: async () => [candidate, second], search: async () => [], canPlay: () => true }, reranker);
    manager.start(seed);
    const first = await manager.refill(new Set(), { ...empty, useAIReranking: true }, 2);
    expect(first.length).toBeGreaterThan(0);
    expect(manager.diagnostics?.fallbackReason).toBe('billing');
    manager.advance(seed);
    await manager.refill(new Set(), { ...empty, useAIReranking: true }, 2);
    expect(calls).toBe(1);
  });
});
