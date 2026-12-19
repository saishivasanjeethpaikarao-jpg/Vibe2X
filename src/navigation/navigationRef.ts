import { createNavigationContainerRef } from '@react-navigation/native';

/** Artist pages open from the player, a track row or the credits card. */
export type ArtistRouteParams = { artistId?: string; name: string; imageUrl?: string };

export const navigationRef = createNavigationContainerRef();

/**
 * Navigation for components that are not screens themselves -- a track row's
 * artist line, for one. Returns false when the container is not mounted yet,
 * so a caller never has to guess whether it can navigate.
 */
export function openArtist(params: ArtistRouteParams): boolean {
  if (!navigationRef.isReady()) return false;
  (navigationRef.navigate as (name: string, params: object) => void)('Artist', params);
  return true;
}
