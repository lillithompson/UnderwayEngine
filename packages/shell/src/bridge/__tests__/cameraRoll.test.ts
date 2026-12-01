// The disk is a Map (memoryFileSystem.test-utils) and the photo library a
// stub; the module require()s both lazily, so the mocks are registered
// before the import below.
const mockRequestPermissions = jest.fn();
const mockSaveToLibrary = jest.fn();

jest.mock('expo-file-system', () =>
  require('./memoryFileSystem.test-utils').memoryFileSystem());

jest.mock('expo-media-library', () => ({
  requestPermissionsAsync: (...args: unknown[]) => mockRequestPermissions(...args),
  saveToLibraryAsync: (uri: string) => mockSaveToLibrary(uri),
}));

import { saveBase64ToCameraRoll, saveFileToCameraRoll, writeCacheFile } from '../cameraRoll';
import { MEMORY_CACHE, MEMORY_DOCUMENTS, memoryDisk, resetMemoryDisk } from './memoryFileSystem.test-utils';

// The one "image → cache file → photo library" implementation, shared by the
// SAVE_TO_CAMERA_ROLL bridge message and by RN screens that save directly
// (CozyJournal's Journal viewer). It must never throw — callers decide how to
// surface a failure, and an unhandled rejection here would take down a save
// the user explicitly asked for.

const cached = (name: string): string => `${MEMORY_CACHE}/${name}`;

beforeEach(() => {
  resetMemoryDisk();
  mockSaveToLibrary.mockReset().mockResolvedValue(undefined);
  mockRequestPermissions.mockReset().mockResolvedValue({ status: 'granted' });
});

describe('saveBase64ToCameraRoll', () => {
  test('writes the bytes as base64 and adds the file to the library', async () => {
    const result = await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg');

    expect(result).toEqual({ success: true });
    expect(memoryDisk.files.get(cached('page.jpg'))).toBe('dGVzdA==');
    expect(mockSaveToLibrary).toHaveBeenCalledWith(cached('page.jpg'));
  });

  test('asks for ADD-ONLY library access, never the full read/write prompt', async () => {
    // A save only ever adds an asset. Asking with no argument requests full
    // library access on iOS (NSPhotoLibraryUsageDescription), which is more
    // than the save needs and was flagged under App Store guideline 5.1.1.
    // `true` is expo-media-library's writeOnly flag → PHAccessLevel.addOnly,
    // worded by NSPhotoLibraryAddUsageDescription.
    await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg');
    expect(mockRequestPermissions).toHaveBeenCalledTimes(1);
    expect(mockRequestPermissions).toHaveBeenCalledWith(true);
  });

  test('overwrites a same-named cache file rather than failing the second save', async () => {
    await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg');
    expect(await saveBase64ToCameraRoll('bmV3', 'page.jpg')).toEqual({ success: true });
    expect(memoryDisk.files.get(cached('page.jpg'))).toBe('bmV3');
    expect(mockSaveToLibrary).toHaveBeenCalledTimes(2);
  });

  test('declined permission reports permission_denied and writes nothing', async () => {
    mockRequestPermissions.mockResolvedValue({ status: 'denied' });

    const result = await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg');

    expect(result).toEqual({ success: false, error: 'permission_denied' });
    expect(memoryDisk.calls.write).toBe(0);
    expect(memoryDisk.files.size).toBe(0);
    expect(mockSaveToLibrary).not.toHaveBeenCalled();
  });

  test('a write that fails comes back as an error, and nothing reaches the library', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    memoryDisk.fail.write = true;
    expect(await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg')).toEqual({ success: false, error: 'the disk is full' });
    expect(memoryDisk.files.size).toBe(0);
    expect(mockSaveToLibrary).not.toHaveBeenCalled();
  });

  test('a library failure comes back as an error, not a rejection', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockSaveToLibrary.mockRejectedValue(new Error('disk full'));

    await expect(saveBase64ToCameraRoll('dGVzdA==', 'page.jpg')).resolves.toEqual({
      success: false,
      error: 'disk full',
    });
  });

  test('a non-Error throw still yields a usable message', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockRequestPermissions.mockRejectedValue('nope');

    const result = await saveBase64ToCameraRoll('dGVzdA==', 'page.jpg');
    expect(result.success).toBe(false);
    expect(result.error).toBe('nope');
  });
});

describe('writeCacheFile', () => {
  test('writes through the shell\'s one base64 writer: a write that fails leaves the file that was there, and no part', () => {
    expect(writeCacheFile('b2xk', 'page.png')).toBe(cached('page.png'));
    memoryDisk.fail.write = true;
    expect(() => writeCacheFile('bmV3', 'page.png')).toThrow('the disk is full');
    expect(memoryDisk.files.get(cached('page.png'))).toBe('b2xk');
    expect(Array.from(memoryDisk.files.keys())).toEqual([cached('page.png')]);
  });
});

describe('saveFileToCameraRoll', () => {
  const SOURCE = `${MEMORY_DOCUMENTS}/pictures/a.view.1.jpg`;

  test('copies the file into the cache under the save\'s name and adds that — the bytes never read', async () => {
    memoryDisk.files.set(SOURCE, 'VklFVw==');

    expect(await saveFileToCameraRoll(SOURCE, 'page-2026-12-01.jpg')).toEqual({ success: true });

    expect(mockSaveToLibrary).toHaveBeenCalledWith(cached('page-2026-12-01.jpg'));
    expect(memoryDisk.files.get(cached('page-2026-12-01.jpg'))).toBe('VklFVw==');
    // The file the app keeps is where it was, as it was.
    expect(memoryDisk.files.get(SOURCE)).toBe('VklFVw==');
    // Nothing went through JS: no read of the bytes, no write of them.
    expect(memoryDisk.calls).toMatchObject({ read: 0, write: 0, copy: 1 });
  });

  test('a second save of the same name replaces the copy', async () => {
    memoryDisk.files.set(SOURCE, 'VklFVw==');
    memoryDisk.files.set(cached('page.jpg'), 'b2xk');
    expect(await saveFileToCameraRoll(SOURCE, 'page.jpg')).toEqual({ success: true });
    expect(memoryDisk.files.get(cached('page.jpg'))).toBe('VklFVw==');
  });

  test('the same permission, asked first: declined, nothing is copied', async () => {
    memoryDisk.files.set(SOURCE, 'VklFVw==');
    mockRequestPermissions.mockResolvedValue({ status: 'denied' });
    expect(await saveFileToCameraRoll(SOURCE, 'page.jpg')).toEqual({ success: false, error: 'permission_denied' });
    expect(mockRequestPermissions).toHaveBeenCalledWith(true);
    expect(memoryDisk.calls.copy).toBe(0);
    expect(mockSaveToLibrary).not.toHaveBeenCalled();
  });

  test('a source that is not there is an error result, not a rejection', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(saveFileToCameraRoll(SOURCE, 'page.jpg')).resolves.toEqual({ success: false, error: 'no such file' });
    expect(mockSaveToLibrary).not.toHaveBeenCalled();
  });
});
