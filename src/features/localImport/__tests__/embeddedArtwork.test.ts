import { describe, expect, it, vi } from 'vitest';

// The extraction module imports expo-file-system, which pulls in React Native's
// Flow sources. Every test here injects its own file system, so the real module
// only has to exist.
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  getInfoAsync: vi.fn(),
  readAsStringAsync: vi.fn(),
  writeAsStringAsync: vi.fn(),
}));
import {
  base64ToBytes,
  ByteReader,
  containerFromName,
  findEmbeddedArtwork,
  memoryReader,
} from '../embeddedArtwork';

/**
 * Fixtures are built byte for byte the way an encoder writes them: a real ID3v2
 * tag with an APIC frame, a real MP4 atom tree with a covr entry, and a real
 * FLAC metadata chain with a PICTURE block. The image payloads are small but
 * structurally valid JPEG/PNG headers, so an offset that is wrong by a byte
 * fails the comparison instead of passing on a substring match.
 */

const JPEG = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xde, 0xad, 0xbe, 0xef, 0xff, 0xd9,
]);

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0xca, 0xfe, 0xba, 0xbe,
]);

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The same encoding the file system returns, without needing Node types. */
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const a = bytes[index];
    const b = bytes[index + 1];
    const c = bytes[index + 2];
    const triple = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += BASE64_ALPHABET[(triple >> 18) & 63] + BASE64_ALPHABET[(triple >> 12) & 63];
    out += index + 1 < bytes.length ? BASE64_ALPHABET[(triple >> 6) & 63] : '=';
    out += index + 2 < bytes.length ? BASE64_ALPHABET[triple & 63] : '=';
  }
  return out;
}

