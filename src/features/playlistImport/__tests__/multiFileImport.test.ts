import { describe, expect, it, vi } from 'vitest';
vi.mock('expo-document-picker', () => ({ getDocumentAsync: vi.fn() }));
vi.mock('expo-file-system', () => ({ File: class {} }));
import { pickPlaylistFiles } from '../filePicker';

const assets = [
  { uri: 'file://a.csv', name: 'Liked Songs.csv', mimeType: 'text/csv', size: 100 },
  { uri: 'file://b.csv', name: 'Evening mix.csv', mimeType: 'text/csv', size: 100 },
];

const contents: Record<string, string> = {
  'file://a.csv': 'Title,Artist\nKesariya,Arijit Singh\nNaatu Naatu,Rahul Sipligunj',
  'file://b.csv': 'Title,Artist\nKesariya,Arijit Singh\nHeeriye,Jasleen Royal',
};

describe('picking every exported file at once', () => {
  it('asks the picker for more than one file', async () => {
    const pick = vi.fn(async () => ({ canceled: false, assets }));
    await pickPlaylistFiles(pick as never, async (uri) => contents[uri]);
    expect(pick).toHaveBeenCalledWith(expect.objectContaining({ multiple: true }));
  });

  it('merges the files into one import and drops a song exported twice', async () => {
    const pick = vi.fn(async () => ({ canceled: false, assets }));
    const result = await pickPlaylistFiles(pick as never, async (uri) => contents[uri]);
    expect(result?.tracks.map((track) => track.title)).toEqual([
      'Kesariya',
      'Naatu Naatu',
      'Heeriye',
    ]);
    expect(result?.duplicateCount).toBe(1);
    expect(result?.name).toBe('Spotify export · 2 files');
    expect(result?.tracks.map((track) => track.position)).toEqual([0, 1, 2]);
  });

  it('still imports the files that parsed when one of them is broken', async () => {
    const pick = vi.fn(async () => ({ canceled: false, assets }));
    const result = await pickPlaylistFiles(pick as never, async (uri) =>
      uri === 'file://b.csv' ? '' : contents[uri]
    );
    expect(result?.tracks.map((track) => track.title)).toEqual(['Kesariya', 'Naatu Naatu']);
  });
});
