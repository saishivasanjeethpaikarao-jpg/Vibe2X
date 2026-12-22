import { readJson, writeJson } from '../core/storage';

/** The last playback problem, in a form he can screenshot. */
export type PlaybackProblem = {
  phase: 'load' | 'native' | 'complete';
  kind: string;
  detail: string | null;
  at: number;
};

const KEY = 'vibe2x:playback:last-problem';

/** The newest problem's time, readable without a disk read. */
let lastProblemAt: number | null = null;

export function recordPlaybackProblem(problem: PlaybackProblem): void {
  lastProblemAt = problem.at;
  void writeJson(KEY, problem);
}

/** When the last problem was recorded, or null if none has been. */
export function lastPlaybackProblemAt(): number | null {
  return lastProblemAt;
}

export function readPlaybackProblem(): Promise<PlaybackProblem | null> {
  return readJson<PlaybackProblem | null>(KEY, null);
}

/**
 * The last transport press, with the two facts that disagree when pause looks
 * dead: what the UI believed, and what the engine was actually doing.
 *
 * A press that turns into a play press leaves no trace anywhere else, so this
 * is the one line that can tell the two candidates apart on his phone.
 */
export type TransportPress = {
  at: number;
  /** What the press was decided as. */
  decided: 'pause' | 'play' | 'load' | 'ignored';
  /** The React state the button was drawn from. */
  uiPlaying: boolean;
  /** The engine's own last word. */
  enginePlaying: boolean;
  /** Whether a load was in flight when he pressed. */
  transitioning: boolean;
  source: 'app' | 'card';
};

const TRANSPORT_KEY = 'vibe2x:playback:last-transport-press';

export function recordTransportPress(press: TransportPress): void {
  void writeJson(TRANSPORT_KEY, press);
}

export function readTransportPress(): Promise<TransportPress | null> {
  return readJson<TransportPress | null>(TRANSPORT_KEY, null);
}


/**
 * The last end of song, in the form that answers the one question nobody can
 * answer from a desk: what happens when a song ends while the app is not in
 * front of him.
 *
 * Three different failures look identical from the outside: the end never
 * reaches the app, the app decides not to advance, or it advances and the next
 * song never starts. This record tells them apart.
 */
export type EndOfSong = {
  at: number;
  /** Where the app was when the song ended. */
  appState: 'active' | 'background' | 'inactive' | 'unknown';
  /** Whether the engine reported the end of the song at all. */
  fired: boolean;
  /** The song that ended. */
  trackId: string | null;
  /** What the queue chose next, or null when it chose nothing. */
  nextTrackId: string | null;
  /** Why it chose nothing, in words. */
  nextReason: string | null;
  /** Whether the next song's stream resolved. */
  resolved: boolean;
  /** The resolve failure, when there was one. */
  resolveError: string | null;
  /** Whether audio started after the end. Null while unknown. */
  started: boolean | null;
  /** The last playback problem recorded during this run. */
  problemAt: number | null;
};

const END_KEY = 'vibe2x:playback:last-end-of-song';

/**
 * The run being written, kept in memory so every step can add to the same
 * record without reading it back from disk.
 */
let activeRun: EndOfSong | null = null;

/** How long after an end a note still belongs to that end. */
const RUN_WINDOW_MS = 120_000;

export function beginEndOfSong(run: EndOfSong): void {
  activeRun = run;
  void writeJson(END_KEY, run);
}

/** Add to the run in progress. Anything older than two minutes is ignored. */
export function noteEndOfSong(patch: Partial<EndOfSong>): void {
  if (!activeRun || Date.now() - activeRun.at > RUN_WINDOW_MS) return;
  activeRun = { ...activeRun, ...patch };
  void writeJson(END_KEY, activeRun);
}

export function readEndOfSong(): Promise<EndOfSong | null> {
  return readJson<EndOfSong | null>(END_KEY, null);
}

/**
 * One row's worth of words for the settings card.
 *
 * Pure, so what he reads is decided in one place and can be tested.
 */
export function endOfSongSummary(run: EndOfSong | null): { value: string; detail: string } {
  if (!run) return { value: 'Nothing recorded yet.', detail: '' };
  const where =
    run.appState === 'background'
      ? 'with the app in the background'
      : run.appState === 'inactive'
        ? 'while the app was leaving the screen'
        : run.appState === 'active'
          ? 'with the app open'
          : 'with the app state unknown';
  const outcome = run.started === true
    ? 'The next song started'
    : run.nextTrackId
      ? 'A next song was chosen but never started'
      : 'Nothing was chosen after the song ended';
  const next = run.nextTrackId ? `next ${run.nextTrackId}` : 'next none';
  const reason = run.nextReason ? ` (${run.nextReason})` : '';
  const stream = run.resolved
    ? 'stream resolved'
    : run.resolveError
      ? `stream failed: ${run.resolveError}`
      : 'stream not resolved';
  const audio = run.started === null ? 'audio unknown' : run.started ? 'audio started' : 'audio never started';
  const problem = run.problemAt ? `problem ${new Date(run.problemAt).toLocaleTimeString()}` : 'no problem recorded';
  return { value: `${outcome}, ${where}`, detail: `${next}${reason} · ${stream} · ${audio} · ${problem}` };
}