const bytesOf = (text: string): Uint8Array => Uint8Array.from(text.split('').map((character) => character.charCodeAt(0)));
const concat = (...parts: Uint8Array[]): Uint8Array => {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};
const u32be = (value: number): Uint8Array => Uint8Array.from([(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
const u24be = (value: number): Uint8Array => Uint8Array.from([(value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
const syncsafeBytes = (value: number): Uint8Array =>
  Uint8Array.from([(value >>> 21) & 0x7f, (value >>> 14) & 0x7f, (value >>> 7) & 0x7f, value & 0x7f]);

function apicFrame(image: Uint8Array, mime: string, version: 3 | 4): Uint8Array {
  const body = concat(Uint8Array.from([0x00]), bytesOf(mime), Uint8Array.from([0x00, 0x03, 0x00]), image);
  const size = version === 4 ? syncsafeBytes(body.length) : u32be(body.length);
  return concat(bytesOf('APIC'), size, Uint8Array.from([0x00, 0x00]), body);
}

function id3File(frames: Uint8Array[], version: 3 | 4): Uint8Array {
  const body = concat(...frames);
  const header = concat(bytesOf('ID3'), Uint8Array.from([version, 0x00, 0x00]), syncsafeBytes(body.length));
  return concat(header, body, new Uint8Array(32));
}

function atom(type: string, payload: Uint8Array): Uint8Array {
  return concat(u32be(payload.length + 8), bytesOf(type), payload);
}

function m4aFile(image: Uint8Array, options: { moovFirst?: boolean; typeCode?: number } = {}): Uint8Array {
  const data = atom('data', concat(Uint8Array.from([0x00, 0x00, 0x00, options.typeCode ?? 13, 0x00, 0x00, 0x00, 0x00]), image));
  const ilst = atom('ilst', atom('covr', data));
  const meta = atom('meta', concat(Uint8Array.from([0x00, 0x00, 0x00, 0x00]), atom('hdlr', new Uint8Array(24)), ilst));
  const moov = atom('moov', concat(atom('mvhd', new Uint8Array(100)), atom('udta', meta)));
  const ftyp = atom('ftyp', bytesOf('M4A isomM4A '));
  const mdat = atom('mdat', new Uint8Array(400_000));
  return options.moovFirst ? concat(ftyp, moov, mdat) : concat(ftyp, mdat, moov);
}

function flacFile(image: Uint8Array, mime = 'image/jpeg'): Uint8Array {
  const streamInfo = concat(Uint8Array.from([0x00]), u24be(34), new Uint8Array(34));
  const mimeBytes = bytesOf(mime);
  const picture = concat(
    u32be(3), // front cover
    u32be(mimeBytes.length), mimeBytes,
    u32be(0), // empty description
    u32be(500), u32be(500), u32be(24), u32be(0),
    u32be(image.length), image,
  );
  const pictureHeader = concat(Uint8Array.from([0x80 | 6]), u24be(picture.length));
  return concat(bytesOf('fLaC'), streamInfo, pictureHeader, picture);
}

function countingReader(bytes: Uint8Array): { reader: ByteReader; bytesRead: () => number } {
  const inner = memoryReader(bytes);
  let read = 0;
  return {
    reader: {
      size: inner.size,
      read: async (offset, length) => {
        const result = await inner.read(offset, length);
        read += result.length;
        return result;
      },
    },
    bytesRead: () => read,
  };
}

const sliceOf = async (bytes: Uint8Array, offset: number, length: number) => memoryReader(bytes).read(offset, length);

describe('embedded artwork', () => {
  it('reads an ID3v2.3 APIC frame out of an mp3', async () => {
    const file = id3File([apicFrame(JPEG, 'image/jpeg', 3)], 3);
    const artwork = await findEmbeddedArtwork(memoryReader(file), 'id3');
    expect(artwork).not.toBeNull();
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(artwork?.extension).toBe('jpg');
    expect(artwork?.length).toBe(JPEG.length);
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(JPEG));
  });

  it('reads an ID3v2.4 APIC frame with a syncsafe size and a png cover', async () => {
    const file = id3File([apicFrame(PNG, 'image/png', 4)], 4);
    const artwork = await findEmbeddedArtwork(memoryReader(file), 'id3');
    expect(artwork?.mimeType).toBe('image/png');
    expect(artwork?.extension).toBe('png');
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(PNG));
  });

  it('reads an ID3v2.2 PIC frame', async () => {
    const body = concat(Uint8Array.from([0x00]), bytesOf('JPG'), Uint8Array.from([0x03, 0x00]), JPEG);
    const frame = concat(bytesOf('PIC'), u24be(body.length), body);
    const tag = concat(bytesOf('ID3'), Uint8Array.from([0x02, 0x00, 0x00]), syncsafeBytes(frame.length), frame);
    const artwork = await findEmbeddedArtwork(memoryReader(tag), 'id3');
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(Array.from(await sliceOf(tag, artwork!.offset, artwork!.length))).toEqual(Array.from(JPEG));
  });

  it('reads the covr atom from an m4a whose moov sits after the audio', async () => {
    const file = m4aFile(JPEG);
    const { reader, bytesRead } = countingReader(file);
    const artwork = await findEmbeddedArtwork(reader, 'mp4');
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(JPEG));
    // A 400 KB audio payload must not be read to find a 26 byte cover.
    expect(bytesRead()).toBeLessThan(4096);
  });

  it('finds covr when an iTunes key with a high byte sits before it', async () => {
    // ffmpeg and iTunes write keys such as "\u00a9too" inside ilst. A parser that
    // only accepts plain ASCII atom names stops before it ever reaches covr.
    const data = atom('data', concat(Uint8Array.from([0x00, 0x00, 0x00, 0x0d, 0x00, 0x00, 0x00, 0x00]), JPEG));
    const ilst = atom('ilst', concat(atom('\u00a9too', bytesOf('Lavf')), atom('covr', data)));
    const meta = atom('meta', concat(Uint8Array.from([0x00, 0x00, 0x00, 0x00]), atom('hdlr', new Uint8Array(24)), ilst));
    const file = concat(atom('ftyp', bytesOf('M4A isomM4A ')), atom('moov', atom('udta', meta)));
    const artwork = await findEmbeddedArtwork(memoryReader(file), 'mp4');
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(JPEG));
  });

  it('reads the covr atom when moov comes first and the type code is png', async () => {
    const file = m4aFile(PNG, { moovFirst: true, typeCode: 14 });
    const artwork = await findEmbeddedArtwork(memoryReader(file), 'mp4');
    expect(artwork?.extension).toBe('png');
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(PNG));
  });

  it('reads the FLAC PICTURE block', async () => {
    const file = flacFile(JPEG);
    const artwork = await findEmbeddedArtwork(memoryReader(file), 'flac');
    expect(artwork?.mimeType).toBe('image/jpeg');
    expect(Array.from(await sliceOf(file, artwork!.offset, artwork!.length))).toEqual(Array.from(JPEG));
  });

  it('reports nothing for a file that carries no cover', async () => {
    const titleFrame = concat(bytesOf('TIT2'), u32be(6), Uint8Array.from([0x00, 0x00, 0x00]), bytesOf('Song'));
    const file = id3File([titleFrame], 3);
    expect(await findEmbeddedArtwork(memoryReader(file), 'id3')).toBeNull();
    expect(await findEmbeddedArtwork(memoryReader(m4aFile(JPEG).subarray(0, 40)), 'mp4')).toBeNull();
    expect(await findEmbeddedArtwork(memoryReader(flacFile(JPEG).subarray(0, 20)), 'flac')).toBeNull();
  });

  it('never throws on a file that is not the format it claims', async () => {
    const noise = Uint8Array.from({ length: 512 }, (_, index) => (index * 37) % 251);
    expect(await findEmbeddedArtwork(memoryReader(noise), 'id3')).toBeNull();
    expect(await findEmbeddedArtwork(memoryReader(noise), 'mp4')).toBeNull();
    expect(await findEmbeddedArtwork(memoryReader(noise), 'flac')).toBeNull();
    expect(await findEmbeddedArtwork(memoryReader(new Uint8Array(0)), 'mp4')).toBeNull();
  });

  it('decodes base64 the way the file system returns it', () => {
    expect(Array.from(base64ToBytes(toBase64(JPEG)))).toEqual(Array.from(JPEG));
  });

  it('maps file names to a container and leaves the rest alone', () => {
    expect(containerFromName('song.mp3')).toBe('id3');
    expect(containerFromName('Song.M4A')).toBe('mp4');
    expect(containerFromName('song.flac')).toBe('flac');
    expect(containerFromName('song.wav')).toBeNull();
    expect(containerFromName('song.ogg')).toBeNull();
  });
});

const { extractArtwork } = await import('../artworkExtraction');

function fakeFileSystem(files: Map<string, Uint8Array>) {
  const written: string[] = [];
  return {
    written,
    deps: {
      getInfoAsync: async (uri: string) => {
        const bytes = files.get(uri);
        return bytes ? { exists: true, size: bytes.length } : { exists: false, size: 0 };
      },
      readAsStringAsync: async (uri: string, options: { encoding: 'base64'; position: number; length: number }) => {
        const bytes = files.get(uri);
        if (!bytes) throw new Error('missing');
        return toBase64(bytes.subarray(options.position, options.position + options.length));
      },
      writeAsStringAsync: async (uri: string, contents: string, options: { encoding: 'base64' }) => {
        files.set(uri, base64ToBytes(contents));
        written.push(uri);
        return undefined;
      },
    },
  };
}

describe('artwork extraction on import', () => {
  it('writes the cover beside the copied audio and returns its uri', async () => {
    const audioUri = 'file:///app/imported-audio/Song.mp3';
    const files = new Map<string, Uint8Array>([[audioUri, id3File([apicFrame(JPEG, 'image/jpeg', 3)], 3)]]);
    const { deps, written } = fakeFileSystem(files);
    const cover = await extractArtwork(audioUri, 'Song.mp3', audioUri, deps);
    expect(cover).toBe(`${audioUri}.cover.jpg`);
    expect(written).toEqual([`${audioUri}.cover.jpg`]);
    expect(Array.from(files.get(`${audioUri}.cover.jpg`)!)).toEqual(Array.from(JPEG));
  });

  it('keeps the note when the file has no cover', async () => {
    const audioUri = 'file:///app/imported-audio/Plain.m4a';
    const files = new Map<string, Uint8Array>([[audioUri, m4aFile(JPEG).subarray(0, 60)]]);
    const { deps, written } = fakeFileSystem(files);
    expect(await extractArtwork(audioUri, 'Plain.m4a', audioUri, deps)).toBeNull();
    expect(written).toEqual([]);
  });

  it('does nothing for a format it cannot read or a missing file', async () => {
    const files = new Map<string, Uint8Array>();
    const { deps, written } = fakeFileSystem(files);
    expect(await extractArtwork('file:///app/a.wav', 'a.wav', 'file:///app/a.wav', deps)).toBeNull();
    expect(await extractArtwork('file:///app/missing.mp3', 'missing.mp3', 'file:///app/missing.mp3', deps)).toBeNull();
    expect(written).toEqual([]);
  });

  it('reports nothing instead of throwing when the file system refuses a read', async () => {
    const deps = {
      getInfoAsync: vi.fn(async () => ({ exists: true, size: 100 })),
      readAsStringAsync: vi.fn(async () => { throw new Error('permission denied'); }),
      writeAsStringAsync: vi.fn(async () => undefined),
    };
    expect(await extractArtwork('file:///app/x.mp3', 'x.mp3', 'file:///app/x.mp3', deps)).toBeNull();
    expect(deps.writeAsStringAsync).not.toHaveBeenCalled();
  });
});
