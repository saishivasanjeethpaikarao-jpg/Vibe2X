/**
 * When a resolved stream URL may still be handed to the player.
 *
 * Two things invalidate a URL that has not expired:
 *
 *  - Its age. A URL resolved ahead of time can be minutes old by the time the
 *    song it belongs to comes up, and nothing about the connection it was
 *    requested on is guaranteed to still hold.
 *  - The network. Stream URLs are bound to the address that requested them, so
 *    one resolved on Wi-Fi and played on mobile data is refused even though it
 *    has not expired. That is a real, reproduced failure: the song 403s and the
 *    player has to throw the link away and ask again.
 *
 * Kept separate from the resolver so the rule has one definition and can be
 * tested without a network, a native module or a player.
 */

/** How long a resolved URL is trusted, in milliseconds. */
export const PRELOAD_FRESH_MS = 60_000;

export type StreamFreshness = 'fresh' | 'too-old' | 'other-network' | 'unknown';

export type StreamStamp = {
  /** When the source produced the URL. */
  fetchedAt: number;
  /** The network identity at resolve time, or null when it was unknown. */
  network: string | null;
};

/**
 * `fresh` means the URL may be played. Everything else means resolve again.
 *
 * An unknown identity on either side is not a mismatch: the app cannot read the
 * network on every platform, and refusing to play a URL because the identity is
 * missing would re-resolve on every song forever.
 */
export function streamFreshness(
  stamp: StreamStamp | null | undefined,
  now: number = Date.now(),
  network: string | null = null
): StreamFreshness {
  if (!stamp) return 'unknown';
  if (now - stamp.fetchedAt > PRELOAD_FRESH_MS) return 'too-old';
  if (stamp.network !== null && network !== null && stamp.network !== network) return 'other-network';
  return 'fresh';
}
