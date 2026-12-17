/**
 * Reads cover art that is already inside an audio file, using only JavaScript.
 *
 * Nothing here decodes or plays audio. Each parser walks the container's own
 * header structures and stops at the picture payload, returning where that
 * picture sits in the file. The caller then reads exactly those bytes once and
 * writes them beside the imported audio, so a 40 MB track never gets loaded
 * into memory to find a 200 KB cover.
 *
 * Supported: ID3v2.2 PIC and ID3v2.3/2.4 APIC frames (mp3, and any file that
 * starts with an ID3 tag), the MP4/M4A `covr` atom, and the FLAC PICTURE
 * metadata block. Anything else, and any file whose structures do not add up,
 * reports no artwork so the UI keeps its honest music-note placeholder.
 */

export type ByteReader = {
  size: number;
  /** Reads up to `length` bytes at `offset`. Short reads mean end of file. */
  read(offset: number, length: number): Promise<Uint8Array>;
};

export type ArtworkRange = {
  /** Byte offset of the image payload inside the audio file. */
  offset: number;
  length: number;
  mimeType: string;
  extension: 'jpg' | 'png' | 'gif' | 'webp' | 'bmp';
};

export type AudioContainer = 'id3' | 'mp4' | 'flac';

/** ID3 tags with covers are usually well under this; a bigger one is a bad read. */
const MAX_ID3_TAG_BYTES = 8 * 1024 * 1024;

export function memoryReader(bytes: Uint8Array): ByteReader {
  return {
    size: bytes.length,
    async read(offset: number, length: number): Promise<Uint8Array> {
      const start = Math.max(0, Math.min(offset, bytes.length));
      return bytes.subarray(start, Math.max(start, Math.min(bytes.length, start + length)));
    },
  };
}

export function base64ToBytes(input: string): Uint8Array {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = input.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const character of clean) {
    const value = alphabet.indexOf(character);
    if (value < 0) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (buffer >> bits) & 0xff;
    }
  }
  return out.subarray(0, index);
}

export function containerFromName(name: string): AudioContainer | null {
  const extension = name.split('.').pop()?.toLowerCase() ?? '';
  if (extension === 'mp3' || extension === 'aiff' || extension === 'aif') return 'id3';
  if (['m4a', 'm4b', 'mp4', 'aac', 'alac'].includes(extension)) return 'mp4';
  if (extension === 'flac') return 'flac';
  return null;
}

const u32 = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;

const u24 = (bytes: Uint8Array, at: number): number =>
  (bytes[at] << 16) | (bytes[at + 1] << 8) | bytes[at + 2];

/** ID3 sizes are 28-bit values, 7 bits per byte. */
const syncsafe = (bytes: Uint8Array, at: number): number =>
  ((bytes[at] & 0x7f) << 21) | ((bytes[at + 1] & 0x7f) << 14) | ((bytes[at + 2] & 0x7f) << 7) | (bytes[at + 3] & 0x7f);

const ascii = (bytes: Uint8Array, at: number, length: number): string => {
  let out = '';
  for (let index = 0; index < length; index += 1) out += String.fromCharCode(bytes[at + index]);
  return out;
};

function sniffMime(bytes: Uint8Array, at: number): { mimeType: string; extension: ArtworkRange['extension'] } {
  if (bytes[at] === 0xff && bytes[at + 1] === 0xd8 && bytes[at + 2] === 0xff) return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (bytes[at] === 0x89 && bytes[at + 1] === 0x50 && bytes[at + 2] === 0x4e && bytes[at + 3] === 0x47) return { mimeType: 'image/png', extension: 'png' };
  if (ascii(bytes, at, 4) === 'GIF8') return { mimeType: 'image/gif', extension: 'gif' };
  if (ascii(bytes, at, 4) === 'RIFF' && ascii(bytes, at + 8, 4) === 'WEBP') return { mimeType: 'image/webp', extension: 'webp' };
  if (bytes[at] === 0x42 && bytes[at + 1] === 0x4d) return { mimeType: 'image/bmp', extension: 'bmp' };
  return { mimeType: 'image/jpeg', extension: 'jpg' };
}

function mimeFromLabel(label: string): { mimeType: string; extension: ArtworkRange['extension'] } | null {
  const normalised = label.trim().toLowerCase().split(';')[0];
  if (normalised === 'jpg') return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (normalised === 'png') return { mimeType: 'image/png', extension: 'png' };
  if (normalised === 'image/jpeg' || normalised === 'image/jpg') return { mimeType: 'image/jpeg', extension: 'jpg' };
  if (normalised === 'image/png') return { mimeType: 'image/png', extension: 'png' };
  if (normalised === 'image/gif') return { mimeType: 'image/gif', extension: 'gif' };
  if (normalised === 'image/webp') return { mimeType: 'image/webp', extension: 'webp' };
  if (normalised === 'image/bmp') return { mimeType: 'image/bmp', extension: 'bmp' };
  return null;
}

