/**
 * The song menu, modelled separately from the sheet that draws it.
 *
 * Every item is only present when it can actually do something: there is no
 * "Remove from this playlist" on a song that is not in one, and no "Go to
 * album" when the album has nothing to open. A menu row that does nothing is
 * worse than a missing one, because it teaches him not to trust the menu.
 *
 * Items we cannot honestly back are left out entirely rather than shown grey:
 * song radio and song credits need data this app does not have, and the
 * Premium-only entries are not ours to offer.
 */
export type TrackMenuId =
  | 'share'
  | 'toggleTaste'
  | 'addToPlaylist'
  | 'removeFromPlaylist'
  | 'addToQueue'
  | 'goToQueue'
  | 'goToAlbum'
  | 'goToArtist';

export type TrackMenuContext = {
  /** The row is being shown inside a playlist that can drop it. */
  inPlaylist: boolean;
  /** There is something in the queue to open. */
  hasQueue: boolean;
  /** The album has tracks we can show. */
  canOpenAlbum: boolean;
  /** This track is already kept out of the taste profile. */
  excludedFromTaste: boolean;
};

export type TrackMenuItem = { id: TrackMenuId; label: string };

export function trackMenuItems(context: TrackMenuContext): TrackMenuItem[] {
  const items: TrackMenuItem[] = [{ id: 'share', label: 'Share' }, { id: 'addToPlaylist', label: 'Add to playlist' }];
  if (context.inPlaylist) items.push({ id: 'removeFromPlaylist', label: 'Remove from this playlist' });
  items.push({ id: 'addToQueue', label: 'Add to queue' });
  if (context.hasQueue) items.push({ id: 'goToQueue', label: 'Go to queue' });
  if (context.canOpenAlbum) items.push({ id: 'goToAlbum', label: 'Go to album' });
  items.push({ id: 'goToArtist', label: 'Go to artist' });
  // The same row undoes it, so the label has to say which way it will go.
  items.push({
    id: 'toggleTaste',
    label: context.excludedFromTaste ? 'Include in your taste profile' : 'Exclude from your taste profile',
  });
  return items;
}
