/**
 * A format badge only when the app can actually name the format.
 *
 * The resolved stream carries a mime type and sometimes a bitrate; when it
 * carries neither, there is nothing honest to show and the pill stays off.
 */
export function formatLabel(mimeType?: string | null, bitrate?: number | null): string | null {
  if (!mimeType) return null;
  const mime = mimeType.toLowerCase();
  const codec = mime.includes('opus') ? 'OPUS'
    : mime.includes('mp4') || mime.includes('aac') ? 'AAC'
      : mime.includes('webm') ? 'WEBM'
        : mime.includes('mpeg') ? 'MP3'
          : mime.includes('flac') ? 'FLAC'
            : mime.includes('wav') ? 'WAV'
              : null;
  if (!codec) return null;
  const kbps = bitrate && Number.isFinite(bitrate) ? Math.round(bitrate / 1000) : null;
  return kbps && kbps > 0 ? `${codec} ${kbps}` : codec;
}
