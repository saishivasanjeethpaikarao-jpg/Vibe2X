import {
  readJson,
  writeJson,
  writeJsonDebounced,
  writeJsonThrottled,
  removeKey,
  STORAGE_KEYS,
} from '../core/storage';
import { appErrorWithMessage } from '../core/errors';
import { Playlist, Track } from '../core/types';
import { getListenHistory, logPlay, clearListenHistory, batchLogPlays, HistoryEntry } from '../core/lie';
import { addSearchHistory, normalizeSearchHistory, removeSearchHistory } from '../core/searchHistory';
import { DEFAULT_MUSIC_PREFERENCES, MusicPreferences, normalizeMusicPreferences } from '../core/musicPreferences';

export { HistoryEntry };
export type Gender = 'male' | 'female' | 'unspecified';

export type UserProfile = {
  name: string;
  gender: Gender;
  /** A picture the user picked, copied into the app's own storage. Empty means none. */
  avatarUri: string;
  /** True once the user has been through Get Started. */
  completed: boolean;
};

export const DEFAULT_PROFILE: UserProfile = {
  name: '',
  gender: 'unspecified',
  avatarUri: '',
  completed: false,
};

export type AppSettings = {
  /** Local-only profile captured by Get Started. */
  profile: UserProfile;
  /** User-supplied playback resolver endpoints. */
  resolverEndpoints: { url: string; kind: 'invidious' | 'piped' | 'custom' }[];
  volume: number;
  /** Skip music videos in favour of official audio where both exist. */
  preferAudioOnly: boolean;
  /** Keep the queue rolling with related tracks when it runs out. */
  autoplayRelated: boolean;
  musicPreferences: MusicPreferences;
  /** Optional remote ranking; deterministic Smart Continue works without it. */
  aiRecommendationsEnabled: boolean;
  /** Named accent from the settings grid. */
  accentName: 'acid' | 'violet' | 'amber' | 'crimson';
  /** Pure-black ground for OLED panels. */
  amoledBlack: boolean;
  /** Take the accent from the current cover instead of the grid. */
  dynamicColour: boolean;
  wifiOnlyDownloads: boolean;
  /**
   * The native media card. Off means the expo-audio session, exactly as it was.
   * The switch exists so he can flip back with one tap if the new card
   * misbehaves on his phone.
   */
  nativeMediaCard: boolean;
  /**
   * The native player. Off means expo-audio owns playback, exactly as it does
   * today. The switch exists because the audio path can only be proven on his
   * phone, and he needs one tap back to what already works.
   */
  nativePlayback: boolean;
  offlineMode: boolean;
  /** Where the app looks for a newer build. Empty falls back to the built-in address. */
  updateManifestUrl: string;
  updateLastCheckedAt: number;
  /** The switch that turns automatic update checks off. */
  updateChecksEnabled: boolean;
  /** A version the user chose to skip, so the prompt does not return for it. */
  updateSkippedVersion: string;
  /**
   * Tracks he excluded from his taste profile. One list, used by Home picks
   * and by autoplay fills alike: if the two ever disagreed about what is
   * excluded, the exclusion would not mean anything.
   */
  excludedFromTaste: string[];
  /**
   * Which set of defaults this file of settings has already been through.
   *
   * Stored settings are a snapshot of the build that last wrote them, so a
   * default that changes later would never reach anyone who already has a
   * file: their old value is on disk and wins. This number is how a default
   * change reaches them once, and only once, without touching an explicit
   * choice made after it.
   */
  settingsDefaultsVersion: number;
};

/**
 * Bumped when a stored default has to change for people who already have
 * settings on disk. Version 1 moves the app onto its own player and its own
 * card; a later default change bumps this again and adds its own step in
 * mergeStoredSettings.
 */
export const SETTINGS_DEFAULTS_VERSION = 1;

