import { readJson, writeJson } from '../core/storage';

/**
 * Why the last save for offline failed, in the terms that tell two very
 * different failures apart: a policy refusal (Wi-Fi only, no storage) never
 * touches the network, while a transfer failure has a status code and says
 * whether the resolver's headers were attached. The toast is one line; this is
 * the record behind it, and Settings shows it.
 */
export type SaveStage = 'policy' | 'resolve' | 'transfer' | 'verify' | 'metadata';

export type SaveAttempt = {
  at: number;
  trackId: string;
  title: string;
  stage: SaveStage;
  /** Plain words, as shown on screen. */
  message: string;
  httpStatus: number | null;
  headersAttached: boolean;
  urlHost: string | null;
  /** Transports tried for the bytes, in order. */
  routesTried: string[];
  /** Which stream source produced the URL, when it is known. */
  resolvedBy: string | null;
  wifiOnly: boolean;
  onWifi: boolean | null;
};

const KEY = 'vibe2x:offline:last-save-error';

export function recordSaveFailure(attempt: SaveAttempt): void {
  void writeJson(KEY, attempt);
}

export function clearSaveFailure(): void {
  void writeJson(KEY, null);
}

export function readSaveFailure(): Promise<SaveAttempt | null> {
  return readJson<SaveAttempt | null>(KEY, null);
}

const STAGE_WORDS: Record<SaveStage, string> = {
  policy: 'before any transfer',
  resolve: 'resolving the stream',
  transfer: 'downloading the file',
  verify: 'checking the downloaded file',
  metadata: 'saving the download record',
};

/** The one line Settings shows, and the same words the toast uses. */
export function saveFailureLine(attempt: SaveAttempt): string {
  const status = attempt.httpStatus ? `HTTP ${attempt.httpStatus}` : 'no status';
  const headers = attempt.headersAttached ? 'headers attached' : 'no headers';
  const routes = attempt.routesTried.length ? attempt.routesTried.join(' then ') : 'no route tried';
  return `${STAGE_WORDS[attempt.stage]}: ${attempt.message} · ${status} · ${headers} · ${routes}`;
}

/** A save failure that already knows which stage it belongs to. */
export class SaveError extends Error {
  constructor(
    readonly stage: SaveStage,
    message: string,
    readonly httpStatus: number | null = null,
    readonly headersAttached = false,
    readonly urlHost: string | null = null,
  ) {
    super(message);
    this.name = 'SaveError';
  }
}
