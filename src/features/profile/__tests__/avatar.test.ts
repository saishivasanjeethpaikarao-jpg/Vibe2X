import { describe, expect, it, vi } from 'vitest';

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
    const saved = await persistAvatar('file:///cache/ImagePicker/picked.jpg', 'file:///app/documents/');
    expect(saved).toBe(`file:///app/documents/${AVATAR_FILE_NAME}`);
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
    expect(await persistAvatar('blob:http://127.0.0.1/abc', null)).toBe('blob:http://127.0.0.1/abc');
  });

  it('removes the stored picture and says nothing when there is none', async () => {
    deleted.length = 0;
    await removeAvatarFile('file:///app/documents/');
    expect(deleted).toEqual(['file:///app/documents/profile-avatar.jpg']);
    await expect(removeAvatarFile(null)).resolves.toBeUndefined();
  });
});

describe('the permissions the app asks for', () => {
  it('blocks the camera and the microphone, which nothing in the app uses', async () => {
    const { readFileSync } = await import('node:fs');
    const config = JSON.parse(readFileSync('app.json', 'utf8'));
    const blocked: string[] = config.expo.android.blockedPermissions ?? [];
    expect(blocked).toContain('android.permission.CAMERA');
    expect(blocked).toContain('android.permission.RECORD_AUDIO');
  });
});