export const DEFAULT_SETTINGS: AppSettings = {
  profile: DEFAULT_PROFILE,
  resolverEndpoints: [],
  volume: 1,
  preferAudioOnly: true,
  autoplayRelated: true,
  musicPreferences: DEFAULT_MUSIC_PREFERENCES,
  aiRecommendationsEnabled: true,
  accentName: 'acid',
  amoledBlack: false,
  dynamicColour: false,
  wifiOnlyDownloads: true,
  nativeMediaCard: true,
  nativePlayback: true,
  offlineMode: false,
  updateManifestUrl: '',
  updateLastCheckedAt: 0,
  updateChecksEnabled: true,
  updateSkippedVersion: '',
  excludedFromTaste: [],
  settingsDefaultsVersion: SETTINGS_DEFAULTS_VERSION,
};

export type SavedPlaybackState = {
  trackId: string | null;
  position: number;
};

const MAX_RECENTS = 50;
/** History is a log, so it is bounded by count rather than de-duplicated. */
const MAX_HISTORY = 300;

/**
 * All locally-persisted user data: liked songs, playlists, recents, settings.
 * There is no remote database and no account -- this is the whole library.
 */
/**
 * Stored tracks are data, not truth: a record written by an older build, or a
 * half-written one, can arrive without an artist, and every list in the app
 * reads `track.artist.name` on render. Filtering unusable rows and filling the
 * artist keeps one bad row from taking a screen down with it.
 */
function isUsableTrack(track: Track | null | undefined): track is Track {
  const candidate = track as Track | null | undefined;
  return Boolean(candidate && typeof candidate === 'object' && typeof candidate.id === 'string' && candidate.id.length > 0);
}

function withArtist(track: Track): Track {
  const artist = track.artist;
  if (artist && typeof artist === 'object' && typeof artist.name === 'string') return track;
  return { ...track, artist: { id: 'unknown-artist', name: 'Unknown artist', imageUrl: '' } };
}

/**
 * The stored file plus this build's defaults.
 *
 * Stored values win, so a choice he made is never overwritten. The exception
 * is a defaults version the file has not been through yet: then the defaults
 * for that version are adopted once, and the stamp is raised so the adoption
 * cannot happen again.
 */
export function mergeStoredSettings(stored: Partial<AppSettings>): { settings: AppSettings; adoptedNewDefaults: boolean } {
  const storedVersion = typeof stored.settingsDefaultsVersion === 'number' ? stored.settingsDefaultsVersion : 0;
  const adoptedNewDefaults = storedVersion < SETTINGS_DEFAULTS_VERSION;
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...stored,
    profile: { ...DEFAULT_PROFILE, ...(stored.profile ?? {}) },
    musicPreferences: normalizeMusicPreferences(stored.musicPreferences),
    // On unless it was explicitly turned off. The provider behind the
    // recommendation service is on a free tier and every call is best
    // effort, so this cannot bill anyone or break a fill.
    aiRecommendationsEnabled: stored.aiRecommendationsEnabled !== false,
    // On unless he turned it off. Both are now the app's own player and its
    // own card, and the fallback is one tap away in Settings. A file that
    // predates this version has the old defaults written into it by an update
    // check, not by a choice, so it is moved over once.
    nativeMediaCard: adoptedNewDefaults ? true : stored.nativeMediaCard !== false,
    nativePlayback: adoptedNewDefaults ? true : stored.nativePlayback !== false,
    accentName: (['acid', 'violet', 'amber', 'crimson'] as const).includes(stored.accentName as never)
      ? (stored.accentName as 'acid' | 'violet' | 'amber' | 'crimson')
      : 'acid',
    amoledBlack: stored.amoledBlack === true,
    dynamicColour: stored.dynamicColour === true,
    settingsDefaultsVersion: SETTINGS_DEFAULTS_VERSION,
  };
  return { settings, adoptedNewDefaults };
}

class LibraryServiceImpl {
  private liked: Track[] = [];
  private likedIds = new Set<string>();
  private playlists: Playlist[] = [];
  private recents: Track[] = [];
  private history: HistoryEntry[] = [];
  private importedTracks: Track[] = [];

