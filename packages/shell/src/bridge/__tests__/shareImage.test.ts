// The disk is a Map (memoryFileSystem.test-utils); the share sheets are
// stubs. The natives are require()d lazily, so the mocks are registered
// before the import.
const mockShare = jest.fn();
const mockShareAsync = jest.fn();
const mockIsAvailable = jest.fn();

jest.mock('expo-file-system', () =>
  require('./memoryFileSystem.test-utils').memoryFileSystem());

jest.mock('expo-sharing', () => ({
  isAvailableAsync: () => mockIsAvailable(),
  shareAsync: (uri: string, opts: unknown) => mockShareAsync(uri, opts),
}));

jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  Share: {
    share: (content: unknown) => mockShare(content),
    sharedAction: 'sharedAction',
    dismissedAction: 'dismissedAction',
  },
}));

import { Platform } from 'react-native';
import { shareImageFile, shareImageFromFile } from '../shareImage';
import { MEMORY_CACHE, MEMORY_DOCUMENTS, memoryDisk, resetMemoryDisk } from './memoryFileSystem.test-utils';

// Handing a page to the OS share sheet. Like the camera-roll save beside it,
// this must never throw — the caller decides how to surface a failure.

const cached = (name: string): string => `${MEMORY_CACHE}/${name}`;

beforeEach(() => {
  resetMemoryDisk();
  mockShare.mockClear().mockResolvedValue({ action: 'sharedAction' });
  mockShareAsync.mockClear().mockResolvedValue(undefined);
  mockIsAvailable.mockClear().mockResolvedValue(true);
  (Platform as { OS: string }).OS = 'ios';
});

describe('shareImageFile on iOS', () => {
  test('shares the written file WITH the message, so both travel together', async () => {
    // The whole point of the iOS path: a page shared to Messages carries the
    // picture and the line saying where it came from.
    const result = await shareImageFile('dGVzdA==', 'page.png', 'image/png', 'Look — get the app');

    expect(result).toEqual({ success: true });
    expect(memoryDisk.files.get(cached('page.png'))).toBe('dGVzdA==');
    expect(mockShare).toHaveBeenCalledWith({
      message: 'Look — get the app',
      url: cached('page.png'),
    });
  });

  test('an empty message shares the file alone, so Drive saves one file', async () => {
    await shareImageFile('dGVzdA==', 'page.png', 'image/png', '');
    expect(mockShare).toHaveBeenCalledWith({ url: cached('page.png') });
  });

  test('a dismissed sheet is cancelled, not a failure', async () => {
    mockShare.mockResolvedValue({ action: 'dismissedAction' });
    expect(await shareImageFile('dGVzdA==', 'page.png', 'image/png', 'hi')).toEqual({
      success: false,
      error: 'cancelled',
    });
  });

  test('overwrites a same-named cache file rather than failing the second share', async () => {
    await shareImageFile('dGVzdA==', 'page.png', 'image/png', 'hi');
    expect(await shareImageFile('bmV3', 'page.png', 'image/png', 'hi')).toEqual({ success: true });
    expect(memoryDisk.files.get(cached('page.png'))).toBe('bmV3');
    expect(mockShare).toHaveBeenCalledTimes(2);
  });
});

describe('shareImageFile elsewhere', () => {
  beforeEach(() => {
    (Platform as { OS: string }).OS = 'android';
  });

  test('goes through expo-sharing with the file’s real type', async () => {
    const result = await shareImageFile('dGVzdA==', 'page.jpg', 'image/jpeg', 'Look');

    expect(result).toEqual({ success: true });
    expect(mockShare).not.toHaveBeenCalled();
    expect(mockShareAsync).toHaveBeenCalledWith(cached('page.jpg'), {
      mimeType: 'image/jpeg',
      dialogTitle: 'Look',
    });
  });

  test('a device with no share sheet says so instead of failing silently', async () => {
    mockIsAvailable.mockResolvedValue(false);
    expect(await shareImageFile('dGVzdA==', 'page.jpg', 'image/jpeg', 'Look')).toEqual({
      success: false,
      error: 'unavailable',
    });
    expect(mockShareAsync).not.toHaveBeenCalled();
  });
});

describe('failures', () => {
  test('a throw comes back as an error, not a rejection', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockShare.mockRejectedValue(new Error('no sheet'));
    await expect(shareImageFile('dGVzdA==', 'page.png', 'image/png', 'hi')).resolves.toEqual({
      success: false,
      error: 'no sheet',
    });
  });

  test('a non-Error throw still yields a usable message', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    mockShare.mockRejectedValue('nope');
    const result = await shareImageFile('dGVzdA==', 'page.png', 'image/png', 'hi');
    expect(result).toEqual({ success: false, error: 'nope' });
  });
});

describe('shareImageFromFile', () => {
  const SOURCE = `${MEMORY_DOCUMENTS}/pictures/a.view.1.jpg`;

  test('shares a copy in the cache under the share’s name, with the message — the bytes never read', async () => {
    memoryDisk.files.set(SOURCE, 'VklFVw==');

    expect(await shareImageFromFile(SOURCE, 'page-2026-12-01.jpg', 'image/jpeg', 'Look')).toEqual({ success: true });

    // The attachment is named for what it is, not for where the app keeps it.
    expect(mockShare).toHaveBeenCalledWith({ message: 'Look', url: cached('page-2026-12-01.jpg') });
    expect(memoryDisk.files.get(cached('page-2026-12-01.jpg'))).toBe('VklFVw==');
    expect(memoryDisk.files.get(SOURCE)).toBe('VklFVw==');
    expect(memoryDisk.calls).toMatchObject({ read: 0, write: 0, copy: 1 });
  });

  test('a second share of the same name replaces the copy', async () => {
    memoryDisk.files.set(SOURCE, 'VklFVw==');
    memoryDisk.files.set(cached('page.jpg'), 'b2xk');
    expect(await shareImageFromFile(SOURCE, 'page.jpg', 'image/jpeg', '')).toEqual({ success: true });
    expect(mockShare).toHaveBeenCalledWith({ url: cached('page.jpg') });
    expect(memoryDisk.files.get(cached('page.jpg'))).toBe('VklFVw==');
  });

  test('elsewhere it goes through expo-sharing with the file’s real type, as the bytes’ share does', async () => {
    (Platform as { OS: string }).OS = 'android';
    memoryDisk.files.set(SOURCE, 'VklFVw==');
    expect(await shareImageFromFile(SOURCE, 'page.jpg', 'image/jpeg', 'Look')).toEqual({ success: true });
    expect(mockShareAsync).toHaveBeenCalledWith(cached('page.jpg'), { mimeType: 'image/jpeg', dialogTitle: 'Look' });
  });

  test('a source that is not there is an error result, not a rejection, and no sheet', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(shareImageFromFile(SOURCE, 'page.jpg', 'image/jpeg', 'hi')).resolves.toEqual({ success: false, error: 'no such file' });
    expect(mockShare).not.toHaveBeenCalled();
  });
});
