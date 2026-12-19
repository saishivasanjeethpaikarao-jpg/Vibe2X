import React, { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useLibrary } from '../../hooks/useLibrary';
import { LibraryService } from '../../services/LibraryService';
import { UpdatePrompt } from '../update/UpdatePrompt';
import {
  CHECK_INTERVAL_MS,
  FIRST_CHECK_DELAY_MS,
  checkForUpdate,
  currentBuild,
  downloadAndInstall,
  isWorthOffering,
  markChecked,
  subscribeUpdateRequest,
  shouldAutoCheck,
  skipVersion,
} from '../../features/appUpdate/updateService';
import { UpdateManifest } from '../../features/appUpdate/versionManifest';

/**
 * Checks for a newer build on launch and every few hours after that, and offers
 * it when it is newer than this build and has not been skipped.
 *
 * Every check runs off the render path, after the app is loaded, so it never
 * delays the first screen or playback.
 */
export function UpdateGate() {
  const { settings, isLoaded } = useLibrary();
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const url = settings.updateManifestUrl;
  const alive = useRef(true);
  const running = useRef(false);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const run = async (force = false) => {
    if (running.current) return;
    // A manual check is the user asking: it runs even with automatic checks off.
    if (!force && !LibraryService.getSettings().updateChecksEnabled) return;
    if (!force && !shouldAutoCheck()) return;
    running.current = true;
    try {
      const result = await checkForUpdate(url);
      if (!alive.current) return;
      markChecked();
      // A forced check always offers: the user asked for it, so a skip from an
      // earlier session does not hide it.
      if (result.status === 'available' && (force || isWorthOffering(result.manifest))) setManifest(result.manifest);
    } finally {
      running.current = false;
    }
  };

  useEffect(() => {
    if (!isLoaded) return;
    // Off the first screen's path: the app is already usable when this fires.
    const first = setTimeout(() => { void run(); }, FIRST_CHECK_DELAY_MS);
    const cadence = setInterval(() => { void run(); }, CHECK_INTERVAL_MS);
    const resume = AppState.addEventListener('change', (state) => { if (state === 'active') void run(); });
    const manual = subscribeUpdateRequest(() => { void run(true); });
    return () => { clearTimeout(first); clearInterval(cadence); resume.remove(); manual(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, url, settings.updateChecksEnabled]);

  if (!manifest) return null;
  return (
    <UpdatePrompt
      manifest={manifest}
      currentVersion={currentBuild().version}
      onDownload={() => downloadAndInstall(manifest)}
      onSkip={() => { skipVersion(manifest.buildNumber, manifest.version); setManifest(null); }}
      onDismiss={() => setManifest(null)}
    />
  );
}
