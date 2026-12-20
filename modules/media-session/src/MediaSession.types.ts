/** What the card shows, in the words the system needs. */
export type MediaCardState = {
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
