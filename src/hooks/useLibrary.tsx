import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  ReactNode,
} from 'react';
import { Playlist, Track } from '../core/types';
import { MusicPreferences } from '../core/musicPreferences';
import { endpointSource } from '../providers/stream/StreamResolver';
import {
  AppSettings,
  HistoryEntry,
  LibraryService,
  UserProfile,
} from '../services/LibraryService';

type LibraryContextType = {
  liked: Track[];
  playlists: Playlist[];
  recentlyPlayed: Track[];
  /** Listening log, newest first. */
  history: HistoryEntry[];
  clearHistory: () => void;
  /** Mark a playlist as recently accessed, so it sorts to the top. */
  touchPlaylist: (playlistId: string) => void;
  settings: AppSettings;
  isLoaded: boolean;
  /** Set when the stored library could not be read. The app still opens. */
  loadError: string | null;
  /** Try the load again after a failure. */
  reloadLibrary: () => void;

  isLiked: (trackId: string) => boolean;
  toggleLike: (track: Track) => void;

  createPlaylist: (name: string, tracks?: Track[]) => Playlist;
  deletePlaylist: (id: string) => void;
  renamePlaylist: (id: string, name: string) => void;
  togglePinPlaylist: (id: string) => void;
  addToPlaylist: (playlistId: string, tracks: Track | Track[]) => void;
  removeFromPlaylist: (playlistId: string, trackId: string) => void;

  createImportedPlaylist: (
    name: string,
    tracks: Track[],
    source: NonNullable<Playlist['source']>,
    meta?: { description?: string; creator?: string; coverImageUrl?: string },
    options?: { allowSourceCopy?: boolean }
  ) => Playlist;

  updateSettings: (patch: Partial<AppSettings>) => void;
  saveMusicPreferences: (patch: Partial<MusicPreferences>) => Promise<MusicPreferences>;

  /** Local-only profile from Get Started. */
  profile: UserProfile;
  saveProfile: (patch: Partial<UserProfile>) => void;

  /** The synthetic "Liked Songs" playlist the UI shows alongside real ones. */
  likedPlaylist: Playlist;
};

const LibraryContext = createContext<LibraryContextType | undefined>(undefined);

