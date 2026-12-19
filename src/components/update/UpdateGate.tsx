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
import { UpdateActionId, UpdatePhase, phaseAfterCheck, updateView } from '../../features/appUpdate/updateState';

/**
 * Checks for a newer build on launch and every few hours after that, and owns
 * the whole life of the update sheet: checking, offering, downloading,
 * handing off to the installer, and reporting that it finished.
 *
 * The sheet is only ever drawn from a phase, so it cannot offer an action that
 * does not apply. Every check runs off the render path, after the app is
 * loaded, so it never delays the first screen or playback.
 */
export function UpdateGate() {
  const { settings, isLoaded } = useLibrary();
  const [phase, setPhase] = useState<UpdatePhase>('not-checked');
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [reason, setReason] = useState<string | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const url = settings.updateManifestUrl;
  const alive = useRef(true);
  const running = useRef(false);
  const phaseRef = useRef<UpdatePhase>('not-checked');
  const targetRef = useRef<UpdateManifest | null>(null);

  const go = (next: UpdatePhase) => {
    phaseRef.current = next;
    setPhase(next);
  };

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
    if (force) { setVisible(true); go('checking'); }
    try {
      const result = await checkForUpdate(url);
      if (!alive.current) return;
      markChecked();
      if (result.status === 'available') {
        // A forced check always offers: the user asked, so a skip from an
        // earlier session does not hide it.
        if (!force && !isWorthOffering(result.manifest)) {
          if (visible) go('up-to-date');
          return;
        }
        setManifest(result.manifest);
        targetRef.current = result.manifest;
        setReason(undefined);
        setVisible(true);
        go('update-available');
        return;
      }
      if (result.status === 'invalid') setReason(result.reason);
      if (force || visible) go(phaseAfterCheck(result));
    } finally {
      running.current = false;
    }
  };

  const startInstall = async () => {
    const target = targetRef.current;
    if (!target) return;
    setReason(undefined);
    setProgress(null);
    go('downloading');
    const opened = await downloadAndInstall(target, (ratio) => { if (alive.current) setProgress(ratio); });
    if (!alive.current) return;
    if (!opened) {
      setReason('Could not download the build. Check the connection and try again.');
      go('failed');
      return;
    }
    go('installing');
  };

  /** Returning from the installer is the only moment the answer is knowable. */
  const settleAfterInstaller = () => {
    const target = targetRef.current;
    if (phaseRef.current !== 'installing' || !target) return;
    const build = currentBuild();
    const installed = typeof target.buildNumber === 'number' && typeof build.buildNumber === 'number'
      ? build.buildNumber >= target.buildNumber
      : false;
    if (installed) {
      go('done');
      setManifest(null);
      targetRef.current = null;
      return;
    }
    // The installer was dismissed or the install failed: say so, and offer the
    // installer again rather than pretending the update is done.
    setReason('The install did not finish. Open the installer and confirm it.');
    go('ready-to-install');
  };

  useEffect(() => {
    if (!isLoaded) return;
    // Off the first screen's path: the app is already usable when this fires.
    const first = setTimeout(() => { void run(); }, FIRST_CHECK_DELAY_MS);
    const cadence = setInterval(() => { void run(); }, CHECK_INTERVAL_MS);
    const resume = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        settleAfterInstaller();
        void run();
      }
    });
    const manual = subscribeUpdateRequest(() => { void run(true); });
    return () => { clearTimeout(first); clearInterval(cadence); resume.remove(); manual(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, url, settings.updateChecksEnabled]);

  const view = updateView({
    phase,
    version: manifest?.version ?? targetRef.current?.version ?? '',
    currentVersion: currentBuild().version,
    currentBuild: currentBuild().buildNumber,
    targetBuild: manifest?.buildNumber ?? targetRef.current?.buildNumber,
    progress,
    reason,
  });

  const onAction = (action: UpdateActionId) => {
    switch (action) {
      case 'check':
        void run(true);
        return;
      case 'install':
        if (phase === 'ready-to-install') settleAfterInstaller();
        else void startInstall();
        return;
      case 'retry':
        void startInstall();
        return;
      case 'skip':
        if (manifest) skipVersion(manifest.buildNumber, manifest.version);
        setVisible(false);
        go('up-to-date');
        return;
      case 'dismiss':
        setVisible(false);
        return;
      case 'close':
        setVisible(false);
        if (phase !== 'done') go('not-checked');
        return;
    }
  };

  if (!visible) return null;
  return (
    <UpdatePrompt
      view={view}
      manifest={manifest}
      onAction={onAction}
      onDismiss={() => { setVisible(false); }}
    />
  );
}
