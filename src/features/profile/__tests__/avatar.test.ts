import { describe, expect, it, vi } from 'vitest';
import appConfig from '../../../../app.json';

const deleted: string[] = [];
const copied: { from: string; to: string }[] = [];
let existing = false;

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///app/documents/',
  getInfoAsync: vi.fn(async () => ({ exists: existing })),
  deleteAsync: vi.fn(async (path: string) => { deleted.push(path); existing = false; }),
  copyAsync: vi.fn(async ({ from, to }: { from: string; to: string }) => {
    copied.push({ from, to });
    existing = true;
  }),
}));

const { AVATAR_FILE_NAME, avatarTargetUri, persistAvatar, removeAvatarFile } = await import('../avatar');

describe('a profile photo the user picked', () => {
  it('is kept in the app own storage, not the picker cache', async () => {
    copied.length = 0;
    existing = true;
    const saved = await persistAvatar('file:///cache/ImagePicker/picked.jpg', 'file:///app/documents/');
    expect(saved).toEqual({ ok: true, uri: `file:///app/documents/${AVATAR_FILE_NAME}`, copied: true });
    expect(copied).toEqual([
      { from: 'file:///cache/ImagePicker/picked.jpg', to: 'file:///app/documents/profile-avatar.jpg' },
    ]);
  });

  it('replaces the previous picture instead of failing on an existing file', async () => {
    copied.length = 0;
    deleted.length = 0;
    existing = true;
    await persistAvatar('file:///cache/ImagePicker/second.jpg', 'file:///app/documents/');
    expect(deleted).toEqual(['file:///app/documents/profile-avatar.jpg']);
    expect(copied[0].to).toBe('file:///app/documents/profile-avatar.jpg');
  });

  it('falls back to the picked address where there is no documents directory', async () => {
    expect(avatarTargetUri(null)).toBeNull();
    expect(await persistAvatar('blob:http://127.0.0.1/abc', null)).toEqual({
      ok: true, uri: 'blob:http://127.0.0.1/abc', copied: false,
    });
  });

  it('says which step failed instead of swallowing it', async () => {
    const fs = await import('expo-file-system/legacy');
    (fs.copyAsync as unknown as { mockRejectedValueOnce: (e: Error) => void }).mockRejectedValueOnce(new Error('Permission denied'));
    const failed = await persistAvatar('content://media/picker/1', 'file:///app/documents/');
    expect(failed.ok).toBe(false);
    if (!failed.ok) {
      expect(failed.step).toBe('copy');
      expect(failed.detail).toContain('Permission denied');
    }
  });

  it('removes the stored picture and says nothing when there is none', async () => {
    deleted.length = 0;
    await removeAvatarFile('file:///app/documents/');
    expect(deleted).toEqual(['file:///app/documents/profile-avatar.jpg']);
    await expect(removeAvatarFile(null)).resolves.toBeUndefined();
  });
});

describe('the permissions the app asks for', () => {
  it('blocks the camera and the microphone, which nothing in the app uses', () => {
    const blocked: string[] = appConfig.expo.android.blockedPermissions ?? [];
    expect(blocked).toContain('android.permission.CAMERA');
    expect(blocked).toContain('android.permission.RECORD_AUDIO');
  });
});
