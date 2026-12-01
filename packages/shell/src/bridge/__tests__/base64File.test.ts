jest.mock('expo-file-system', () =>
  require('./memoryFileSystem.test-utils').memoryFileSystem());

import { PART_SUFFIX, writeBase64File } from '../base64File';
import { MEMORY_CACHE, MEMORY_DOCUMENTS, memoryDisk, memoryFilesIn, resetMemoryDisk } from './memoryFileSystem.test-utils';

// The shell's one write of base64 bytes to a file — the cache file a save
// or a share hands the OS, and an app's own stores. Asked of it: the file
// is written, or it says it was not (a throw); and a name only ever names a
// whole file, so a write cut short is never taken for the file it is not.

const { Directory, Paths } = jest.requireMock('expo-file-system') as {
  Directory: new (...parts: (string | { uri: string })[]) => { uri: string };
  Paths: { document: { uri: string }; cache: { uri: string } };
};

beforeEach(() => resetMemoryDisk());

test('the bytes are written under the name, in the directory given, and its uri returned', () => {
  const dir = new Directory(Paths.document, 'pictures');
  expect(writeBase64File(dir, 'a.png', 'QUJD')).toBe(`${MEMORY_DOCUMENTS}/pictures/a.png`);
  expect(memoryDisk.files.get(`${MEMORY_DOCUMENTS}/pictures/a.png`)).toBe('QUJD');
  expect(memoryFilesIn('pictures')).toEqual(['a.png']);
  // A directory as a uri is as good as a Directory.
  expect(writeBase64File(MEMORY_CACHE, 'b.jpg', 'REVG')).toBe(`${MEMORY_CACHE}/b.jpg`);
  expect(memoryDisk.files.get(`${MEMORY_CACHE}/b.jpg`)).toBe('REVG');
});

test('a file written again under its name is written over, and nothing else is left', () => {
  const dir = new Directory(Paths.document, 'pictures');
  writeBase64File(dir, 'a.png', 'T0xE');
  expect(writeBase64File(dir, 'a.png', 'TkVX')).toBe(`${MEMORY_DOCUMENTS}/pictures/a.png`);
  expect(memoryDisk.files.get(`${MEMORY_DOCUMENTS}/pictures/a.png`)).toBe('TkVX');
  expect(memoryFilesIn('pictures')).toEqual(['a.png']);
});

test('the bytes go down beside the name and are moved onto it whole', () => {
  // Seen from inside the write: while the bytes go down, the name still
  // holds what it held, and the bytes are under the part's name.
  const dir = new Directory(Paths.document, 'pictures');
  writeBase64File(dir, 'a.png', 'T0xE');
  const seen: string[][] = [];
  const write = memoryDisk.files.set.bind(memoryDisk.files);
  const spy = jest.spyOn(memoryDisk.files, 'set').mockImplementation((uri, value) => {
    const out = write(uri, value);
    if (value === 'TkVX') seen.push(memoryFilesIn('pictures').map((n) => `${n}=${memoryDisk.files.get(`${MEMORY_DOCUMENTS}/pictures/${n}`)}`));
    return out;
  });
  try {
    writeBase64File(dir, 'a.png', 'TkVX');
  } finally {
    spy.mockRestore();
  }
  expect(PART_SUFFIX).toBe('.part');
  expect(seen[0]).toEqual(['a.png=T0xE', 'a.png.part=TkVX']);
  expect(memoryFilesIn('pictures')).toEqual(['a.png']);
});

test('a write that fails throws, leaves what was under the name, and takes its part away', () => {
  const dir = new Directory(Paths.document, 'pictures');
  writeBase64File(dir, 'a.png', 'T0xE');
  memoryDisk.fail.write = true;
  expect(() => writeBase64File(dir, 'a.png', 'TkVX')).toThrow('the disk is full');
  expect(memoryDisk.files.get(`${MEMORY_DOCUMENTS}/pictures/a.png`)).toBe('T0xE');
  expect(memoryFilesIn('pictures')).toEqual(['a.png']);
});

test('…and where nothing was under the name, nothing is', () => {
  memoryDisk.fail.write = true;
  expect(() => writeBase64File(new Directory(Paths.document, 'pictures'), 'a.png', 'QUJD')).toThrow();
  expect(memoryDisk.files.size).toBe(0);
});
