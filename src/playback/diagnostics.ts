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