/** APIC/PIC body: encoding, mime, picture type, description, then the image. */
function pictureFromFrame(
  frame: Uint8Array,
  frameStart: number,
  frameLength: number,
  absoluteFrameStart: number,
  shortMime = false,
): ArtworkRange | null {
  if (frameLength <= 4) return null;
  const encoding = frame[frameStart];
  let cursor = frameStart + 1;

  let label = '';
  const limit = frameStart + frameLength;
  if (shortMime) {
    // ID3v2.2 PIC stores a three-character code ("JPG", "PNG") and no terminator.
    if (cursor + 3 > limit) return null;
    label = ascii(frame, cursor, 3);
    cursor += 3;
  } else {
    while (cursor < limit && frame[cursor] !== 0) {
      label += String.fromCharCode(frame[cursor]);
      cursor += 1;
    }
    if (cursor >= limit) return null;
    cursor += 1; // mime terminator
  }

  cursor += 1; // picture type byte
  if (cursor >= limit) return null;

  // Description is terminated by one zero byte for single-byte encodings and
  // by two for UTF-16.
  if (encoding === 1 || encoding === 2) {
    while (cursor + 1 < limit && !(frame[cursor] === 0 && frame[cursor + 1] === 0)) cursor += 2;
    cursor += 2;
  } else {
    while (cursor < limit && frame[cursor] !== 0) cursor += 1;
    cursor += 1;
  }
  if (cursor >= limit) return null;

  const payloadLength = limit - cursor;
  if (payloadLength < 4) return null;
  const sniffed = sniffMime(frame, cursor);
  const declared = mimeFromLabel(label);
  return {
    offset: absoluteFrameStart + (cursor - frameStart),
    length: payloadLength,
    mimeType: declared?.mimeType ?? sniffed.mimeType,
    extension: sniffed.extension,
  };
}

async function id3Artwork(reader: ByteReader): Promise<ArtworkRange | null> {
  const header = await reader.read(0, 10);
  if (header.length < 10 || ascii(header, 0, 3) !== 'ID3') return null;
  const major = header[3];
  const flags = header[5];
  if (major < 2 || major > 4) return null;
  // Whole-tag unsynchronisation re-escapes bytes; no current encoder writes it
  // for a cover, so report nothing rather than misread offsets.
  if (flags & 0x80) return null;
  const tagLength = syncsafe(header, 6);
  if (tagLength <= 0 || tagLength > MAX_ID3_TAG_BYTES) return null;

  const body = await reader.read(10, tagLength);
  if (body.length < 6) return null;

  let cursor = 0;
  if (flags & 0x40) {
    // Extended header is not a frame; skip it by its own size field.
    cursor = major === 4 ? syncsafe(body, 0) : u32(body, 0) + 4;
  }

  const frameHeaderLength = major === 2 ? 6 : 10;
  while (cursor + frameHeaderLength <= body.length) {
    const id = ascii(body, cursor, major === 2 ? 3 : 4);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = major === 2 ? u24(body, cursor + 3) : major === 4 ? syncsafe(body, cursor + 4) : u32(body, cursor + 4);
    if (size <= 0 || cursor + frameHeaderLength + size > body.length) break;
    if (id === 'APIC' || id === 'PIC') {
      return pictureFromFrame(body, cursor + frameHeaderLength, size, 10 + cursor + frameHeaderLength, id === 'PIC');
    }
    cursor += frameHeaderLength + size;
  }
  return null;
}

type Atom = { type: string; headerStart: number; dataStart: number; end: number };

async function readAtom(reader: ByteReader, offset: number, limit: number): Promise<Atom | null> {
  if (offset + 8 > limit) return null;
  const header = await reader.read(offset, 16);
  if (header.length < 8) return null;
  let size = u32(header, 0);
  // Atom types are usually ASCII, but iTunes metadata keys such as "©too"
  // carry a high byte, so the only thing to reject is padding.
  const type = ascii(header, 4, 4);
  if (type.includes('\u0000')) return null;
  let headerLength = 8;
  if (size === 1) {
    if (header.length < 16) return null;
    const high = u32(header, 8);
    const low = u32(header, 12);
    size = high * 2 ** 32 + low;
    headerLength = 16;
  } else if (size === 0) {
    size = limit - offset;
  }
  if (size < headerLength || offset + size > limit) return null;
  return { type, headerStart: offset, dataStart: offset + headerLength, end: offset + size };
}

