import { fetch as streamingFetch } from 'expo/fetch';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Network from 'expo-network';
import { Track } from '../core/types';
import { AuthorizedOfflineAsset } from './types';
import { SaveError } from './saveDiagnostics';

const ALLOWED_EXTENSIONS = new Set(['mp3', 'm4a', 'aac', 'opus', 'ogg', 'flac', 'wav', 'webm']);

/** What the caller may watch happen, so a failure can say where it stopped. */
export type TransferReport = {
  routesTried: string[];
};

function hostOf(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}

function statusFrom(error: unknown): number | null {
  const text = error instanceof Error ? error.message : String(error);
  const match = /(?:HTTP(?: status)?|status(?: code)?)[: =]+(4\d{2}|5\d{2})\b/i.exec(text);
  return match ? Number(match[1]) : null;
}

/** App-private files only. No YouTube/stream resolver URL is accepted here. */
export class ExpoOfflineFiles {
  async exists(uri: string, expectedSize?: number): Promise<boolean> {
    try {
      const file = new File(uri);
      return file.exists && (file.size ?? 0) > 0 &&
        (expectedSize === undefined || file.size === expectedSize);
    } catch { return false; }
  }

  async remove(uri: string): Promise<void> {
    const root = new Directory(Paths.document, 'vibe2x-offline');
    if (!uri.startsWith(`${root.uri.replace(/\/$/, '')}/`)) return; // never delete library/device media
    const file = new File(uri);
    if (file.exists) file.delete();
  }

  async onWifi(): Promise<boolean> {
    const state = await Network.getNetworkStateAsync();
    return state.type === Network.NetworkStateType.WIFI;
  }

  /**
   * Two transports, tried in order, because they fail differently.
   *
   * The download task writes straight to disk and is the cheap route. If the
   * origin refuses it, a plain fetch with the same headers gives a status code
   * and the bytes can be written by hand. Only when both fail does the save
   * report, and then it says which routes it tried.
   */
  async transfer(
    track: Track,
    asset: AuthorizedOfflineAsset,
    onProgress: (written: number, total: number) => void,
    signal: AbortSignal,
    report: TransferReport = { routesTried: [] },
  ): Promise<{ localUri: string; fileSize: number }> {
    if (!/^https:\/\//i.test(asset.url)) throw new SaveError('resolve', 'The stream URL is not https', null, false, hostOf(asset.url));
    const extension = asset.extension.toLowerCase().replace(/^\./, '');
    if (!ALLOWED_EXTENSIONS.has(extension)) throw new SaveError('resolve', `This stream's format (${extension || 'unknown'}) cannot be stored`);
    const freeBytes = Paths.availableDiskSpace;
    if (asset.expectedBytes && Number.isFinite(freeBytes) && freeBytes > 0 && asset.expectedBytes + 10 * 1024 * 1024 > freeBytes) {
      throw new SaveError('policy', 'Not enough storage for this song');
    }

    const headers = { ...(asset.headers ?? {}) };
    const headersAttached = Object.keys(headers).length > 0;

    const directory = new Directory(Paths.document, 'vibe2x-offline');
    directory.create({ idempotent: true, intermediates: true });
    const name = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, track.id);
    const temporary = new File(directory, `${name}.part`);
    const destination = new File(directory, `${name}.${extension}`);
    if (temporary.exists) temporary.delete();

    const failures: SaveError[] = [];

    // Route 1: the platform download task, which streams the body to disk.
    report.routesTried.push('download-task');
    try {
      const task = File.createDownloadTask(asset.url, temporary, {
        headers,
        signal,
        onProgress: ({ bytesWritten, totalBytes }) => onProgress(bytesWritten, totalBytes),
      });
      try {
        const result = await task.downloadAsync();
        if (!result || signal.aborted) throw new SaveError('transfer', 'The download was interrupted', null, headersAttached, hostOf(asset.url));
        const size = result.size ?? 0;
        if (size <= 0) throw new SaveError('verify', 'The downloaded file is empty', null, headersAttached, hostOf(asset.url));
        if (asset.expectedBytes !== undefined && size !== asset.expectedBytes) {
          throw new SaveError('verify', `The downloaded file is ${size} bytes, expected ${asset.expectedBytes}`, null, headersAttached, hostOf(asset.url));
        }
        if (asset.checksum?.startsWith('md5:')) {
          const actual = result.info({ md5: true }).md5;
          if (!actual || actual.toLowerCase() !== asset.checksum.slice(4).toLowerCase()) {
            throw new SaveError('verify', 'The downloaded file did not match its checksum', null, headersAttached, hostOf(asset.url));
          }
        }
        if (destination.exists) destination.delete();
        result.move(destination);
        return { localUri: destination.uri, fileSize: size };
      } finally {
        task.release();
      }
    } catch (error) {
      if (temporary.exists) temporary.delete();
      if (signal.aborted) throw error;
      const known = error instanceof SaveError
        ? error
        : new SaveError('transfer', 'The platform download did not complete', statusFrom(error), headersAttached, hostOf(asset.url));
      // A wrong-size or bad-checksum file will not improve on a second transport.
      if (known.stage === 'verify') throw known;
      failures.push(known);
    }

    // Route 2: fetch the bytes, then write them. This route can say what the
    // origin answered, which the download task cannot.
    report.routesTried.push('fetch');
    try {
      const response = await streamingFetch(asset.url, { headers, signal });
      if (response.status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        throw new SaveError('transfer', 'The server did not return a full download', response.status, headersAttached, hostOf(asset.url));
      }
      const reader = response.body?.getReader();
      if (!reader) throw new SaveError('transfer', 'The server returned no readable body', response.status, headersAttached, hostOf(asset.url));
      let written = 0;
      const total = Number(response.headers.get('content-length')) || 0;
      try {
        temporary.create();
        const file = temporary.open();
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (signal.aborted) throw new Error('Download interrupted');
            if (done) break;
            file.writeBytes(value);
            written += value.byteLength;
            onProgress(written, total);
          }
        } finally { file.close(); }
      } finally {
        await reader.cancel().catch(() => undefined);
        reader.releaseLock();
      }
      if (!written || temporary.size !== written || (asset.expectedBytes !== undefined && written !== asset.expectedBytes)) {
        throw new SaveError('verify', 'The downloaded file is empty or incomplete', response.status, headersAttached, hostOf(asset.url));
      }
      if (asset.checksum?.startsWith('md5:') && temporary.info({ md5: true }).md5?.toLowerCase() !== asset.checksum.slice(4).toLowerCase()) {
        throw new SaveError('verify', 'The downloaded file did not match its checksum', response.status, headersAttached, hostOf(asset.url));
      }
      if (destination.exists) destination.delete();
      temporary.move(destination);
      return { localUri: destination.uri, fileSize: written };
    } catch (error) {
      if (temporary.exists) temporary.delete();
      if (signal.aborted) throw error;
      const known = error instanceof SaveError
        ? error
        : new SaveError('transfer', 'The streaming download did not complete', statusFrom(error), headersAttached, hostOf(asset.url));
      failures.push(known);
    }

    const last = failures[failures.length - 1];
    const summary = failures.map((failure) => `${failure.message}${failure.httpStatus ? ` (HTTP ${failure.httpStatus})` : ''}`).join('; ');
    throw new SaveError(last.stage, summary || 'Every route to the file failed', last.httpStatus, headersAttached, last.urlHost);
  }
}
