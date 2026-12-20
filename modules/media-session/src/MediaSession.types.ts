/** What the card shows, in the words the system needs. */
export type MediaCardState = {
  /**
   * Which song this is. The card identifies an item by this, so a new song
   * must bring a new value or the session keeps drawing the old one.
   */
  mediaId: string;
  title: string;
  artist: string;
  album: string;
  artworkUri: string | null;
  playing: boolean;
  positionMs: number;
  durationMs: number;
  hasNext: boolean;
  hasPrevious: boolean;
};

/** What the card is actually showing, as reported by the module. */
export type MediaCardNativeState = {
  running: boolean;
  playing: boolean;
  positionMs: number;
  hasSession: boolean;
};