/** `meta` carries four bytes of version and flags before its children. */
const childStart = (atom: Atom): number => (atom.type === 'meta' ? atom.dataStart + 4 : atom.dataStart);

async function findPath(reader: ByteReader, offset: number, limit: number, path: string[]): Promise<Atom | null> {
  let cursor = offset;
  while (cursor + 8 <= limit) {
    const atom = await readAtom(reader, cursor, limit);
    if (!atom) return null;
    if (atom.type === path[0]) {
      if (path.length === 1) return atom;
      const nested = await findPath(reader, childStart(atom), atom.end, path.slice(1));
      if (nested) return nested;
    }
    cursor = atom.end;
  }
  return null;
}

async function mp4Artwork(reader: ByteReader): Promise<ArtworkRange | null> {
  const moov = await findPath(reader, 0, reader.size, ['moov']);
  if (!moov) return null;
  const covr = await findPath(reader, childStart(moov), moov.end, ['udta', 'meta', 'ilst', 'covr']);
  if (!covr) return null;

  // covr holds one or more `data` atoms; the first is the cover the players use.
  let cursor = covr.dataStart;
  while (cursor + 16 <= covr.end) {
    const data = await readAtom(reader, cursor, covr.end);
    if (!data) return null;
    if (data.type === 'data') {
      const header = await reader.read(data.headerStart + 8, 8);
      if (header.length < 8) return null;
      const typeCode = header[3];
      // A data atom is size + 'data' + 4 bytes of type flags + 4 bytes of
      // locale, and only then the picture itself.
      const payloadStart = data.dataStart + 8;
      const length = data.end - payloadStart;
      if (length < 4) return null;
      const magic = await reader.read(payloadStart, 8);
      const sniffed = sniffMime(magic, 0);
      const declared =
        typeCode === 13 ? { mimeType: 'image/jpeg', extension: 'jpg' as const }
        : typeCode === 14 ? { mimeType: 'image/png', extension: 'png' as const }
        : typeCode === 12 ? { mimeType: 'image/gif', extension: 'gif' as const }
        : typeCode === 27 ? { mimeType: 'image/bmp', extension: 'bmp' as const }
        : null;
      const chosen = magic[0] === 0xff || magic[0] === 0x89 || ascii(magic, 0, 4) === 'GIF8' || ascii(magic, 0, 4) === 'RIFF'
        ? sniffed
        : declared ?? sniffed;
      return { offset: payloadStart, length, mimeType: chosen.mimeType, extension: chosen.extension };
    }
    cursor = data.end;
  }
  return null;
}

async function flacArtwork(reader: ByteReader): Promise<ArtworkRange | null> {
  const magic = await reader.read(0, 4);
  if (ascii(magic, 0, 4) !== 'fLaC') return null;
  let cursor = 4;
  while (cursor + 4 <= reader.size) {
    const header = await reader.read(cursor, 4);
    if (header.length < 4) return null;
    const isLast = (header[0] & 0x80) !== 0;
    const type = header[0] & 0x7f;
    const length = u24(header, 1);
    const dataStart = cursor + 4;
    if (type === 6) {
      const body = await reader.read(dataStart, Math.min(length, 4096));
      if (body.length < 32) return null;
      const mimeLength = u32(body, 4);
      let at = 8;
      const label = ascii(body, at, mimeLength);
      at += mimeLength;
      const descriptionLength = u32(body, at);
      at += 4 + descriptionLength;
      at += 16; // width, height, depth, colour count
      const pictureLength = u32(body, at);
      at += 4;
      if (pictureLength < 4 || at + pictureLength > length) return null;
      const sniffed = sniffMime(body, at);
      const declared = mimeFromLabel(label);
      return {
        offset: dataStart + at,
        length: pictureLength,
        mimeType: declared?.mimeType ?? sniffed.mimeType,
        extension: sniffed.extension,
      };
    }
    if (isLast) return null;
    cursor = dataStart + length;
  }
  return null;
}

export async function findEmbeddedArtwork(reader: ByteReader, container: AudioContainer): Promise<ArtworkRange | null> {
  try {
    if (container === 'id3') return await id3Artwork(reader);
    if (container === 'mp4') return await mp4Artwork(reader);
    return await flacArtwork(reader);
  } catch {
    return null;
  }
}
