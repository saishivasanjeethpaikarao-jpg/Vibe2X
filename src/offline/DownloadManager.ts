import { Track } from '../core/types';
import { OfflineLibrary } from './OfflineLibrary';
import { AuthorizedOfflineAsset, DownloadRecord, DownloadSummary, OfflineCapability } from './types';
import { recordSaveFailure, SaveError, SaveStage } from './saveDiagnostics';

export type DownloadSource = {
  capability(track: Track): OfflineCapability;
  authorizedAsset(track: Track, signal: AbortSignal): Promise<AuthorizedOfflineAsset>;
};

export type DownloadFiles = {
  exists(uri: string, size?: number): Promise<boolean>;
  transfer(track: Track, asset: AuthorizedOfflineAsset, onProgress: (written: number, total: number) => void, signal: AbortSignal, report?: { routesTried: string[] }): Promise<{ localUri: string; fileSize: number }>;
  remove(uri: string): Promise<void>;
  onWifi(): Promise<boolean>;
};

type Pending = {
  track: Track;
  resolve: (status: 'completed' | 'failed' | 'cancelled') => void;
  promise: Promise<'completed' | 'failed' | 'cancelled'>;
  controller: AbortController;
  allowMobileData: boolean;
};

const RETRY_DELAYS = [0, 700, 1400];

/** The Wi-Fi rule blocked the save; the caller may ask him and try again. */
export class WifiConsentNeeded extends Error {
  constructor(readonly track: Track) {
    super('Wi-Fi only is on, so nothing was downloaded. Connect to Wi-Fi or turn Wi-Fi only off in Downloads & Storage.');
    this.name = 'WifiConsentNeeded';
  }
}

/** Bounded shared worker queue. The service owns jobs; screens only request them. */
export class DownloadManager {
  private pending: Pending[] = [];
  private jobs = new Map<string, Pending>();
  private active = 0;
  private paused = false;
  private readonly concurrency: number;

  constructor(
    private source: DownloadSource,
    readonly library: OfflineLibrary,
    private files: DownloadFiles,
    private wifiOnly: () => boolean,
    concurrency = 3
  ) {
    this.concurrency = Math.max(1, Math.min(concurrency, 4));
  }

  /** Counts use unique stable track IDs, so a Liked/playlist overlap stores once. */
  preview(tracks: Track[]): Pick<DownloadSummary, 'total' | 'eligible' | 'alreadyAvailable' | 'streamingOnly'> {
    const unique = [...new Map(tracks.map((track) => [track.id, track])).values()];
    let eligible = 0, alreadyAvailable = 0, streamingOnly = 0;
    for (const track of unique) {
      const capability = this.source.capability(track);
      if (capability === 'LOCAL' || this.library.get(track.id)?.status === 'completed') alreadyAvailable++;
      else if (capability === 'AUTHORIZED_DOWNLOAD') eligible++;
      else streamingOnly++;
    }
    return { total: unique.length, eligible, alreadyAvailable, streamingOnly };
  }

  async download(tracks: Track[], options: { allowMobileData?: boolean } = {}): Promise<DownloadSummary> {
    const unique = [...new Map(tracks.map((track) => [track.id, track])).values()];
    const preview = this.preview(unique);
    if (preview.eligible > 0 && this.wifiOnly() && !options.allowMobileData && !await this.files.onWifi()) {
      const first = unique.find((track) => this.source.capability(track) === 'AUTHORIZED_DOWNLOAD');
      if (first) {
        recordSaveFailure({
          at: Date.now(), trackId: first.id, title: first.title, stage: 'policy',
          message: 'Wi-Fi only is on and this connection is mobile data',
          httpStatus: null, headersAttached: false, urlHost: null, routesTried: [],
          resolvedBy: null, wifiOnly: true, onWifi: false,
        });
      }
      throw new WifiConsentNeeded(first ?? unique[0]);
    }
    const eligible = unique.filter((track) => this.source.capability(track) === 'AUTHORIZED_DOWNLOAD' && this.library.get(track.id)?.status !== 'completed');
    const newJobs = eligible.filter((track) => !this.jobs.has(track.id));
    if (newJobs.length) {
      const saved = await this.library.setMany(newJobs.map((track) => ({ trackId: track.id, title: track.title, track: { ...track, audioUrl: undefined }, source: track.provider, status: 'queued' })));
      if (!saved) {
        for (const track of newJobs) this.library.setTransient({ trackId: track.id, title: track.title, source: track.provider, status: 'failed', error: 'Could not save download queue' });
        throw new Error('Could not save download queue');
      }
    }
    const statuses = await Promise.all(eligible.map((track) => this.enqueue(track, options.allowMobileData === true)));
    return {
      ...preview,
      completed: preview.alreadyAvailable + statuses.filter((status) => status === 'completed').length,
      failed: statuses.filter((status) => status === 'failed').length,
      cancelled: statuses.filter((status) => status === 'cancelled').length,
    };
  }

  /** Retry interrupted grants after restart; reacquire the asset, never persist its URL. */
  async recoverInterrupted(): Promise<void> {
    const interrupted = this.library.all().filter((record) =>
      record.status === 'failed' && record.error === 'Download interrupted' && record.track &&
      this.source.capability(record.track) === 'AUTHORIZED_DOWNLOAD'
    ).map((record) => record.track!);
    if (!interrupted.length) return;
    try { await this.download(interrupted); } catch { /* Retry stays available in Downloads & Storage. */ }
  }

