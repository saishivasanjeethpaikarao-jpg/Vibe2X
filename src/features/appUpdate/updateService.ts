import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import { LibraryService } from '../../services/LibraryService';
import { evaluateUpdate, isHttpsUrl, UpdateCheck, UpdateManifest } from './versionManifest';

const TIMEOUT_MS = 8000;
/** One automatic check a day is plenty for a sideloaded build. */
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

export function currentBuild(): { version: string; buildNumber?: number } {
  const config = Constants.expoConfig;
  const nativeBuild = Constants.platform?.android?.versionCode ?? Constants.platform?.ios?.buildNumber;
  return {
    version: config?.version ?? '0.0.0',
    buildNumber: typeof nativeBuild === 'number' ? nativeBuild : undefined,
  };
}

/** Checks the manifest the user configured. Never throws; every failure is reported. */
export async function checkForUpdate(manifestUrl: string): Promise<UpdateCheck> {
  const url = manifestUrl.trim();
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

export function shouldAutoCheck(): boolean {
  const last = LibraryService.getSettings().updateLastCheckedAt ?? 0;
  return Date.now() - last > CHECK_INTERVAL_MS;
}

export function markChecked(): void {
  void LibraryService.saveUpdateSettings({ updateLastCheckedAt: Date.now() });
}

/**
 * Hands the APK to the system. Android shows its own installer prompt; the app
 * never claims to install anything itself.
 */
export async function openDownload(manifest: UpdateManifest): Promise<boolean> {
  if (!isHttpsUrl(manifest.downloadUrl)) return false;
  try {
    await Linking.openURL(manifest.downloadUrl);
    return true;
  } catch {
    return false;
  }
}
