import { readJson, writeJson } from '../core/storage';

/**
 * What the last automatic queue fill managed to do, and which source let it
 * down. A fill that quietly comes up short is how a queue ends up four deep,
 * so every fill records its own result and Settings can show it.
 */
export type FillSourceState = 'ok' | 'empty' | 'failed';

export type QueueFillReport = {
  at: number;
  requested: number;
  added: number;
  /** Provider discovery: related tracks and artist search. */
  catalogue: FillSourceState;
  /** His play history, read from the local database. */
  history: FillSourceState;
  /** Liked songs and library. */
  library: FillSourceState;
  detail: string | null;
};

const KEY = 'vibe2x:queue:last-fill';

export function recordQueueFill(report: QueueFillReport): void {
  void writeJson(KEY, report);
}

export function readQueueFill(): Promise<QueueFillReport | null> {
  return readJson<QueueFillReport | null>(KEY, null);
}

/**
 * The sentence shown in the queue when a fill could not reach its target.
 * Null when the fill did its job, so a normal short queue stays quiet.
 */
export function fillNotice(report: QueueFillReport): string | null {
  if (report.added > 0) return null;
  const failed = [
    report.catalogue === 'failed' ? 'the catalogue' : null,
    report.history === 'failed' ? 'your listening history' : null,
    report.library === 'failed' ? 'your library' : null,
  ].filter(Boolean);
  if (!failed.length) return 'Nothing left to add that fits this song.';
  return `Smart Continue could not read ${failed.join(' or ')} just now.`;
}