  private enqueue(track: Track, allowMobileData: boolean): Promise<'completed' | 'failed' | 'cancelled'> {
    const existing = this.jobs.get(track.id);
    if (existing) return existing.promise;
    let resolve!: Pending['resolve'];
    const promise = new Promise<'completed' | 'failed' | 'cancelled'>((done) => { resolve = done; });
    const job: Pending = { track, resolve, promise, allowMobileData, controller: new AbortController() };
    this.jobs.set(track.id, job);
    this.pending.push(job);
    void this.pump();
    return promise;
  }

  private async pump(): Promise<void> {
    while (!this.paused && this.active < this.concurrency && this.pending.length) {
      const job = this.pending.shift()!;
      this.active++;
      void this.run(job).finally(() => {
        this.active--;
        this.jobs.delete(job.track.id);
        void this.pump();
      });
    }
  }

  private async run(job: Pending): Promise<void> {
    const { track, controller } = job;
    const startedAt = Date.now();
    let lastError: unknown;
    let lastProgressAt = 0;
    const transferReport = { routesTried: [] as string[] };
    let resolvedBy: string | null = null;
    let headersAttached = false;
    let urlHost: string | null = null;
    for (const delay of RETRY_DELAYS) {
      if (controller.signal.aborted) break;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      if (controller.signal.aborted) break;
      try {
        if (this.wifiOnly() && !job.allowMobileData && !await this.files.onWifi()) throw new Error('Wi-Fi connection lost');
        const asset = await this.source.authorizedAsset(track, controller.signal);
        headersAttached = Boolean(asset.headers && Object.keys(asset.headers).length);
        try { urlHost = new URL(asset.url).host; } catch { urlHost = null; }
        if (controller.signal.aborted) break;
        const record: DownloadRecord = { trackId: track.id, title: track.title, track: { ...track, audioUrl: undefined }, source: track.provider, status: 'downloading' };
        this.library.setTransient(record);
        const result = await this.files.transfer(track, asset, (written, total) => {
          const now = Date.now();
          if (now - lastProgressAt >= 250 || (total > 0 && written >= total)) {
            lastProgressAt = now;
            this.library.setTransient({ ...record, bytesWritten: written, totalBytes: total });
          }
        }, controller.signal, transferReport);
        if (controller.signal.aborted) {
          await this.files.remove(result.localUri);
          break;
        }
        const saved = await this.library.set({ ...record, status: 'completed', localUri: result.localUri,
          fileSize: result.fileSize, contentVersion: asset.contentVersion, checksum: asset.checksum,
          downloadedAt: Date.now(), bytesWritten: result.fileSize, totalBytes: result.fileSize });
        if (!saved) {
          await this.files.remove(result.localUri);
          throw new Error('Could not save offline metadata');
        }
        if (typeof __DEV__ !== 'undefined' && __DEV__) console.log('[offline] completed', track.id, 'bytes', result.fileSize, 'ms', Date.now() - startedAt);
        job.resolve('completed');
        return;
      } catch (error) {
        lastError = error;
        if (error instanceof SaveError) {
          headersAttached = headersAttached || error.headersAttached;
          urlHost = urlHost ?? error.urlHost;
        }
        if (controller.signal.aborted) break;
      }
    }
    const status = controller.signal.aborted ? 'cancelled' : 'failed';
    const stage: SaveStage = lastError instanceof SaveError
      ? lastError.stage
      : lastError instanceof Error && /wi-fi/i.test(lastError.message) ? 'policy'
        : lastError instanceof Error && /space|storage|disk full/i.test(lastError.message) ? 'policy'
          : lastError instanceof Error && /checksum|incomplete|empty/i.test(lastError.message) ? 'verify'
            : 'transfer';
    const reason = lastError instanceof Error ? lastError.message : 'The download failed';
    const httpStatus = lastError instanceof SaveError ? lastError.httpStatus : null;
    const failureCode = stage === 'policy'
      ? (/wi-fi/i.test(reason) ? 'Wi-Fi unavailable' : 'Not enough storage')
      : httpStatus
        ? `HTTP ${httpStatus}`
        : stage === 'verify' ? 'File check failed' : 'Download failed';
    if (status === 'failed') {
      recordSaveFailure({
        at: Date.now(), trackId: track.id, title: track.title, stage,
        message: reason, httpStatus, headersAttached, urlHost,
        routesTried: [...transferReport.routesTried], resolvedBy,
        wifiOnly: this.wifiOnly(), onWifi: null,
      });
    }
    await this.library.set({ trackId: track.id, title: track.title, track: { ...track, audioUrl: undefined }, source: track.provider, status,
      error: status === 'failed' ? failureCode : undefined });
    job.resolve(status);
  }

  cancel(trackId: string): boolean {
    const job = this.jobs.get(trackId);
    if (!job) return false;
    job.controller.abort();
    const index = this.pending.indexOf(job);
    if (index >= 0) {
      this.pending.splice(index, 1);
      this.jobs.delete(trackId);
      void this.library.set({ trackId, title: job.track.title, track: { ...job.track, audioUrl: undefined }, source: job.track.provider, status: 'cancelled' })
        .finally(() => job.resolve('cancelled'));
    }
    return true;
  }

  pause(): void { this.paused = true; }
  resume(): void { this.paused = false; void this.pump(); }
  async cancelAll(): Promise<void> {
    const jobs = [...this.jobs.values()];
    for (const job of jobs) this.cancel(job.track.id);
    await Promise.all(jobs.map((job) => job.promise));
  }
  get activeCount(): number { return this.active; }
  get queuedCount(): number { return this.pending.length; }
  get isPaused(): boolean { return this.paused; }
}
