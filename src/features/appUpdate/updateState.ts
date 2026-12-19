/**
 * The update sheet as a state machine.
 *
 * The sheet used to decide what to say from a boolean or two, which is how it
 * ended up offering Install after an install had already happened. Every phase
 * below owns its own words and its own action, and a phase with no applicable
 * action returns none, so the sheet can never show a button that does nothing
 * for the state it is in.
 */
export type UpdatePhase =
  | 'not-checked'
  | 'checking'
  | 'up-to-date'
  | 'update-available'
  | 'downloading'
  | 'ready-to-install'
  | 'installing'
  | 'done'
  | 'failed';

export type UpdateActionId = 'check' | 'install' | 'retry' | 'dismiss' | 'skip' | 'close';

export type UpdateAction = {
  id: UpdateActionId;
  label: string;
  /** The one filled button for this phase, if any. */
  primary: boolean;
};

export type UpdateView = {
  phase: UpdatePhase;
  eyebrow: string | null;
  title: string;
  body: string;
  actions: UpdateAction[];
  /** Notes only belong to a build that is actually being offered. */
  showNotes: boolean;
  /** 0..1 while downloading, null when there is nothing to measure. */
  progress: number | null;
  busy: boolean;
};

export type UpdateViewInput = {
  phase: UpdatePhase;
  version: string;
  currentVersion: string;
  currentBuild?: number;
  targetBuild?: number;
  progress?: number | null;
  reason?: string;
};

/**
 * How to name the running build in a sentence.
 *
 * Every build here shares the version name, so the build number is the only
 * thing that tells 26 from 27. When it cannot be read, say so: quietly falling
 * back to the version name is what let the build-number bug hide in the first
 * place.
 */
export function describeCurrentBuild(build: { version: string; buildNumber?: number }): string {
  return typeof build.buildNumber === 'number'
    ? `build ${build.buildNumber} (version ${build.version})`
    : `version ${build.version}, build number unavailable`;
}

/** The same naming, short enough for a button. */
export function buildLabel(buildNumber: number | undefined): string {
  return typeof buildNumber === 'number' ? `build ${buildNumber}` : 'build number unavailable';
}

/** A failure says what failed, in words that do not blame the user. */
function failureBody(reason: string | undefined): string {
  if (!reason) return 'The update could not be started. Try again.';
  return reason;
}

export function updateView(input: UpdateViewInput): UpdateView {
  const { phase, version, currentVersion, currentBuild, targetBuild, progress, reason } = input;
  const buildLine = typeof currentBuild === 'number'
    ? `Build ${currentBuild}`
    : `Build number unavailable (version ${currentVersion})`;

  switch (phase) {
    case 'not-checked':
      return { phase, eyebrow: null, title: 'Updates', body: 'Check for a newer build of Vibe2X.', actions: [{ id: 'check', label: 'Check for updates', primary: true }], showNotes: false, progress: null, busy: false };
    case 'checking':
      return { phase, eyebrow: 'CHECKING', title: 'Looking for a newer build', body: 'This takes a moment.', actions: [], showNotes: false, progress: null, busy: true };
    case 'up-to-date':
      return { phase, eyebrow: 'UP TO DATE', title: `You are on the latest build`, body: `${buildLine}. Nothing to install.`, actions: [{ id: 'close', label: 'Done', primary: true }], showNotes: false, progress: null, busy: false };
    case 'update-available':
      return {
        phase,
        eyebrow: 'UPDATE AVAILABLE',
        title: `Version ${version}`,
        body: typeof targetBuild === 'number' ? `Build ${targetBuild}, from ${buildLine}.` : `From ${buildLine}.`,
        actions: [
          { id: 'install', label: 'Download and install', primary: true },
          { id: 'dismiss', label: 'Not now', primary: false },
          { id: 'skip', label: 'Skip this build', primary: false },
        ],
        showNotes: true,
        progress: null,
        busy: false,
      };
    case 'downloading':
      return { phase, eyebrow: 'DOWNLOADING', title: `Version ${version}`, body: 'Downloading the build. Keep the app open.', actions: [], showNotes: false, progress: progress ?? null, busy: true };
    case 'ready-to-install':
      return {
        phase,
        eyebrow: 'READY',
        title: `Version ${version} is downloaded`,
        body: 'Android asks for one confirmation to install it.',
        actions: [
          { id: 'install', label: 'Open the installer', primary: true },
          { id: 'close', label: 'Later', primary: false },
        ],
        showNotes: false,
        progress: null,
        busy: false,
      };
    case 'installing':
      return { phase, eyebrow: 'INSTALLING', title: 'Finishing the install', body: 'Android is installing the build. The app will restart.', actions: [], showNotes: false, progress: null, busy: true };
    case 'done':
      return { phase, eyebrow: 'COMPLETED', title: 'Update installed', body: `${buildLine} is up to date.`, actions: [{ id: 'close', label: 'Done', primary: true }], showNotes: false, progress: null, busy: false };
    case 'failed':
      return { phase, eyebrow: 'NOT INSTALLED', title: 'The update did not finish', body: failureBody(reason), actions: [{ id: 'retry', label: 'Try again', primary: true }, { id: 'close', label: 'Not now', primary: false }], showNotes: false, progress: null, busy: false };
  }
}

/**
 * What to show after a check. An unknown current build number never makes a
 * build look newer than it is: if the names match and we cannot read our own
 * build number, this build is the one that is running.
 */
export function phaseAfterCheck(result: { status: 'disabled' | 'current' | 'available' | 'invalid'; reason?: string }): UpdatePhase {
  switch (result.status) {
    case 'available': return 'update-available';
    case 'current': return 'up-to-date';
    case 'invalid': return 'failed';
    case 'disabled': return 'up-to-date';
  }
}
