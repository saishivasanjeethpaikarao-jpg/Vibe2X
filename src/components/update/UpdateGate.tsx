import React, { useEffect, useRef, useState } from 'react';
import { useLibrary } from '../../hooks/useLibrary';
import { UpdatePrompt } from '../update/UpdatePrompt';
import { checkForUpdate, currentBuild, markChecked, openDownload, shouldAutoCheck } from '../../features/appUpdate/updateService';
import { UpdateManifest } from '../../features/appUpdate/versionManifest';

/**
 * Runs the update check once a day when a manifest address is configured, and
 * shows the prompt when the manifest is newer than this build.
 */
export function UpdateGate() {
  const { settings, isLoaded } = useLibrary();
  const [manifest, setManifest] = useState<UpdateManifest | null>(null);
  const started = useRef(false);
  const url = settings.updateManifestUrl;

  useEffect(() => {
    if (!isLoaded || started.current || !url || !shouldAutoCheck()) return;
    started.current = true;
    let alive = true;
    void checkForUpdate(url).then((result) => {
      if (!alive) return;
      markChecked();
      if (result.status === 'available') setManifest(result.manifest);
    });
    return () => { alive = false; };
  }, [isLoaded, url]);

  if (!manifest) return null;
  return (
    <UpdatePrompt
      manifest={manifest}
      currentVersion={currentBuild().version}
      onDownload={() => openDownload(manifest)}
      onDismiss={() => setManifest(null)}
    />
  );
}
