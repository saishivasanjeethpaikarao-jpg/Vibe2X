import { SpotifyAccount } from './spotifyLibrary';

export type ImportGateState = 'unconfigured' | 'connecting' | 'not-premium' | 'ready';

export type ImportGate = {
  state: ImportGateState;
  title: string;
  detail: string;
  /** True when the CSV export route is the honest thing to offer. */
  offerExportFallback: boolean;
};

/**
 * What the import screen is allowed to say.
 *
 * With no client ID nothing can work, so the screen names the exact missing
 * setting instead of failing at the first request. With a client ID but a
 * Spotify account that is not Premium, the screen says so and points at the
 * export route, because Spotify's own documentation requires Premium for the
 * app owner on the Personal tier.
 */
export function importGate(configured: boolean, account: SpotifyAccount | null): ImportGate {
  if (!configured) {
    return {
      state: 'unconfigured',
      title: 'Spotify import is not set up in this build',
      detail:
        'It needs a Spotify client ID set in the build environment. Until then the export route above is the way in, and it needs nothing from us.',
      offerExportFallback: true,
    };
  }
  if (!account) {
    return {
      state: 'connecting',
      title: 'Connect Spotify',
      detail:
        'Sign in once and Vibe2X reads your saved songs, albums and playlists. The sign-in happens on your phone; no password is stored.',
      offerExportFallback: true,
    };
  }
  if (account.product !== 'premium') {
    return {
      state: 'not-premium',
      title: 'Spotify import needs Premium on the connected account',
      detail:
        'Spotify requires a Premium account for the app owner on a personal developer app. Export a playlist to a file below and import that instead.',
      offerExportFallback: true,
    };
  }
  return {
    state: 'ready',
    title: `Connected as ${account.displayName}`,
    detail: 'Ready to read your saved songs, albums and playlists.',
    offerExportFallback: true,
  };
}
