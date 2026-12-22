/**
 * Whether the app is in front of him.
 *
 * Set from react-native's AppState by the player hook, and read by anything
 * that would otherwise sleep. React Native's timers are driven by a frame
 * callback that stops when the app is not visible, so a `setTimeout` in the
 * background does not run late: it does not run at all until he opens the app.
 * Anything that must keep working while a song plays in the background has to
 * avoid waiting on one.
 *
 * Kept here rather than read from react-native directly so the playback code
 * and the http client stay testable without a native runtime.
 */
let backgrounded = false;

export function setAppInBackground(value: boolean): void {
  backgrounded = value;
}

export function isAppInBackground(): boolean {
  return backgrounded;
}
