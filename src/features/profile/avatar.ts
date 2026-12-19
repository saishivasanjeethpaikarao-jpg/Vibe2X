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

/** Keeps the picked picture and returns the address worth saving. */
export async function persistAvatar(
  pickedUri: string,
  documentDirectory: string | null | undefined = FileSystem.documentDirectory,
): Promise<string> {
  const target = avatarTargetUri(documentDirectory);
  // Web has no documents directory; the picked address is all there is.
  if (!target) return pickedUri;
  try {
    const existing = await FileSystem.getInfoAsync(target);
    if (existing.exists) await FileSystem.deleteAsync(target, { idempotent: true });
    await FileSystem.copyAsync({ from: pickedUri, to: target });
    return target;
  } catch {
    return pickedUri;
  }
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
