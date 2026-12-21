import { beforeEach, describe, expect, it, vi } from 'vitest';

const { localArtworkUri } = vi.hoisted(() => ({ localArtworkUri: vi.fn() }));
vi.mock('../lockScreenArtwork', () => ({ localArtworkUri }));

const { cardArtworkUri } = await import('../cardArtwork');

beforeEach(() => {
  localArtworkUri.mockReset();
});

describe('the cover the card is given', () => {
  it('is a file the card can load, fetched once per cover', async () => {
    localArtworkUri.mockResolvedValue('file:///cache/vibe2x-art/a.jpg');
    const first = await cardArtworkUri('https://img.example/a.jpg');
    const second = await cardArtworkUri('https://img.example/a.jpg');
    expect(first).toBe('file:///cache/vibe2x-art/a.jpg');
    expect(second).toBe(first);
    expect(localArtworkUri).toHaveBeenCalledTimes(1);
  });

  it('is nothing at all when the song has no cover', async () => {
    expect(await cardArtworkUri(null)).toBeUndefined();
    expect(await cardArtworkUri('   ')).toBeUndefined();
    expect(localArtworkUri).not.toHaveBeenCalled();
  });

  it('is nothing when the cover cannot be fetched, so the icon is the fallback', async () => {
    localArtworkUri.mockRejectedValue(new Error('no network'));
    expect(await cardArtworkUri('https://img.example/b.jpg')).toBeUndefined();
    expect(localArtworkUri).toHaveBeenCalledTimes(1);
  });
});