export const LibraryProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [liked, setLiked] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [recentlyPlayed, setRecentlyPlayed] = useState<Track[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [settings, setSettings] = useState<AppSettings>(LibraryService.getSettings());
  const [isLoaded, setIsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  /**
   * Publish the library, but only the parts that changed.
   *
   * The player notifies this hook on every track start, and the old version
   * replaced all five collections with fresh arrays each time. Every consumer
   * re-rendered and Home rescanned the whole library while the JS thread was
   * also supposed to answer the media card's play and pause. Comparing ids is
   * cheap and stops the rescan when nothing about the collection changed.
   */
  const lastSync = useRef<{ liked: string[]; playlists: string[]; recents: string[]; history: string[]; settings: string }>({
    liked: [], playlists: [], recents: [], history: [], settings: '',
  });
  const sync = useCallback(() => {
    const ids = (items: { id: string }[]) => items.map((item) => item.id);
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((id, index) => id === b[index]);

    const liked = LibraryService.getLiked();
    if (!same(lastSync.current.liked, ids(liked))) {
      lastSync.current.liked = ids(liked);
      setLiked(liked);
    }
    const playlists = LibraryService.getPlaylists();
    const playlistKey = playlists.map((playlist) => `${playlist.id}:${playlist.tracks.length}:${playlist.name}:${playlist.updatedAt ?? ''}`);
    if (!same(lastSync.current.playlists, playlistKey)) {
      lastSync.current.playlists = playlistKey;
      setPlaylists(playlists);
    }
    const recents = LibraryService.getRecentlyPlayed();
    if (!same(lastSync.current.recents, ids(recents))) {
      lastSync.current.recents = ids(recents);
      setRecentlyPlayed(recents);
    }
    const history = LibraryService.getHistory();
    if (!same(lastSync.current.history, ids(history))) {
      lastSync.current.history = ids(history);
      setHistory(history);
    }
    const settings = LibraryService.getSettings();
    const settingsKey = JSON.stringify(settings);
    if (settingsKey !== lastSync.current.settings) {
      lastSync.current.settings = settingsKey;
      setSettings(settings);
    }
  }, []);

  const touchPlaylist = useCallback(
    (playlistId: string) => {
      LibraryService.touchPlaylist(playlistId);
      sync();
    },
    [sync]
  );

  const clearHistory = useCallback(() => {
    LibraryService.clearHistory();
    sync();
  }, [sync]);

  const saveProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      LibraryService.saveProfile(patch);
      sync();
    },
    [sync]
  );

  // Playback writes recents and listening history directly on the service;
  // without this the History tab would only update after an app reload.
  useEffect(() => LibraryService.subscribe(sync), [sync]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      // The app opens whatever happens here. A rejected load used to leave
      // `isLoaded` false forever, and the launch overlay renders until it is
      // true, so one unreadable row meant the logo and nothing else on every
      // start, with no message and no way out but clearing app data.
      try {
        await LibraryService.load();
        if (!cancelled) setLoadError(null);
      } catch (error) {
        if (!cancelled) {
          setLoadError(
            error instanceof Error && error.message
              ? `Your library could not be read (${error.message}). Some songs and playlists may be missing.`
              : 'Your library could not be read. Some songs and playlists may be missing.'
          );
        }
      }
      if (cancelled) return;

      sync();
      setIsLoaded(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [sync, loadAttempt]);

  const reloadLibrary = useCallback(() => {
    setLoadError(null);
    setLoadAttempt((attempt) => attempt + 1);
  }, []);

  /**
   * Recents are written by the player, not by this hook, so poll them while
   * the app is open. Cheap: it reads an in-memory array.
   */
  useEffect(() => {
    const timer = setInterval(() => {
      const latest = LibraryService.getRecentlyPlayed();
      setRecentlyPlayed((prev) =>
        prev.length === latest.length && prev[0]?.id === latest[0]?.id ? prev : latest
      );
    }, 2000);

    return () => clearInterval(timer);
  }, []);

  const isLiked = useCallback(
    (trackId: string) => liked.some((t) => t.id === trackId),
    [liked]
  );

  const toggleLike = useCallback(
    (track: Track) => {
      LibraryService.toggleLike(track);
      sync();
    },
    [sync]
  );

  const createPlaylist = useCallback(
    (name: string, tracks?: Track[]) => {
      const playlist = LibraryService.createPlaylist(name, { tracks });
      sync();
      return playlist;
    },
    [sync]
  );

  const deletePlaylist = useCallback(
    (id: string) => {
      LibraryService.deletePlaylist(id);
      sync();
    },
    [sync]
  );

  const togglePinPlaylist = useCallback(
    (id: string) => {
      LibraryService.togglePinPlaylist(id);
      sync();
    },
    [sync]
  );

  const renamePlaylist = useCallback(
    (id: string, name: string) => {
      LibraryService.updatePlaylist(id, { name });
      sync();
    },
    [sync]
  );

  const addToPlaylist = useCallback(
    (playlistId: string, tracks: Track | Track[]) => {
      LibraryService.addToPlaylist(playlistId, tracks);
      sync();
    },
    [sync]
  );

  const removeFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      LibraryService.removeFromPlaylist(playlistId, trackId);
      sync();
    },
    [sync]
  );

  const createImportedPlaylist = useCallback(
    (
      name: string,
      tracks: Track[],
      source: NonNullable<Playlist['source']>,
      meta: { description?: string; creator?: string; coverImageUrl?: string } = {},
      options: { allowSourceCopy?: boolean } = {}
    ) => {
      const playlist = LibraryService.createImportedPlaylist(name, tracks, source, meta, options);
      sync();
      return playlist;
    },
    [sync]
  );

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const updated = LibraryService.updateSettings(patch);
    setSettings(updated);

    // Endpoint changes must reach the resolver immediately.
    if (patch.resolverEndpoints) {
      endpointSource.setEndpoints(updated.resolverEndpoints);
    }
  }, []);
  const saveMusicPreferences = useCallback((patch: Partial<MusicPreferences>) => LibraryService.saveMusicPreferences(patch), []);

  /**
   * "Liked Songs" is presented as a playlist but is really the liked list, so
   * it is derived rather than stored twice.
   */
  const likedPlaylist = useMemo<Playlist>(
    () => ({
      id: 'liked',
      name: 'Liked Songs',
      description: 'The songs you love.',
      creator: 'You',
      coverImageUrl: 'liked_songs_gradient',
      tracks: liked,
      createdAt: 0,
      updatedAt: 0,
    }),
    [liked]
  );

  const value = useMemo<LibraryContextType>(
    () => ({
      liked,
      playlists,
      recentlyPlayed,
      history,
      clearHistory,
      touchPlaylist,
      settings,
      isLoaded,
      loadError,
      reloadLibrary,
      isLiked,
      toggleLike,
      createPlaylist,
      deletePlaylist,
      togglePinPlaylist,
      renamePlaylist,
      addToPlaylist,
      removeFromPlaylist,
      createImportedPlaylist,
      updateSettings,
      saveMusicPreferences,

      profile: settings.profile,
      saveProfile,
      likedPlaylist,
    }),
    [
      liked,
      playlists,
      recentlyPlayed,
      history,
      clearHistory,
      touchPlaylist,
      settings,
      isLoaded,
      isLiked,
      toggleLike,
      createPlaylist,
      deletePlaylist,
      togglePinPlaylist,
      renamePlaylist,
      addToPlaylist,
      removeFromPlaylist,
      createImportedPlaylist,
      updateSettings,
      saveMusicPreferences,
      saveProfile,
      likedPlaylist,
    ]
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
};

export const useLibrary = () => {
  const context = useContext(LibraryContext);
  if (context === undefined) {
    throw new Error('useLibrary must be used within a LibraryProvider');
  }
  return context;
};