  getBackup(): string {
    return JSON.stringify({
      liked: this.liked,
      playlists: this.playlists,
      recents: this.recents,
      history: this.history,
      settings: this.settings,
    });
  }

  /**
   * Notified whenever library data changes from OUTSIDE the React hook --
   * playback records listens and plays, which the UI must see without
   * waiting for an app reload.
   */
  private changeListeners = new Set<() => void>();
  private settings: AppSettings = { ...DEFAULT_SETTINGS };
  private searchHistory: string[] = [];

  /**
   * The in-flight load, shared by every caller.
   *
   * A boolean guard is not enough here: it would have to be set before the
   * reads finish, so a second caller arriving mid-load would be told loading
   * was done and would read defaults. Handing everyone the same promise means
   * they all wait for the same completed state.
   */
  private loadPromise: Promise<void> | null = null;

  load(): Promise<void> {
    if (!this.loadPromise) {
      // A rejection is not an answer. Cached, it left the library on its
      // defaults for the life of the process: no liked songs, no playlists,
      // and nothing said. Clearing it lets the next caller try again.
      this.loadPromise = this.performLoad().catch((error: unknown) => {
        this.loadPromise = null;
        throw error;
      });
    }
    return this.loadPromise;
  }

  private async performLoad(): Promise<void> {

    const [liked, playlists, recents, settings, listenHistoryRaw, searchHistoryRaw, importedTracks] = await Promise.all([
      readJson<Track[]>(STORAGE_KEYS.likedTracks, []),
      readJson<Playlist[]>(STORAGE_KEYS.playlists, []),
      readJson<Track[]>(STORAGE_KEYS.recentlyPlayed, []),
      readJson<Partial<AppSettings>>(STORAGE_KEYS.settings, {}),
      readJson<HistoryEntry[]>(STORAGE_KEYS.history, []),
      readJson<string[]>(STORAGE_KEYS.searchHistory, []),
      readJson<Track[]>(STORAGE_KEYS.localImports, []),
    ]);

    this.liked = Array.isArray(liked) ? liked.filter(isUsableTrack).map(withArtist) : [];
    this.likedIds = new Set(this.liked.map((t) => t.id));
    this.playlists = Array.isArray(playlists)
      ? playlists
        .filter((playlist) => Boolean(playlist && typeof playlist === 'object'))
        .map((playlist) => ({
          ...playlist,
          tracks: Array.isArray(playlist?.tracks) ? playlist.tracks.filter(isUsableTrack).map(withArtist) : [],
        }))
      : [];
    this.recents = Array.isArray(recents) ? recents : [];
    const stored = settings ?? {};
    const merged = mergeStoredSettings(stored);
    this.settings = merged.settings;
    if (merged.adoptedNewDefaults) {
      // Write the stamp now. Without this, a switch he turns off after this
      // launch would be flipped back on by the same migration next launch,
      // because the file would still say it had never been through it.
      await writeJson(STORAGE_KEYS.settings, this.settings);
    }
    this.searchHistory = normalizeSearchHistory(Array.isArray(searchHistoryRaw) ? searchHistoryRaw : []);
    this.importedTracks = Array.isArray(importedTracks) ? importedTracks : [];
    
    // SQLite Migration for Listening Intelligence Engine (Phase 4)
    const legacyHistory = Array.isArray(listenHistoryRaw) ? listenHistoryRaw : [];
    if (legacyHistory.length > 0) {
      await batchLogPlays(legacyHistory);
      await removeKey(STORAGE_KEYS.history);
    }
    
    // Load history from SQLite
    this.history = await getListenHistory(MAX_HISTORY);
  }

  /** Subscribe to out-of-band changes. Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.changeListeners.add(listener);
    return () => {
      this.changeListeners.delete(listener);
    };
  }

  private notifyChanged(): void {
    for (const listener of this.changeListeners) listener();
  }

  // ---- liked songs ------------------------------------------------------

  // ---- imported device files -------------------------------------------

  /** Files the user picked from storage and kept inside the app. */
  getImportedTracks(): Track[] {
    return [...this.importedTracks];
  }

