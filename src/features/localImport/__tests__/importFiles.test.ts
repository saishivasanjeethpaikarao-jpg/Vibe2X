import { describe, expect, it, vi } from 'vitest';

vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/',
  copyAsync: vi.fn(),
  makeDirectoryAsync: vi.fn(),
}));

const addImportedTracks = vi.fn(async (tracks: unknown[]) => tracks);
const importedRecord = {
  id: 'local:import:qa1',
  provider: 'local',
  sourceId: 'file:///app/imported-audio/01 - Clair de lune.mp3',
  title: 'Clair de lune',
  artist: { id: 'unknown', name: 'Unknown artist' },
  albumImageUrl: '',
  audioUrl: 'file:///app/imported-audio/01 - Clair de lune.mp3',
  duration: 0,
};
const removeImported = vi.fn(async () => true);
vi.mock('../../../services/LibraryService', () => ({
  LibraryService: {
    addImportedTracks: (t: unknown[]) => addImportedTracks(t),
    getImportedTracks: () => [importedRecord],
    removeImportedTrack: () => removeImported(),
  },
}));

const { importAudioFiles } = await import('../importer');
const { importedTrackId, isAudioFile, titleFromFileName, trackFromImportedFile, fileNameForUri, uniqueFileName } = await import('../importFiles');

describe('device file import', () => {
  it('turns a file name into a clean title without inventing an artist', () => {
    expect(titleFromFileName('01 - Clair de lune.mp3')).toBe('Clair de lune');
    expect(titleFromFileName('03_Because.mp3')).toBe('Because');
    expect(titleFromFileName('untitled.m4a')).toBe('untitled');
    const track = trackFromImportedFile({ uri: 'file:///tmp/a.mp3', name: '01 - Clair de lune.mp3' }, 'file:///app/imported-audio/01 - Clair de lune.mp3');
    expect(track.title).toBe('Clair de lune');
    expect(track.artist.name).toBe('Unknown artist');
    expect(track.provider).toBe('local');
    expect(track.audioUrl).toBe('file:///app/imported-audio/01 - Clair de lune.mp3');
  });

  it('only accepts audio files and gives the same file a stable id', () => {
    expect(isAudioFile('song.MP3')).toBe(true);
    expect(isAudioFile('song.flac')).toBe(true);
    expect(isAudioFile('cover.jpg')).toBe(false);
    expect(isAudioFile('mystery', 'audio/mpeg')).toBe(true);
    expect(importedTrackId('file:///a/b.mp3')).toBe(importedTrackId('file:///a/b.mp3'));
    expect(importedTrackId('file:///a/b.mp3')).not.toBe(importedTrackId('file:///a/c.mp3'));
  });

  it('copies picked audio into app storage and skips everything else', async () => {
    addImportedTracks.mockClear();
    const pick = vi.fn(async () => ({
      canceled: false as const,
      assets: [
        { uri: 'file:///cache/a.mp3', name: 'a.mp3', size: 10, mimeType: 'audio/mpeg' },
        { uri: 'file:///cache/notes.txt', name: 'notes.txt', size: 1, mimeType: 'text/plain' },
      ],
    }));
    const copy = vi.fn(async () => undefined);
    const ensure = vi.fn(async () => undefined);
    const outcome = await importAudioFiles(pick as never, copy as never, ensure as never);
    expect(outcome.imported).toHaveLength(1);
    expect(outcome.skipped).toBe(1);
    expect(ensure).toHaveBeenCalledWith('file:///app/imported-audio/', { intermediates: true });
    expect(copy).toHaveBeenCalledWith({ from: 'file:///cache/a.mp3', to: 'file:///app/imported-audio/a.mp3' });
    expect(addImportedTracks).toHaveBeenCalledTimes(1);
  });

  it('deletes the file as well as the record when an import is removed', async () => {
    const { removeImportedTrack } = await import('../importer');
    const del = vi.fn(async () => undefined);
    const removed = await removeImportedTrack('local:import:qa1', del as never);
    expect(removed).toBe(true);
    expect(del).toHaveBeenCalledWith('file:///app/imported-audio/01 - Clair de lune.mp3', { idempotent: true });
  });

  it('reports a cancelled picker without touching storage', async () => {
    addImportedTracks.mockClear();
    const copy = vi.fn(async () => undefined);
    const outcome = await importAudioFiles((async () => ({ canceled: true as const, assets: null })) as never, copy as never, (async () => undefined) as never);
    expect(outcome).toMatchObject({ imported: [], skipped: 0, cancelled: true });
    expect(copy).not.toHaveBeenCalled();
    expect(addImportedTracks).not.toHaveBeenCalled();
  });
});

describe('a file handed to us by Android', () => {
  it('keeps a named audio file and rejects a named non-audio one', () => {
    expect(fileNameForUri('content://media/external/audio/media/42/Clair%20de%20lune.mp3')).toBe('Clair de lune.mp3');
    expect(fileNameForUri('file:///storage/emulated/0/Music/song.m4a')).toBe('song.m4a');
    expect(fileNameForUri('content://media/external/images/media/7/photo.jpg')).toBeNull();
    // Scheme filtering is the caller's job; this only reads the name.
    expect(fileNameForUri('https://example.com/song.mp3')).toBe('song.mp3');
  });

  it('keeps an opaque content id and names it from the provider type', () => {
    // A real picker result: no file name in the URI at all.
    expect(fileNameForUri('content://media/external/audio/media/1234', 'audio/mpeg')).toBe('1234.mp3');
    expect(fileNameForUri('content://media/external/audio/media/1234', 'audio/mp4')).toBe('1234.m4a');
    // Even with no type, an audio intent still gets a stable name.
    expect(fileNameForUri('content://media/external/audio/media/1234')).toMatch(/^opened-audio-[a-z0-9]+$/);
  });

  it('never lets a second file with the same name replace the first', () => {
    const taken = new Set(['track.mp3']);
    expect(uniqueFileName('track.mp3', (candidate) => taken.has(candidate))).toBe('track (2).mp3');
    taken.add('track (2).mp3');
    expect(uniqueFileName('track.mp3', (candidate) => taken.has(candidate))).toBe('track (3).mp3');
    expect(uniqueFileName('fresh.mp3', (candidate) => taken.has(candidate))).toBe('fresh.mp3');
    // A file with no extension still gets a readable suffix.
    expect(uniqueFileName('opened-audio-abc', (candidate) => candidate === 'opened-audio-abc')).toBe('opened-audio-abc (2)');
  });
});
