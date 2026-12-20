import { readJson, writeJson } from '../core/storage';

/** The last playback problem, in a form he can screenshot. */
export type PlaybackProblem = {
  phase: 'load' | 'native' | 'complete';
  kind: string;
  detail: string | null;
  at: number;
};

const KEY = 'vibe2x:playback:last-problem';

export function recordPlaybackProblem(problem: PlaybackProblem): void {
  void writeJson(KEY, problem);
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
