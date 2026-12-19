import { Track } from '../../core/types';

/**
 * A language tile shows the cover of the song its tap will actually play.
 *
 * A glyph tile says nothing true and reads as unfinished. A cover of the song
 * about to play is honest by construction, and it self-corrects once there is
 * history because the tile follows what is played most.
 *
 * When that cover cannot be fetched, offline or with the source down, the tile
 * becomes typographic: the language written in its own script on the surface
 * colour. That still reads as designed, and it is still true.
 */
export type LanguageTile = {
  name: string;
  /** The cover of the track the tap plays, when one could be fetched. */
  artworkUri?: string;
  /** The language written in its own script, for the typographic tile. */
  script: string;
  /** What the tap does. Never a count of plays. */
  subtitle: string;
};

/** Names as they are written in the language itself. */
const SCRIPTS: Record<string, string> = {
  telugu: 'తెలుగు',
  tamil: 'தமிழ்',
  hindi: 'हिन्दी',
  kannada: 'ಕನ್ನಡ',
  malayalam: 'മലയാളം',
  marathi: 'मराठी',
  bengali: 'বাংলা',
  punjabi: 'ਪੰਜਾਬੀ',
  gujarati: 'ગુજરાતી',
  urdu: 'اردو',
  english: 'English',
};

export function scriptFor(language: string): string {
  return SCRIPTS[language.trim().toLowerCase()] ?? language.trim();
}

export function languageTile(name: string, cover?: Track, mostPlayedUri?: string): LanguageTile {
  return {
    name,
    // What the tap plays wins; the most-played cover is the stand-in until the
    // first search for this language answers.
    artworkUri: cover?.albumImageUrl || mostPlayedUri || undefined,
    script: scriptFor(name),
    subtitle: `Plays ${name} songs`,
  };
}
