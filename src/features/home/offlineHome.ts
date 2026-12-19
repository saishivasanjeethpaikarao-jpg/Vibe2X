/**
 * What Home should show when there is no usable connection.
 *
 * Two different things lead here: offline mode, which he turned on himself,
 * and a phone that is genuinely offline. Both mean the same thing to him --
 * only downloaded songs will play -- so both show the downloads, never a
 * shelf of songs that would fail on tap.
 */
export type OfflineHomeState = 'online' | 'downloads' | 'empty';

export function offlineHomeState(input: {
  offlineMode: boolean;
  networkOffline: boolean;
  downloadedCount: number;
}): OfflineHomeState {
  const offline = input.offlineMode || input.networkOffline;
  if (!offline) return 'online';
  return input.downloadedCount > 0 ? 'downloads' : 'empty';
}

/** The one action offered when there is nothing to play. */
export type OfflineHomeAction = 'turnOffOfflineMode' | 'retry';

export function offlineHomeAction(input: { offlineMode: boolean }): OfflineHomeAction {
  // Offline mode is a switch he can flip back; a dropped connection is not.
  return input.offlineMode ? 'turnOffOfflineMode' : 'retry';
}
