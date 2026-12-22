import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { RootNavigator } from './src/navigation/RootNavigator';
import { PlayerProvider, usePlayer } from './src/hooks/usePlayer';
import { LibraryProvider, useLibrary } from './src/hooks/useLibrary';
import { COLORS } from './src/constants/theme';
import { getPlatformInfo, isNoteNativeAvailable } from './modules/note-native';
import { LaunchExperience } from './src/components/liquid/LaunchExperience';
import { VibeTypographyProvider } from './src/components/brand/VibeTypography';
import { SnackbarProvider } from './src/components/common/SnackbarContext';
import { ThemeProvider } from './src/theme/ThemeProvider';
import { UpdateGate } from './src/components/update/UpdateGate';
import { PermissionGate } from './src/components/permissions/PermissionGate';
import { RoomsRoot } from './src/screens/rooms/RoomsRoot';
import { navigationRef } from './src/navigation/navigationRef';
import { launchRouteFromUrl } from './src/features/navigation/launchRoute';
import * as mediaSession from './modules/media-session';
import { registerMediaCardApi, registerNativeCardFailureHandler } from './src/playback/nativeMediaCard';
import { registerNativePlayer } from './src/playback/nativePlayer';
import { LibraryService } from './src/services/LibraryService';

// The native card, if this binary carries it. Registering here keeps `expo`
// out of the playback engine, which is loaded in tests and on web.
try {
  // If the card ever fails, this is what makes the switch stay off next launch.
  registerNativeCardFailureHandler(() => {
    LibraryService.updateSettings({ nativeMediaCard: false });
  });
  // The module's own player, behind the native playback switch. Registering it
  // here keeps the playback engine from importing the native module.
  registerNativePlayer({
    load: mediaSession.nativePlayerLoad,
    play: mediaSession.nativePlayerPlay,
    pause: mediaSession.nativePlayerPause,
    seek: mediaSession.nativePlayerSeek,
    stop: mediaSession.nativePlayerStop,
    setVolume: mediaSession.nativePlayerSetVolume,
    status: mediaSession.nativePlayerStatus,
    onStatus: mediaSession.onNativePlayerStatus,
    onTransport: mediaSession.onNativeTransportCommand,
    setNext: mediaSession.nativePlayerSetNext,
    clearNext: mediaSession.nativePlayerClearNext,
  });
  registerMediaCardApi(
    mediaSession.isMediaSessionAvailable()
      ? {
        isAvailable: mediaSession.isMediaSessionAvailable,
        publish: mediaSession.publishMediaCard,
        clear: mediaSession.clearMediaCard,
        state: mediaSession.readMediaCardState,
      }
      : null
  );
} catch {
  // A card that cannot be registered leaves the previous one in charge.
  registerMediaCardApi(null);
}
import { AppConnectionBar } from './src/components/common/AppConnectionBar';
import * as Linking from 'expo-linking';
import { openAudioUri } from './src/features/localImport/openAudioUri';

function AppShell() {
  const { isLoaded, loadError, reloadLibrary } = useLibrary();
  const { isReady: isPlayerReady } = usePlayer();
  const { playTrack } = usePlayer();
  const routedOnLaunch = useRef(false);

  // Home is the launch destination unless the media card asked for the player.
  // The icon never does. Nothing starts playing on either route.
  useEffect(() => {
    if (!isLoaded || !isPlayerReady || routedOnLaunch.current) return;
    routedOnLaunch.current = true;
    void Linking.getInitialURL()
      .then((url) => {
        if (launchRouteFromUrl(url) !== 'player') return;
        setTimeout(() => {
          if (navigationRef.isReady()) (navigationRef.navigate as (name: string) => void)('NowPlaying');
        }, 400);
      })
      .catch(() => undefined);
  }, [isLoaded, isPlayerReady]);

  // Android hands us an audio file as a VIEW intent. Play it instead of
  // opening to Home and ignoring it.
  useEffect(() => {
    const handle = (url: string | null) => {
      if (!url) return;
      void openAudioUri(url)
        .then((track) => {
          if (track) playTrack(track, { tracks: [track], label: 'Opened file' });
        })
        .catch(() => undefined);
    };
    void Linking.getInitialURL().then(handle).catch(() => undefined);
    const subscription = Linking.addEventListener('url', (event) => handle(event.url));
    return () => subscription.remove();
  }, [playTrack]);

  return (
    <View style={styles.webWrapper}>
      <View style={styles.appContainer}>
        <AppConnectionBar />
        {!!loadError && (
          <View style={styles.loadError} accessibilityRole="alert">
            <Text style={styles.loadErrorText}>{loadError}</Text>
            <TouchableOpacity onPress={reloadLibrary} accessibilityRole="button" accessibilityLabel="Try reading the library again">
              <Text style={styles.loadErrorAction}>Try again</Text>
            </TouchableOpacity>
          </View>
        )}
        <RootNavigator />
        <StatusBar style="light" />
        <LaunchExperience appReady={isLoaded && isPlayerReady} />
        <UpdateGate />
        <PermissionGate />
        <RoomsRoot />
      </View>
    </View>
  );
}

export default function App() {
  // Proof-of-connection for the Android native module. Dev-only, no UI impact.
  useEffect(() => {
    if (__DEV__) {
      console.log(
        '[NoteNative] available:',
        isNoteNativeAvailable(),
        'getPlatformInfo():',
        getPlatformInfo()
      );
    }
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <LibraryProvider>
          <ThemeProvider>
          <PlayerProvider>
            <SnackbarProvider>
              <VibeTypographyProvider><AppShell /></VibeTypographyProvider>
            </SnackbarProvider>
          </PlayerProvider>
          </ThemeProvider>
        </LibraryProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  loadError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: COLORS.background === '#000000' ? '#241014' : '#2a1418',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255,255,255,0.12)',
  },
  loadErrorText: { flex: 1, fontSize: 12, lineHeight: 17, color: '#f2dede' },
  loadErrorAction: { fontSize: 12, fontWeight: '600', color: '#ffffff' },
  webWrapper: {
    flex: 1,
    backgroundColor: '#000000', // Darker background for the empty space on desktop
    alignItems: 'center',
    justifyContent: 'center',
  },
  appContainer: {
    flex: 1,
    width: '100%',
    maxWidth: Platform.OS === 'web' ? 420 : '100%',
    maxHeight: Platform.OS === 'web' ? 900 : '100%',
    backgroundColor: COLORS.background,
    overflow: 'hidden',
    // Add subtle borders and rounded corners to look like a phone screen on Web
    borderWidth: Platform.OS === 'web' ? 1 : 0,
    borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: Platform.OS === 'web' ? 40 : 0,
  }
});
