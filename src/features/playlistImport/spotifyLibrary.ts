import { appErrorWithMessage } from '../../core/errors';
import { SpotifyApi, SpotifyApiPort } from './spotifySource';
import { SourceTrack } from './types';

const API = 'https://api.spotify.com/v1';
const PAGE_SIZE = 50;

/** What Spotify says about the signed-in account. Drives the Premium gate. */
export type SpotifyAccount = {
  id: string;
  displayName: string;
  /** Spotify's own word: 'premium', 'free', 'open'. Never guessed. */
  product: string;
  country?: string;
};

export type LibraryCollectionKind = 'saved-tracks' | 'album' | 'playlist';

/** One importable unit: his saved songs, one album, or one playlist. */
export type LibraryCollection = {
  id: string;
  kind: LibraryCollectionKind;
  name: string;
  creator: string;
  total: number;
  url?: string;
};

export type LibraryPage = {
  tracks: SourceTrack[];
  nextOffset: number | null;
  total: number;
  unavailableCount: number;
};

type SpotifyTrackRow = {
  id?: string | null;
  name?: string;
  type?: string;
  is_local?: boolean;
  duration_ms?: number;
  external_urls?: { spotify?: string };
  external_ids?: { isrc?: string };
  artists?: { name?: string }[];
  album?: { name?: string };
};

type Page<T> = {
  items?: T[];
  next?: string | null;
  total?: number;
  offset?: number;
  limit?: number;
};

function toSourceTrack(row: SpotifyTrackRow | null | undefined, position: number): SourceTrack | null {
  if (!row?.id || !row.name || (row.type && row.type !== 'track') || row.is_local) return null;
  const artists = (row.artists ?? []).map((artist) => artist.name).filter((name): name is string => Boolean(name));
  if (!artists.length) return null;
  return {
    key: `spotify:${row.id}:${position}`,
    sourceId: row.id,
    position,
    title: row.name,
    artists,
    album: row.album?.name,
    duration: Math.round((row.duration_ms ?? 0) / 1000),
    sourceUrl: row.external_urls?.spotify,
    isrc: row.external_ids?.isrc,
  };
}

/**
 * Reads his Spotify library: saved songs, saved albums and playlists.
 *
 * Paging is explicit so a dropped import can resume at the page it reached
 * rather than starting over, and so progress is a real count, not a spinner.
 */
export class SpotifyLibraryReader {
  constructor(private api: SpotifyApiPort = new SpotifyApi()) {}

  async account(signal: AbortSignal): Promise<SpotifyAccount> {
    const me = await this.api.get<{ id?: string; display_name?: string; product?: string; country?: string }>(
      `${API}/me`,
      signal
    );
    if (!me?.id) {
      throw appErrorWithMessage('authorization_required', 'Spotify did not return an account. Reconnect and try again.');
    }
    return {
      id: me.id,
      displayName: me.display_name?.trim() || 'Spotify',
      product: (me.product ?? '').toLowerCase(),
      country: me.country,
    };
  }

  /** Every collection he has, without loading a single track yet. */
  async collections(
    signal: AbortSignal,
    onProgress?: (found: number) => void
  ): Promise<LibraryCollection[]> {
    const out: LibraryCollection[] = [];

    const saved = await this.api.get<Page<unknown>>(`${API}/me/tracks?limit=1`, signal);
    if ((saved.total ?? 0) > 0) {
      out.push({ id: 'saved-tracks', kind: 'saved-tracks', name: 'Saved songs', creator: 'Spotify', total: saved.total ?? 0 });
    }
    onProgress?.(out.length);

    for (let offset = 0; ; ) {
      const page = await this.api.get<Page<{ album?: { id?: string; name?: string; total_tracks?: number; artists?: { name?: string }[]; external_urls?: { spotify?: string } } }>>(
        `${API}/me/albums?limit=${PAGE_SIZE}&offset=${offset}`,
        signal
      );
      const rows = page.items ?? [];
      for (const row of rows) {
        const album = row.album;
        if (!album?.id || !album.name) continue;
        out.push({
          id: `album:${album.id}`,
          kind: 'album',
          name: album.name,
          creator: (album.artists ?? []).map((artist) => artist.name).filter(Boolean).join(', ') || 'Spotify',
          total: album.total_tracks ?? 0,
          url: album.external_urls?.spotify,
        });
      }
      onProgress?.(out.length);
      if (!page.next || rows.length === 0) break;
      offset += page.limit || rows.length;
    }

    for (let offset = 0; ; ) {
      const page = await this.api.get<Page<{ id?: string; name?: string; owner?: { display_name?: string }; items?: { total?: number }; tracks?: { total?: number }; external_urls?: { spotify?: string } }>>(
        `${API}/me/playlists?limit=${PAGE_SIZE}&offset=${offset}`,
        signal
      );
      const rows = page.items ?? [];
      for (const row of rows) {
        if (!row?.id || !row.name) continue;
        out.push({
          id: `playlist:${row.id}`,
          kind: 'playlist',
          name: row.name,
          creator: row.owner?.display_name?.trim() || 'Spotify',
          total: row.items?.total ?? row.tracks?.total ?? 0,
          url: row.external_urls?.spotify,
        });
      }
      onProgress?.(out.length);
      if (!page.next || rows.length === 0) break;
      offset += page.limit || rows.length;
    }

    return out;
  }

  /** One page of one collection, starting at `offset`. */
  async page(collection: LibraryCollection, signal: AbortSignal, offset: number): Promise<LibraryPage> {
    if (collection.kind === 'saved-tracks') {
      const page = await this.api.get<Page<{ track?: SpotifyTrackRow | null }>>(
        `${API}/me/tracks?limit=${PAGE_SIZE}&offset=${offset}`,
        signal
      );
      const rows = page.items ?? [];
      return this.collect(rows.map((row) => row.track ?? null), offset, page, rows.length);
    }

    if (collection.kind === 'album') {
      const albumId = collection.id.slice('album:'.length);
      const page = await this.api.get<Page<SpotifyTrackRow>>(
        `${API}/albums/${encodeURIComponent(albumId)}/tracks?limit=${PAGE_SIZE}&offset=${offset}`,
        signal
      );
      const rows = page.items ?? [];
      return this.collect(rows, offset, page, rows.length);
    }

    const playlistId = collection.id.slice('playlist:'.length);
    const page = await this.api.get<Page<{ item?: SpotifyTrackRow | null; track?: SpotifyTrackRow | null }>>(
      `${API}/playlists/${encodeURIComponent(playlistId)}/items?limit=${PAGE_SIZE}&offset=${offset}`,
      signal
    );
    const rows = page.items ?? [];
    return this.collect(rows.map((row) => row.item ?? row.track ?? null), offset, page, rows.length);
  }

  private collect(
    rows: (SpotifyTrackRow | null)[],
    offset: number,
    page: Page<unknown>,
    rowCount: number
  ): LibraryPage {
    const tracks: SourceTrack[] = [];
    let unavailableCount = 0;
    rows.forEach((row, index) => {
      const track = toSourceTrack(row, offset + index);
      if (track) tracks.push(track);
      else unavailableCount++;
    });
    const total = page.total ?? offset + rowCount;
    const nextOffset = page.next && rowCount > 0 ? offset + (page.limit || rowCount) : null;
    return { tracks, nextOffset, total, unavailableCount };
  }
}

export const spotifyLibraryReader = new SpotifyLibraryReader();
