import { localArtworkUri } from './lockScreenArtwork';

/**
 * The cover the card can actually load, resolved once per URL.
 *
 * The card is drawn by Android, and it fetches artwork itself. A remote https
 * URL often never arrives there, which is what leaves the card showing the app
 * icon; a file in the app's own cache always loads. This is the same cover the
 * lock screen already uses, and this wrapper exists so a player that publishes
 * once a second does not start a download once a second.
 */
const inFlight = new Map<string, Promise<string | undefined>>();

export function cardArtworkUri(remoteUrl: string | null | undefined): Promise<string | undefined> {
  const url = (remoteUrl ?? '').trim();
  if (!url) return Promise.resolve(undefined);

  const cached = inFlight.get(url);
  if (cached) return cached;

  // A session can play hundreds of songs; the map only needs to remember the
  // recent ones, and the file itself is the real cache.
  if (inFlight.size > 200) inFlight.clear();

  const pending = localArtworkUri(url).catch(() => undefined);
  inFlight.set(url, pending);
  return pending;
}
