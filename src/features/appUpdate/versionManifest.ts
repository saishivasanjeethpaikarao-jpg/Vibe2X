/**
 * Version manifest for a sideloaded build. Android will not let an app install
 * itself outside the Play Store, so the app can only tell the user a new build
 * exists and hand the download to the system.
 */
export type UpdateManifest = {
  version: string;
  buildNumber?: number;
  notes: string[];
  downloadUrl: string;
};

export type UpdateCheck =
  | { status: 'disabled' }
  | { status: 'current'; manifest: UpdateManifest }
  | { status: 'available'; manifest: UpdateManifest }
  | { status: 'invalid'; reason: string };

/**
 * The address the app checks on its own. Baked in at build time so nobody has
 * to paste anything; empty means this build ships with automatic checks off.
 */
export const DEFAULT_UPDATE_MANIFEST_URL =
  'https://vibe2x-updates.saishivasanjeethpaikarao.workers.dev/';

/** The address to check: an address the user typed wins over the built-in one. */
export function resolveManifestUrl(configured: string | undefined | null): string {
  const trimmed = (configured ?? '').trim();
  return trimmed || DEFAULT_UPDATE_MANIFEST_URL;
}

/**
 * A version the user skipped stays skipped until a newer one appears, so the
 * prompt does not return on every launch.
 */
export function shouldOfferVersion(version: string, skippedVersion: string | undefined | null): boolean {
  const skipped = (skippedVersion ?? '').trim();
  if (!skipped) return true;
  return compareVersions(version, skipped) > 0;
}

export const isHttpsUrl = (value: string): boolean => {
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:';
  } catch {
    return false;
  }
};

/** Dotted numeric compare: 0.2.1 > 0.2.0, 0.10 > 0.9. */
export function compareVersions(a: string, b: string): number {
  const parse = (value: string) => value.split(/[.+-]/).map((part) => Number.parseInt(part, 10)).filter((n) => Number.isFinite(n));
  const left = parse(a);
  const right = parse(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const l = left[index] ?? 0;
    const r = right[index] ?? 0;
    if (l !== r) return l > r ? 1 : -1;
  }
  return 0;
}

export function parseManifest(raw: unknown): UpdateManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;
  const version = typeof record.version === 'string' ? record.version.trim() : '';
  if (!version) return null;
  const downloadUrl = typeof record.downloadUrl === 'string' ? record.downloadUrl.trim() : '';
  if (!isHttpsUrl(downloadUrl)) return null;
  const buildNumber = typeof record.buildNumber === 'number' && Number.isFinite(record.buildNumber)
    ? Math.floor(record.buildNumber)
    : undefined;
  const notes = Array.isArray(record.notes)
    ? record.notes.filter((note): note is string => typeof note === 'string' && note.trim().length > 0).map((note) => note.trim())
    : [];
  return { version, buildNumber, notes, downloadUrl };
}

/**
 * A newer version is only offered when the manifest is well formed and its
 * download link is https. Anything else is reported, never guessed at.
 */
export function evaluateUpdate(
  raw: unknown,
  current: { version: string; buildNumber?: number },
): UpdateCheck {
  const manifest = parseManifest(raw);
  if (!manifest) return { status: 'invalid', reason: 'The version manifest is missing a version or an https download link.' };
  const versionDelta = compareVersions(manifest.version, current.version);
  if (versionDelta > 0) return { status: 'available', manifest };
  if (versionDelta < 0) return { status: 'current', manifest };
  const currentBuild = current.buildNumber ?? 0;
  if ((manifest.buildNumber ?? 0) > currentBuild) return { status: 'available', manifest };
  return { status: 'current', manifest };
}
