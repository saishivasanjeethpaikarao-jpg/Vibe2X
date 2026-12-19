import { readJson, writeJson } from '../core/storage';

/**
 * The last cover the app tried to sample a colour from, and why it got nothing.
 *
 * The player no longer depends on the sampled colour, but a null here is still
 * a fact worth seeing: it means the native module is missing, the image did not
 * decode, or every sampled pixel was transparent.
 */
export type TintReason = 'ok' | 'no-artwork' | 'module-missing' | 'fetch-failed' | 'decode-failed' | 'empty-image' | 'rejected';

export type TintReport = {
  at: number;
  /** Host of the cover, never the full signed URL. */
  host: string | null;
  source: 'native' | 'web';
  reason: TintReason;
  /** The colour that came back, when one did. */
  colour: string | null;
  /** Raw averages from the sampler, when it returned any. */
  rgb: { r: number; g: number; b: number } | null;
  detail: string | null;
};

const KEY = 'vibe2x:theme:last-tint';

export function recordTintSample(report: TintReport): void {
  void writeJson(KEY, report);
}

export function readTintSample(): Promise<TintReport | null> {
  return readJson<TintReport | null>(KEY, null);
}

const REASON_WORDS: Record<TintReason, string> = {
  ok: 'sampled',
  'no-artwork': 'no cover to sample',
  'module-missing': 'the native module is not in this build',
  'fetch-failed': 'the cover could not be fetched',
  'decode-failed': 'the cover could not be decoded',
  'empty-image': 'every sampled pixel was transparent',
  rejected: 'the sampled colour was too dull to use',
};

export function tintReasonWords(reason: TintReason): string {
  return REASON_WORDS[reason] ?? reason;
}
