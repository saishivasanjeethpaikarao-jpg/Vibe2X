import React, { useCallback, useEffect, useRef, useState } from 'react';
import { readJson, writeJson } from '../../core/storage';
import { PermissionSheet } from './PermissionSheet';
import { needsAttention, readPermissionReports } from '../../features/permissions/permissions';

const DISMISSED_AT = 'permissions.dismissedAt';
const REMIND_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Asks on launch, once, for anything still missing.
 *
 * This covers the install he actually has: earlier builds never declared the
 * notification permission, so Android has no prompt to show and would never
 * raise one by itself. The sheet is the prompt, and when Android refuses to
 * ask again the sheet becomes the route to the settings screen that can.
 */
export function PermissionGate() {
  const [visible, setVisible] = useState(false);
  const decided = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Late enough that the launch animation is over and the app behind the
    // sheet is a real app, not a splash.
    const timer = setTimeout(async () => {
      const reports = await readPermissionReports();
      if (cancelled || decided.current) return;
      if (!needsAttention(reports).length) return;
      const dismissedAt = await readJson<number>(DISMISSED_AT, 0);
      if (dismissedAt && Date.now() - dismissedAt < REMIND_AFTER_MS) return;
      decided.current = true;
      setVisible(true);
    }, 2200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  const close = useCallback(() => {
    setVisible(false);
    void writeJson(DISMISSED_AT, Date.now());
  }, []);

  return <PermissionSheet visible={visible} onClose={close} />;
}