  async addImportedTracks(tracks: Track[]): Promise<Track[]> {
    if (!tracks.length) return this.getImportedTracks();
    const byId = new Map(this.importedTracks.map((track) => [track.id, track]));
    for (const track of tracks) byId.set(track.id, stripStream(track));
    this.importedTracks = [...byId.values()];
    await writeJson(STORAGE_KEYS.localImports, this.importedTracks);
    this.notifyChanged();
    return this.getImportedTracks();
  }

  async removeImportedTrack(id: string): Promise<boolean> {
    const next = this.importedTracks.filter((track) => track.id !== id);
    if (next.length === this.importedTracks.length) return false;
    this.importedTracks = next;
    await writeJson(STORAGE_KEYS.localImports, this.importedTracks);
    this.notifyChanged();
    return true;
  }

  getLiked(): Track[] {
    return [...this.liked];
  }

  isLiked(trackId: string): boolean {
    return this.likedIds.has(trackId);
  }

  /** Returns the new liked state. */
  toggleLike(track: Track): boolean {
    if (this.likedIds.has(track.id)) {
      this.likedIds.delete(track.id);
      this.liked = this.liked.filter((t) => t.id !== track.id);
      this.persistLiked();
      return false;
    }

    this.likedIds.add(track.id);
    // Newest first, matching how the UI lists them.
    this.liked = [stripStream(track), ...this.liked];
    this.persistLiked();
    return true;
  }

  private persistLiked(): void {
    writeJsonDebounced(STORAGE_KEYS.likedTracks, this.liked, 400);
  }

  // ---- playlists --------------------------------------------------------

  getPlaylists(): Playlist[] {
    return [...this.playlists];
  }

  getPlaylist(id: string): Playlist | undefined {
    return this.playlists.find((p) => p.id === id);
  }

