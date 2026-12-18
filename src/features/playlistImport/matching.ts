import { Track } from '../../core/types';
import {
  MatchCandidate,
  MatchConfidence,
  SourceTrack,
  SpotifyTrackMatch,
} from './types';
import { matchingVariants, normalizeMetadata } from './normalization';

const QUALIFIERS = [
  'live',
  'remix',
  'acoustic',
  'instrumental',
  'karaoke',
  'demo',
  'radio edit',
  'sped up',
  'slowed',
  'reverb',
  'reprise',
  'cover',
];

// The same song is released in several languages with the same title and often
// the same artist name. When a row names a language and the result does not name
// the same one, that is not something to decide silently.
const LANGUAGES = [
  'hindi', 'tamil', 'telugu', 'malayalam', 'kannada', 'bengali', 'marathi', 'punjabi',
  'gujarati', 'urdu', 'english', 'spanish', 'korean', 'japanese', 'mandarin', 'chinese',
  'arabic', 'french', 'german', 'portuguese', 'italian', 'russian', 'turkish',
  'indonesian', 'thai', 'bhojpuri', 'assamese', 'odia', 'nepali', 'sinhala',
];

function languageTags(...values: (string | undefined)[]): Set<string> {
  const found = new Set<string>();
  const haystack = values.filter(Boolean).join(' ').toLowerCase();
  if (!haystack) return found;
  for (const language of LANGUAGES) {
    if (new RegExp(`\\b${language}\\b`).test(haystack)) found.add(language);
  }
  return found;
}

function titleCore(value: string): string {
  return value.replace(/[\s([{\-]+(?:featuring|feat\.?|ft\.?)\s+[^\])}]+[\])}]?\s*$/i, ' ');
}

export function normalizeText(value: string): string {
  return normalizeMetadata(value);
}

function tokens(value: string): Set<string> {
  return new Set(normalizeText(value).split(' ').filter(Boolean));
}

function overlap(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (!a.size || !b.size) return 0;
  let common = 0;
  for (const token of a) if (b.has(token)) common++;
  return (2 * common) / (a.size + b.size);
}

function variantOverlap(left: string, right: string, title = false): number {
  const leftVariants = matchingVariants(left, title);
  const rightVariants = matchingVariants(right, title);
  let best = 0;
  for (const a of leftVariants) for (const b of rightVariants) best = Math.max(best, overlap(a, b));
  return best;
}

function qualifierSet(value: string): Set<string> {
  const normalized = ` ${normalizeText(value)} `;
  return new Set(QUALIFIERS.filter((q) => normalized.includes(` ${q} `)));
}

function sameQualifiers(left: string, right: string): boolean {
  const a = [...qualifierSet(left)].sort().join('|');
  const b = [...qualifierSet(right)].sort().join('|');
  return a === b;
}

function confidenceFor(score: number): MatchConfidence {
  if (score >= 0.88) return 'HIGH';
  if (score >= 0.72) return 'MEDIUM';
  if (score >= 0.58) return 'LOW';
  return 'NO_MATCH';
}

