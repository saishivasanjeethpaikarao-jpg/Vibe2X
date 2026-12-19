import Constants from 'expo-constants';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Linking from 'expo-linking';
import { Platform } from 'react-native';
import { LibraryService } from '../../services/LibraryService';
import {
  evaluateUpdate,
  isHttpsUrl,
  resolveManifestUrl,
  shouldOfferVersion,
  UpdateCheck,
  UpdateManifest,
} from './versionManifest';

const TIMEOUT_MS = 8000;
/** Four hours: often enough to reach a friend the day a build lands, rare enough to stay quiet. */
export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000;
/** The first check waits for the app to settle, so it never competes with the first screen. */
export const FIRST_CHECK_DELAY_MS = 3000;

export function currentBuild(): { version: string; buildNumber?: number } {
  const config = Constants.expoConfig;
  const nativeBuild = Constants.platform?.android?.versionCode ?? Constants.platform?.ios?.buildNumber;
  return {
    version: config?.version ?? '0.0.0',
    buildNumber: typeof nativeBuild === 'number' ? nativeBuild : undefined,
  };
}

/** Checks the manifest. Never throws; every failure is reported. */
export async function checkForUpdate(manifestUrl: string): Promise<UpdateCheck> {
  const url = resolveManifestUrl(manifestUrl);
  if (!url) return { status: 'disabled' };
  if (!isHttpsUrl(url)) return { status: 'invalid', reason: 'The update address must be an https URL.' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!response.ok) return { status: 'invalid', reason: `The update address returned ${response.status}.` };
    const body = await response.json();
    return evaluateUpdate(body, currentBuild());
  } catch {
    return { status: 'invalid', reason: 'Could not reach the update address.' };
  } finally {
    clearTimeout(timer);
  }
}

/** Whether automatic checks are on and the interval has passed. */
export function shouldAutoCheck(): boolean {
  const settings = LibraryService.getSettings();
  if (settings.updateChecksEnabled === false) return false;
  if (!resolveManifestUrl(settings.updateManifestUrl)) return false;
  const last = settings.updateLastCheckedAt ?? 0;
  return Date.now() - last > CHECK_INTERVAL_MS;
}

export function markChecked(): void {
  void LibraryService.saveUpdateSettings({ updateLastCheckedAt: Date.now() });
}

/** The prompt is worth showing only for a version this user has not skipped. */
export function isWorthOffering(manifest: UpdateManifest): boolean {
  return shouldOfferVersion(manifest.version, LibraryService.getSettings().updateSkippedVersion);
}

export function skipVersion(version: string): void {
  void LibraryService.saveUpdateSettings({ updateSkippedVersion: version });
}

const APK_NAME = 'vibe2x-update.apk';

/**
 * Fetches the build and hands it to Android's installer.
 *
 * A sideloaded app cannot install itself: the file is downloaded here, then the
 * system installer opens on it and asks for the one confirmation tap. The
 * return value says only whether the installer was opened, never that anything
 * was installed.
 */
export async function downloadAndInstall(manifest: UpdateManifest): Promise<boolean> {
  if (!isHttpsUrl(manifest.downloadUrl)) return false;
  if (Platform.OS !== 'android') {
    try {
      await Linking.openURL(manifest.downloadUrl);
      return true;
    } catch {
      return false;
    }
  }
  try {
    const target = `${FileSystem.cacheDirectory ?? ''}${APK_NAME}`;
    const existing = await FileSystem.getInfoAsync(target);
    if (existing.exists) await FileSystem.deleteAsync(target, { idempotent: true });
    const downloaded = await FileSystem.downloadAsync(manifest.downloadUrl, target);
    if (downloaded.status !== 200) return false;
    const contentUri = await FileSystem.getContentUriAsync(downloaded.uri);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      // Grants the installer read access to the file the app just wrote.
      flags: 1,
      type: 'application/vnd.android.package-archive',
    });
    return true;
  } catch {
    return false;
  }
}
