import * as FileSystem from 'expo-file-system/legacy';

/**
 * A profile photo the user picked.
 *
 * The picker hands back a temporary cache file, so the copy into the app's own
 * documents directory is what makes the photo survive a restart: that path is
 * stable and is what gets written into the saved profile.
 */
export const AVATAR_FILE_NAME = 'profile-avatar.jpg';

export function avatarTargetUri(documentDirectory: string | null | undefined): string | null {
  if (!documentDirectory) return null;
  return `${documentDirectory}${AVATAR_FILE_NAME}`;
}

/** Which step failed, so the message can say something useful. */
export type AvatarFailure = 'copy' | 'read';

export type AvatarResult =
  | { ok: true; uri: string; copied: boolean }
  | { ok: false; step: AvatarFailure; detail: string };

/**
 * Keeps the picked picture and returns the address worth saving.
 *
 * The picker hands back a temporary file (or, on some Android builds, a
 * content:// handle). Copying it into the app's own documents directory is what
 * makes the photo survive a restart, so a copy failure is reported as such
 * rather than swallowed: the caller can keep the picked address for the session
 * and say plainly that it will not survive.
 */
export async function persistAvatar(
  pickedUri: string,
  documentDirectory: string | null | undefined = FileSystem.documentDirectory,
): Promise<AvatarResult> {
  const target = avatarTargetUri(documentDirectory);
  // Web has no documents directory; the picked address is all there is.
  if (!target) return { ok: true, uri: pickedUri, copied: false };
  try {
    const existing = await FileSystem.getInfoAsync(target);
    if (existing.exists) await FileSystem.deleteAsync(target, { idempotent: true });
  } catch {
    // A leftover file that cannot be inspected is not fatal; the copy decides.
  }
  try {
    await FileSystem.copyAsync({ from: pickedUri, to: target });
  } catch (error) {
    return { ok: false, step: 'copy', detail: error instanceof Error ? error.message : String(error) };
  }
  try {
    const written = await FileSystem.getInfoAsync(target);
    if (!written.exists) {
      return { ok: false, step: 'read', detail: 'The saved copy is missing.' };
    }
    if (typeof written.size === 'number' && written.size === 0) {
      return { ok: false, step: 'read', detail: 'The saved copy is empty.' };
    }
  } catch (error) {
    return { ok: false, step: 'read', detail: error instanceof Error ? error.message : String(error) };
  }
  return { ok: true, uri: target, copied: true };
}

/** Removes the stored picture. The saved profile is cleared by the caller. */
export async function removeAvatarFile(
  documentDirectory: string | null | undefined = FileSystem.documentDirectory,
): Promise<void> {
  const target = avatarTargetUri(documentDirectory);
  if (!target) return;
  try {
    await FileSystem.deleteAsync(target, { idempotent: true });
  } catch {
    // Nothing stored, nothing to remove.
  }
}