  createPlaylist(
    name: string,
    options: {
      description?: string;
      creator?: string;
      coverImageUrl?: string;
      tracks?: Track[];
      source?: Playlist['source'];
    } = {}
  ): Playlist {
    const now = Date.now();
    const tracks = (options.tracks ?? []).map(stripStream);

    const playlist: Playlist = {
      id: `local:${now}:${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim() || 'New Playlist',
      description: options.description ?? '',
      creator: options.creator ?? 'You',
      coverImageUrl: options.coverImageUrl ?? tracks[0]?.albumImageUrl ?? '',
      tracks,
      source: options.source,
      createdAt: now,
      updatedAt: now,
    };

    this.playlists = [playlist, ...this.playlists];
    this.persistPlaylists();
    return playlist;
  }

  /**
   * Commit a fully prepared import in one write.
   *
   * The caller must resolve name/source collisions explicitly. This method
   * never merges or overwrites an existing local playlist.
   */
  createImportedPlaylist(
    name: string,
    tracks: Track[],
    source: NonNullable<Playlist['source']>,
    meta: { description?: string; creator?: string; coverImageUrl?: string } = {},
    options: { allowSourceCopy?: boolean } = {}
  ): Playlist {
    const cleanName = name.trim();
    if (!cleanName) {
      throw appErrorWithMessage('playlist_conflict', 'Choose a name for the imported playlist.');
    }

    const nameCollision = this.playlists.some(
      (playlist) => playlist.name.trim().toLocaleLowerCase() === cleanName.toLocaleLowerCase()
    );
    if (nameCollision) {
      throw appErrorWithMessage(
        'playlist_conflict',
        'A playlist with this name already exists. Choose another name.'
      );
    }

    const sourceCollision = this.playlists.find(
      (p) => p.source?.provider === source.provider && p.source?.browseId === source.browseId
    );
    if (sourceCollision && !options.allowSourceCopy) {
      throw appErrorWithMessage(
        'playlist_conflict',
        'This source playlist is already in your library. Create a named copy instead.'
      );
    }

    return this.createPlaylist(cleanName, { ...meta, tracks, source });
  }

  updatePlaylist(id: string, patch: Partial<Omit<Playlist, 'id' | 'createdAt'>>): void {
    this.playlists = this.playlists.map((p) =>
      p.id === id ? { ...p, ...patch, updatedAt: Date.now() } : p
    );
    this.persistPlaylists();
  }

  togglePinPlaylist(id: string): void {
    const playlist = this.getPlaylist(id);
    if (!playlist) return;
    this.updatePlaylist(id, { pinned: !playlist.pinned });
  }

  deletePlaylist(id: string): void {
    this.playlists = this.playlists.filter((p) => p.id !== id);
    this.persistPlaylists();
  }

  addToPlaylist(playlistId: string, tracks: Track | Track[]): void {
    const incoming = (Array.isArray(tracks) ? tracks : [tracks]).map(stripStream);
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return;

    const existing = new Set(playlist.tracks.map((t) => t.id));
    const fresh = incoming.filter((t) => !existing.has(t.id));
    if (!fresh.length) return;

    this.updatePlaylist(playlistId, { tracks: [...playlist.tracks, ...fresh] });
  }

  removeFromPlaylist(playlistId: string, trackId: string): void {
    const playlist = this.getPlaylist(playlistId);
    if (!playlist) return;

    this.updatePlaylist(playlistId, {
      tracks: playlist.tracks.filter((t) => t.id !== trackId),
    });
  }

  private persistPlaylists(): void {
    writeJsonDebounced(STORAGE_KEYS.playlists, this.playlists, 400);
  }

  // ---- recently played --------------------------------------------------

  getRecentlyPlayed(): Track[] {
    return [...this.recents];
  }

  recordPlay(track: Track): void {
    // Move to the front, dropping any earlier occurrence.
    this.recents = [stripStream(track), ...this.recents.filter((t) => t.id !== track.id)].slice(
      0,
      MAX_RECENTS
    );
    writeJsonDebounced(STORAGE_KEYS.recentlyPlayed, this.recents, 1000);
    this.notifyChanged();
  }

  // ---- playback position ------------------------------------------------

  async getSavedPlayback(): Promise<SavedPlaybackState> {
    return readJson<SavedPlaybackState>(STORAGE_KEYS.playbackState, {
      trackId: null,
      position: 0,
    });
  }

  savePlayback(trackId: string | null, position: number): void {
    writeJsonThrottled(
      STORAGE_KEYS.playbackState,
      { trackId, position: Math.floor(position) },
      2000
    );
  }

  // ---- search history ---------------------------------------------------

  getSearchHistory(): string[] {
    return [...this.searchHistory];
  }

  recordSearch(query: string): void {
    const q = query.trim();
    if (!q) return;

    this.searchHistory = addSearchHistory(this.searchHistory, q);
    writeJsonDebounced(STORAGE_KEYS.searchHistory, this.searchHistory, 1000);
    this.notifyChanged();
  }

  removeSearchHistory(query: string): void {
    this.searchHistory = removeSearchHistory(this.searchHistory, query);
    writeJsonDebounced(STORAGE_KEYS.searchHistory, this.searchHistory, 1000);
    this.notifyChanged();
  }

  clearSearchHistory(): void {
    this.searchHistory = [];
    void writeJson(STORAGE_KEYS.searchHistory, []);
    this.notifyChanged();
  }

  /**
   * Mark a playlist as recently accessed.
   *
   * Recency rides on the existing updatedAt field rather than a second list,
   * so a recently opened playlist surfaces as a playlist -- not flattened into
   * its individual tracks.
   */
  touchPlaylist(playlistId: string): void {
    const index = this.playlists.findIndex((p) => p.id === playlistId);
    if (index < 0) return; // 'liked' is synthetic and has no stored record

    this.playlists[index] = { ...this.playlists[index], updatedAt: Date.now() };
    writeJsonDebounced(STORAGE_KEYS.playlists, this.playlists, 800);
    this.notifyChanged();
  }

  // ---- listening history ------------------------------------------------

  getHistory(): HistoryEntry[] {
    return [...this.history];
  }

  /**
   * Record a real listen. Called only once a track has genuinely been playing
   * for a while -- tapping a track and skipping it immediately must not count.
   */
  recordListen(track: Track): HistoryEntry {
    const entry: HistoryEntry = {
      id: `${track.id}:${Date.now()}`,
      track: stripStream(track),
      playedAt: Date.now(),
    };

    this.history = [entry, ...this.history].slice(0, MAX_HISTORY);
    logPlay(entry).catch(console.error); // Fire and forget logging
    this.notifyChanged();
    return entry;
  }

  clearHistory(): void {
    this.history = [];
    clearListenHistory().catch(console.error);
    this.notifyChanged();
  }

  // ---- settings ---------------------------------------------------------

  getSettings(): AppSettings {
    return { ...this.settings };
  }

  getProfile(): UserProfile {
    return { ...this.settings.profile };
  }

  /** True once Get Started has been completed. */
  hasProfile(): boolean {
    return this.settings.profile.completed;
  }

  saveProfile(patch: Partial<UserProfile>): UserProfile {
    this.settings = {
      ...this.settings,
      profile: { ...this.settings.profile, ...patch },
    };
    void writeJson(STORAGE_KEYS.settings, this.settings);
    return this.getProfile();
  }

  updateSettings(patch: Partial<AppSettings>): AppSettings {
    this.settings = { ...this.settings, ...patch,
      musicPreferences: patch.musicPreferences ? normalizeMusicPreferences(patch.musicPreferences) : this.settings.musicPreferences,
    };
    void writeJson(STORAGE_KEYS.settings, this.settings);
    this.notifyChanged();
    return this.getSettings();
  }

  /** Add or remove a track from the taste exclusion list. */
  setTasteExcluded(trackId: string, excluded: boolean): AppSettings {
    const current = this.settings.excludedFromTaste ?? [];
    const next = excluded
      ? (current.includes(trackId) ? current : [...current, trackId])
      : current.filter((id) => id !== trackId);
    return this.updateSettings({ excludedFromTaste: next });
  }

  async saveUpdateSettings(
    patch: Partial<Pick<AppSettings, 'updateManifestUrl' | 'updateLastCheckedAt' | 'updateChecksEnabled' | 'updateSkippedVersion'>>,
  ): Promise<AppSettings> {
    this.settings = { ...this.settings, ...patch };
    await writeJson(STORAGE_KEYS.settings, this.settings);
    this.notifyChanged();
    return this.settings;
  }

  async saveMusicPreferences(patch: Partial<MusicPreferences>): Promise<MusicPreferences> {
    const previous = this.settings.musicPreferences;
    const next = normalizeMusicPreferences({ ...previous, ...patch, updatedAt: Date.now() });
    this.settings = { ...this.settings, musicPreferences: next };
    const saved = await writeJson(STORAGE_KEYS.settings, this.settings);
    if (!saved) {
      this.settings = { ...this.settings, musicPreferences: previous };
      // Replace the storage adapter's pending failed write as well; otherwise
      // a later flush could persist a choice that the UI reported as failed.
      await writeJson(STORAGE_KEYS.settings, this.settings);
      throw new Error('Could not save music preferences');
    }
    this.notifyChanged();
    return next;
  }
}

/**
 * Resolved stream URLs are host-bound and expire; persisting them would mean
 * restoring a library full of dead links.
 */
function stripStream(track: Track): Track {
  const { isAutoSuggested: _queueOnly, ...libraryTrack } = track;
  // MediaLibrary URIs identify on-device files and are required to replay a
  // saved local track. Only provider stream URLs are short-lived credentials.
  if (libraryTrack.provider === 'local') return libraryTrack;
  if (!libraryTrack.audioUrl) return libraryTrack;
  const { audioUrl, ...rest } = libraryTrack;
  return rest;
}

export const LibraryService = new LibraryServiceImpl();