export function scoreTrackMatch(source: SourceTrack, candidate: Track): MatchCandidate | null {
  const reasons: string[] = [];
  const titleSimilarity = variantOverlap(titleCore(source.title), titleCore(candidate.title), true);
  const sourceArtists = source.artists.filter(Boolean);
  const candidateArtists = candidate.artist.name
    .split(/\s*(?:,|;|&|\band\b|\bfeaturing\b|\bfeat\.?\b|\bft\.?\b|\bx\b)\s*/i)
    .filter(Boolean);
  const combinedCandidateArtist = candidate.artist.name;
  if (combinedCandidateArtist) candidateArtists.push(combinedCandidateArtist);

  const primaryArtist = sourceArtists[0] ?? '';
  const primaryScore = Math.max(
    ...candidateArtists.map((artist) => variantOverlap(primaryArtist, artist)),
    0
  );
  const allArtistScore = sourceArtists.length
    ? sourceArtists.reduce(
        (sum, artist) =>
          sum + Math.max(...candidateArtists.map((other) => variantOverlap(artist, other)), 0),
        0
      ) / sourceArtists.length
    : 0;

  if (titleSimilarity > 0.95) reasons.push('title');
  if (primaryScore > 0.9) reasons.push('artist');

  let durationScore = 0.5;
  if (source.duration > 0 && candidate.duration > 0) {
    const delta = Math.abs(source.duration - candidate.duration);
    durationScore = Math.max(0, 1 - delta / 30);
    if (delta <= 4) reasons.push('duration');
  }

  const albumScore = source.album && candidate.album ? variantOverlap(source.album, candidate.album) : 0.5;
  const titleOnly = sourceArtists.length === 0;
  let score = titleOnly
    ? titleSimilarity * 0.85 + durationScore * 0.1 + albumScore * 0.05
    : titleSimilarity * 0.5 + primaryScore * 0.27 + allArtistScore * 0.1 + durationScore * 0.08 + albumScore * 0.05;

  // Edition words are musically meaningful. A studio original must not be
  // silently replaced by a live/remix version with the same title and artist.
  if (!sameQualifiers(source.title, candidate.title)) {
    score -= 0.28;
    reasons.push('edition differs');
  }

  // Same-title songs by the wrong artist are never acceptable auto-matches.
  if (!titleOnly && primaryScore < 0.65) score -= 0.3;

  score = Math.max(0, Math.min(1, score));
  // Without an artist, a same-title song can be a different recording.
  // Surface it for review, but never silently auto-accept it.
  let confidence: MatchConfidence = titleOnly && score >= 0.58 ? 'MEDIUM' : confidenceFor(score);

  // A title and artist match on its own is not enough to auto-accept. The same
  // song exists in several languages, and regional and cover versions carry the
  // same title and often the same artist name. Something else in the row has to
  // agree - the album, the duration, or an ISRC - before this counts as strong.
  const artistAgrees = !titleOnly && primaryScore >= 0.65;
  const albumAgrees = Boolean(source.album && candidate.album && albumScore >= 0.6);
  const durationAgrees = reasons.includes('duration');
  const isrcAgrees = Boolean(source.isrc && candidate.sourceId.toLowerCase().includes(source.isrc.toLowerCase()));
  if (confidence === 'HIGH' && !(artistAgrees && (albumAgrees || durationAgrees || isrcAgrees))) {
    confidence = 'MEDIUM';
    reasons.push('title and artist only');
  }

  // A named language that the result does not share, or does not answer at all,
  // is the wrong-version case that put the wrong songs in the library before.
  const sourceLanguages = languageTags(source.title, source.album, source.artists.join(' '));
  const candidateLanguages = languageTags(candidate.language, candidate.title, candidate.album);
  if (
    confidence === 'HIGH' &&
    sourceLanguages.size > 0 &&
    ![...candidateLanguages].some((language) => sourceLanguages.has(language))
  ) {
    confidence = 'MEDIUM';
    reasons.push('language differs');
  }

  if (confidence === 'NO_MATCH') return null;

  return { track: candidate, score, confidence, reasons };
}

export function matchSpotifyTrack(source: SourceTrack, candidates: Track[]): SpotifyTrackMatch {
  const alternatives = candidates
    .map((track) => scoreTrackMatch(source, track))
    .filter((candidate): candidate is MatchCandidate => candidate !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const best = alternatives[0];
  const ambiguous = best && alternatives[1] && best.score - alternatives[1].score < 0.04;
  // More than one plausible candidate is a choice, never a strong match: the
  // user is being asked to tell two versions apart, so the row must not arrive
  // already decided and must not be labelled strong.
  const contested = alternatives.filter((candidate) => candidate.confidence !== 'LOW').length > 1;
  let confidence: MatchConfidence = best?.confidence ?? 'NO_MATCH';
  if (confidence === 'HIGH' && (ambiguous || contested)) confidence = 'MEDIUM';

  // A single strong candidate is preselected and counted as chosen. Anything
  // else waits for an explicit choice.
  const decided = confidence === 'HIGH';

  return {
    source,
    confidence,
    alternatives,
    selectedTrack: decided ? best.track : null,
    // No alternatives cannot be reviewed into a match; count it as skipped.
    reviewed: decided || !best,
    failureReason: ambiguous ? 'AMBIGUOUS' : !best ? candidates.length ? 'LOW_CONFIDENCE' : 'NO_CANDIDATES' : undefined,
  };
}
