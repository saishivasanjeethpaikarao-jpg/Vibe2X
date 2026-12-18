import { describe, expect, it, vi } from 'vitest';
import {
  LibraryImportCheckpoint,
  LibraryImportPorts,
  LibraryImportRunner,
} from '../libraryImport';
import { LibraryCollection } from '../spotifyLibrary';
import { SourceTrack, SpotifyTrackMatch } from '../types';
import { Track } from '../../../core/types';
import { importGate } from '../importGate';

const collection = (id: string, total: number): LibraryCollection => ({
  id,
  kind: id.startsWith('album:') ? 'album' : id === 'saved-tracks' ? 'saved-tracks' : 'playlist',
  name: id,
  creator: 'Spotify',
  total,
});

const source = (id: string, position: number): SourceTrack => ({
  key: `spotify:${id}:${position}`,
  sourceId: id,
  position,
  title: `Song ${id}`,
  artists: ['Artist'],
  duration: 200,
});

const track = (id: string): Track => ({
  id: `yt:${id}`,
  provider: 'youtube',
  sourceId: id,
  title: `Song ${id}`,
  artist: { id: 'a', name: 'Artist' },
  albumImageUrl: '',
  duration: 200,
});

const high = (item: SourceTrack): SpotifyTrackMatch => ({
  source: item,
  confidence: 'HIGH',
  alternatives: [{ track: track(item.sourceId), score: 0.95, confidence: 'HIGH', reasons: ['test'] }],
  selectedTrack: track(item.sourceId),
  reviewed: true,
});

function ports(overrides: Partial<LibraryImportPorts> & { pages: Record<string, SourceTrack[][]> }) {
  const saved: { checkpoint: LibraryImportCheckpoint | null } = { checkpoint: null };
  const appended: { destination: string; ids: string[] }[] = [];
  const library = new Set<string>();
  const base: LibraryImportPorts = {
    accountId: 'acct',
    collections: async () => Object.keys(overrides.pages).map((id) => collection(id, overrides.pages[id].flat().length)),
    page: async (target, _signal, offset) => {
      const pages = overrides.pages[target.id];
      const pageIndex = offset / 2;
      const tracks = pages[pageIndex] ?? [];
      return {
        tracks,
        nextOffset: pageIndex + 1 < pages.length ? offset + 2 : null,
        total: pages.flat().length,
        unavailableCount: 0,
      };
    },
    match: async (tracks) => tracks.map(high),
    ensureDestination: async (target) => `dest:${target.id}`,
    append: async (destination, tracks) => {
      appended.push({ destination, ids: tracks.map((item) => item.id) });
      for (const item of tracks) library.add(item.id);
    },
    hasTrack: (key) => library.has(key),
    load: async () => saved.checkpoint,
    save: async (checkpoint) => {
      saved.checkpoint = JSON.parse(JSON.stringify(checkpoint)) as LibraryImportCheckpoint;
    },
    clear: async () => {
      saved.checkpoint = null;
    },
    ...overrides,
  };
  return { ports: base, saved, appended };
}

describe('library import runner', () => {
  it('walks every collection and adds the strong matches', async () => {
    const { ports: subject, appended } = ports({
      pages: { 'saved-tracks': [[source('1', 0), source('2', 1)], [source('3', 2)]], 'playlist:p1': [[source('4', 0)]] },
    });
    const result = await new LibraryImportRunner().run(subject, new AbortController().signal);
    expect(result.finished).toBe(true);
    expect(result.added).toBe(4);
    expect([...new Set(appended.map((entry) => entry.destination))]).toEqual(['dest:saved-tracks', 'dest:playlist:p1']);
  });

  it('sends anything that is not a strong match to review instead of adding it', async () => {
    const { ports: subject, appended } = ports({
      pages: { 'saved-tracks': [[source('1', 0), source('2', 1)]] },
      match: async (tracks) => [
        high(tracks[0]),
        { source: tracks[1], confidence: 'MEDIUM', alternatives: [], selectedTrack: track('2'), reviewed: false },
      ],
    });
    const result = await new LibraryImportRunner().run(subject, new AbortController().signal);
    expect(result.added).toBe(1);
    expect(result.needsReview).toBe(1);
    expect(appended[0].ids).toEqual(['yt:1']);
  });

  it('resumes at the page it stopped on and never adds a track twice', async () => {
    const pages = { 'saved-tracks': [[source('1', 0)], [source('2', 1)], [source('3', 2)]] };
    let failNext = true;
    const { ports: subject, saved } = ports({
      pages,
      page: async (target, _signal, offset) => {
        if (offset === 2 && failNext) {
          failNext = false;
          throw new Error('network dropped');
        }
        const pageIndex = offset;
        const tracks = pages['saved-tracks'][pageIndex] ?? [];
        return { tracks, nextOffset: pageIndex + 1 < pages['saved-tracks'].length ? offset + 1 : null, total: 3, unavailableCount: 0 };
      },
    });

    await expect(new LibraryImportRunner().run(subject, new AbortController().signal)).rejects.toThrow('network dropped');
    expect(saved.checkpoint?.offset).toBe(2);

    const resumed = await new LibraryImportRunner().run(subject, new AbortController().signal);
    expect(resumed.finished).toBe(true);
    expect(resumed.added).toBe(3);

    // A second complete run finds every id already handled and adds nothing.
    const again = await new LibraryImportRunner().run(
      { ...subject, load: async () => ({ ...resumed, finished: false, index: 0, offset: 0 }) },
      new AbortController().signal
    );
    expect(again.added).toBe(resumed.added);
    expect(again.skipped).toBe(3);
  });

  it('skips a match the library already has', async () => {
    const { ports: subject } = ports({
      pages: { 'saved-tracks': [[source('1', 0)]] },
      hasTrack: () => true,
    });
    const result = await new LibraryImportRunner().run(subject, new AbortController().signal);
    expect(result.added).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it('stops when the run is cancelled', async () => {
    const controller = new AbortController();
    const { ports: subject } = ports({ pages: { 'saved-tracks': [[source('1', 0)]] } });
    controller.abort();
    await expect(new LibraryImportRunner().run(subject, controller.signal)).rejects.toThrow();
  });
});

describe('import gate', () => {
  it('names the missing setting when there is no client ID', () => {
    const gate = importGate(false, null);
    expect(gate.state).toBe('unconfigured');
    expect(gate.detail).toMatch(/client ID set in the build environment/);
    expect(gate.detail).toMatch(/export route/);
    expect(gate.offerExportFallback).toBe(true);
  });

  it('refuses to pretend a free account can import', () => {
    const gate = importGate(true, { id: 'x', displayName: 'Shiva', product: 'free' });
    expect(gate.state).toBe('not-premium');
    expect(gate.detail).toMatch(/Premium/i);
  });

  it('is ready for a premium account', () => {
    expect(importGate(true, { id: 'x', displayName: 'Shiva', product: 'premium' }).state).toBe('ready');
  });
});
