import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { readJson, writeJson } from '../../core/storage';

/**
 * The permissions this app actually needs at runtime, and their real state.
 *
 * Everything else in the manifest is install-time (INTERNET, WAKE_LOCK, the
 * foreground-service pair), which Android grants without asking. These two are
 * the only ones a person can refuse, and refusing them used to be silent: no
 * notification card, and a local library that simply looked empty.
 */

export const POST_NOTIFICATIONS = 'android.permission.POST_NOTIFICATIONS';

export type PermissionId = 'notifications' | 'audioFiles';

export type PermissionStatus = 'granted' | 'denied' | 'not-asked' | 'unsupported';

export type PermissionReport = {
  id: PermissionId;
  title: string;
  /** What it is for, in the user's terms. */
  why: string;
  /** What stops working without it. Shown when it is missing. */
  breaks: string;
  status: PermissionStatus;
  /** A request dialog can still appear. */
  canAsk: boolean;
  /** The system will not prompt again; only the settings screen can change it. */
  settingsOnly: boolean;
};

const ASKED_KEYS: Record<PermissionId, string> = {
  notifications: 'permissions.asked.notifications',
  audioFiles: 'permissions.asked.audioFiles',
};

const isAndroid13Plus = () => Platform.OS === 'android' && Number(Platform.Version) >= 33;

/**
 * Loaded on use, never at import. The media library module has no web
 * implementation and throws as it evaluates, which would take the whole app
 * down before a single screen drew.
 */
async function mediaLibrary(): Promise<typeof import('expo-media-library') | null> {
  try {
    return await import('expo-media-library');
  } catch {
    return null;
  }
}

type AskedRecord = 'asked' | 'never_again';

async function readAsked(id: PermissionId): Promise<AskedRecord | null> {
  return readJson<AskedRecord | null>(ASKED_KEYS[id], null);
}

async function writeAsked(id: PermissionId, value: AskedRecord): Promise<void> {
  await writeJson(ASKED_KEYS[id], value);
}

/** Notification state, without prompting. */
export async function notificationReport(): Promise<PermissionReport> {
  const base = {
    id: 'notifications' as const,
    title: 'Notifications',
    why: 'Shows what is playing, with the cover and the controls, on the lock screen and in the notification shade.',
    breaks: 'Without it the music keeps playing but there is no card to pause, skip or see the song from the lock screen.',
  };

  if (Platform.OS !== 'android') {
    return { ...base, status: 'unsupported', canAsk: false, settingsOnly: false };
  }
  if (!isAndroid13Plus()) {
    // Granted at install on Android 12 and below.
    return { ...base, status: 'granted', canAsk: false, settingsOnly: false };
  }

  let granted = false;
  try {
    granted = await PermissionsAndroid.check(POST_NOTIFICATIONS as never);
  } catch {
    return { ...base, status: 'unsupported', canAsk: false, settingsOnly: false };
  }
  if (granted) return { ...base, status: 'granted', canAsk: false, settingsOnly: false };

  const asked = await readAsked('notifications');
  return {
    ...base,
    status: asked ? 'denied' : 'not-asked',
    canAsk: asked !== 'never_again',
    settingsOnly: asked === 'never_again',
  };
}

/** Local audio state, without prompting. */
export async function audioFilesReport(): Promise<PermissionReport> {
  const base = {
    id: 'audioFiles' as const,
    title: 'Music and audio files',
    why: 'Reads the songs already on this phone so they can play and appear in Local Music.',
    breaks: 'Without it your own audio files never appear, and nothing says why.',
  };

  if (Platform.OS === 'web') {
    return { ...base, status: 'unsupported', canAsk: false, settingsOnly: false };
  }

  const MediaLibrary = await mediaLibrary();
  if (!MediaLibrary) return { ...base, status: 'unsupported', canAsk: false, settingsOnly: false };

  try {
    const current = await MediaLibrary.getPermissionsAsync(false, ['audio']);
    if (current.granted) return { ...base, status: 'granted', canAsk: false, settingsOnly: false };
    const asked = await readAsked('audioFiles');
    const canAsk = current.canAskAgain !== false;
    return {
      ...base,
      status: asked || current.status === 'denied' ? 'denied' : 'not-asked',
      canAsk,
      settingsOnly: !canAsk,
    };
  } catch {
    return { ...base, status: 'unsupported', canAsk: false, settingsOnly: false };
  }
}

export async function readPermissionReports(): Promise<PermissionReport[]> {
  return Promise.all([notificationReport(), audioFilesReport()]);
}

/** Ask for one permission. Returns the state after the answer. */
export async function requestPermission(id: PermissionId): Promise<PermissionStatus> {
  if (id === 'notifications') {
    if (!isAndroid13Plus()) return Platform.OS === 'android' ? 'granted' : 'unsupported';
    try {
      const result = await PermissionsAndroid.request(POST_NOTIFICATIONS as never, {
        title: 'Show what is playing',
        message:
          'Vibe2X puts the song, the cover and the controls on your lock screen and in the notification shade.',
        buttonPositive: 'Allow',
        buttonNegative: 'Not now',
      });
      const granted = result === PermissionsAndroid.RESULTS.GRANTED;
      await writeAsked(id, granted ? 'asked' : result === 'never_ask_again' ? 'never_again' : 'asked');
      return granted ? 'granted' : 'denied';
    } catch {
      return 'denied';
    }
  }

  const MediaLibrary = await mediaLibrary();
  if (!MediaLibrary) return 'unsupported';

  try {
    const result = await MediaLibrary.requestPermissionsAsync(false, ['audio']);
    await writeAsked(id, result.granted ? 'asked' : result.canAskAgain === false ? 'never_again' : 'asked');
    return result.granted ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/**
 * Ask for everything that still can be asked, in one sequence. Already granted
 * and permanently refused ones are skipped: re-requesting a refused permission
 * does nothing visible, and pretending otherwise is what leaves a person
 * tapping a button that never responds.
 */
export async function requestMissingPermissions(): Promise<PermissionReport[]> {
  const before = await readPermissionReports();
  for (const report of before) {
    if (report.status === 'granted' || report.status === 'unsupported') continue;
    if (!report.canAsk) continue;
    await requestPermission(report.id);
  }
  return readPermissionReports();
}

/** The one screen that can change a refused permission. */
export async function openPermissionSettings(): Promise<void> {
  try {
    await Linking.openSettings();
  } catch {
    // Nothing else to offer: the app cannot grant itself a permission.
  }
}

export function permissionStatusLabel(report: PermissionReport): string {
  switch (report.status) {
    case 'granted': return 'Allowed';
    case 'not-asked': return 'Not asked yet';
    case 'denied':
      return report.settingsOnly ? 'Blocked · only Android settings can change it' : 'Blocked';
    case 'unsupported': return 'Not needed on this device';
  }
}

export function needsAttention(reports: PermissionReport[]): PermissionReport[] {
  return reports.filter((report) => report.status === 'not-asked' || report.status === 'denied');
}
