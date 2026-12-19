/**
 * A playlist's name, always a string.
 *
 * His library held a playlist with 41 tracks and a cover but no name at all,
 * and every read of `playlist.name` was one step from throwing on it. A name is
 * decoration; it must never decide whether a screen opens.
 */
export function playlistName(playlist: { name?: unknown } | null | undefined): string {
  const raw = playlist?.name;
  if (typeof raw !== 'string') return 'Playlist';
  const trimmed = raw.trim();
  return trimmed.length ? trimmed : 'Playlist';
}

/**
 * The character a coverless playlist shows.
 *
 * A name is empty only when it is empty or whitespace. "❤️" is a name he chose,
 * so it stays whole: the first *character*, not the first UTF-16 unit, which
 * would cut a surrogate pair or drop a variation selector and leave a broken
 * glyph on the cover.
 */
export function playlistInitial(playlist: { name?: unknown } | null | undefined): string {
  const name = playlistName(playlist);
  const first = firstCharacter(name);
  return first.toUpperCase() || 'P';
}

type Segmenter = { segment: (text: string) => Iterable<{ segment: string }> };
type SegmenterCtor = new (locale?: string, options?: { granularity: 'grapheme' }) => Segmenter;

const segmenter: Segmenter | null = (() => {
  const ctor = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  return ctor ? new ctor(undefined, { granularity: 'grapheme' }) : null;
})();

/** One character as a reader sees it, not one UTF-16 unit. */
function firstCharacter(text: string): string {
  if (segmenter) {
    for (const part of segmenter.segment(text)) return part.segment;
    return '';
  }
  // Hermes has no Segmenter: take the first code point and keep a variation
  // selector, which is what makes "❤️" one heart rather than a heart and a
  // stray mark.
  const point = Array.from(text)[0] ?? '';
  const variation = text.slice(point.length).match(/^[\uFE0E\uFE0F]/);
  return point + (variation ? variation[0] : '');
}
