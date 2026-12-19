/**
 * What to say when a language tile cannot play.
 *
 * The tile used to answer a failure with a passing snackbar, which says
 * nothing about why and gives nothing to do next. A failed tap now says what
 * happened, offers a retry, and admits when the retry also failed instead of
 * repeating the same line.
 */
export type LanguageNotice = {
  language: string;
  kind: 'failed' | 'empty';
  /** 1 for the first try, higher after each retry. */
  attempts: number;
};

export function languageNoticeText(notice: LanguageNotice): string {
  if (notice.kind === 'empty') {
    return `Nothing came back for ${notice.language} just now. Try again, or browse all songs.`;
  }
  if (notice.attempts > 1) {
    return `Still failing for ${notice.language}. That is the connection or the music source, not your tap.`;
  }
  return `${notice.language} could not be loaded. Check the connection and try again.`;
}
