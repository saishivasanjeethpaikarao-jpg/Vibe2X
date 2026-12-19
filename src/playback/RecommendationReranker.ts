import { Track } from '../core/types';
import { FavoriteArtist } from '../core/musicPreferences';

export type RerankContext = {
  current: Track;
  session: Track[];
  searchQuery?: string;
  languages: string[];
  favoriteArtists: FavoriteArtist[];
  likedArtists: string[];
  skippedArtists: string[];
};

export type RerankCandidate = { track: Track; score: number };

/** The fixed mood vocabulary the recommendation service may answer with. */
export const MOODS = ['calm', 'warm', 'upbeat', 'intense', 'night'] as const;
export type Mood = (typeof MOODS)[number];

export function readMood(value: unknown): Mood | null {
  return typeof value === 'string' && (MOODS as readonly string[]).includes(value) ? (value as Mood) : null;
}

/** Per-candidate moods from a ranking response, plus the session mood it named. */
export function readRankedMoods(value: unknown): { mood: Mood | null; moods: Map<string, Mood> } {
  const moods = new Map<string, Mood>();
  if (!value || typeof value !== 'object' || !('tracks' in value) || !Array.isArray(value.tracks)) {
    return { mood: null, moods };
  }
  for (const entry of value.tracks) {
    if (!entry || typeof entry !== 'object') continue;
    const id = (entry as { candidateId?: unknown }).candidateId;
    const mood = readMood((entry as { mood?: unknown }).mood);
    if (typeof id === 'string' && mood) moods.set(id, mood);
  }
  const named = readMood((value as { mood?: unknown }).mood);
  return { mood: named, moods };
}
export interface RecommendationReranker {
  rerank(context: RerankContext, candidates: RerankCandidate[], signal: AbortSignal): Promise<string[]>;
  /** Mood labels from the last ranking, when the service supplied them. */
  getLastMoods?(): { mood: Mood | null; moods: Map<string, Mood> };
}

/** Unknown, repeated, or malformed model IDs invalidate the entire response. */
export function validateRankedIds(value: unknown, allowed: ReadonlySet<string>): string[] | null {
  if (!value || typeof value !== 'object' || !('tracks' in value) || !Array.isArray(value.tracks)) return null;
  const ids: string[] = [];
  for (const entry of value.tracks) {
    if (!entry || typeof entry !== 'object' || typeof entry.candidateId !== 'string' ||
        typeof entry.score !== 'number' || !Number.isFinite(entry.score) || entry.score < 0 || entry.score > 1 ||
        !allowed.has(entry.candidateId) || ids.includes(entry.candidateId)) return null;
    ids.push(entry.candidateId);
  }
  return ids.length ? ids : null;
}

export class RemoteAIReranker implements RecommendationReranker {
  /**
   * Mood labels already paid for. Free quota is what runs out, so a track is
   * never asked about twice in a session.
   */
  private moodCache = new Map<string, Mood>();
  private sessionMood: Mood | null = null;

  // The Worker allows a 4s hosted-model call. A shorter client deadline made
  // valid slow replies look like perpetual deterministic fallback.
  constructor(private readonly endpoint: string, private readonly timeoutMs = 5500) {}

  getLastMoods(): { mood: Mood | null; moods: Map<string, Mood> } {
    return { mood: this.sessionMood, moods: new Map(this.moodCache) };
  }

  /** Mood labels are reused across fills; the model is only asked about new tracks. */
  private rememberMoods(value: unknown): void {
    const { mood, moods } = readRankedMoods(value);
    if (mood) this.sessionMood = mood;
    moods.forEach((label, id) => this.moodCache.set(id, label));
  }

  async rerank(context: RerankContext, candidates: RerankCandidate[], signal: AbortSignal): Promise<string[]> {
    if (!this.endpoint.startsWith('https://')) throw new Error('Recommendation endpoint is not HTTPS');
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, this.timeoutMs);
    const compact = (track: Track) => ({ id: track.id, title: track.title, artist: track.artist.name, album: track.album ?? '', duration: track.duration, language: track.language ?? '' });
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({
          current: compact(context.current), session: context.session.slice(-3).map(compact),
          searchQuery: context.searchQuery?.slice(0, 80) ?? '', languages: context.languages.slice(0, 10),
          favoriteArtists: context.favoriteArtists.slice(0, 10).map((artist) => artist.name),
          likedArtists: context.likedArtists.slice(0, 5), skippedArtists: context.skippedArtists.slice(0, 5),
          candidates: candidates.slice(0, 40).map(({ track, score }) => ({ candidateId: track.id, ...compact(track), deterministicScore: score })),
        }),
      });
      // 402/403 is a payment problem, not a quota problem: the free assumption
      // is wrong and the caller stops asking for the rest of the session.
      if (response.status === 402 || response.status === 403) throw new Error('recommendation_billing');
      if (!response.ok) throw new Error(`recommendation_http_${response.status}`);
      const body: unknown = await response.json();
      this.rememberMoods(body);
      const ranked = validateRankedIds(body, new Set(candidates.map(({ track }) => track.id)));
      if (!ranked) throw new Error('invalid_response');
      return ranked;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    }
  }
}
