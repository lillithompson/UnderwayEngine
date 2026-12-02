// AN expo-file-system A NODE TEST CAN WRITE TO: the `File`, `Directory` and
// `Paths` the shell's file writes (../base64File.ts, ../cameraRoll.ts) and
// an app's own stores call, over one Map, so a suite can run a native
// store as a device runs it — launch after launch, the disk as the last
// one left it — and say exactly which files stand at the end. DrawBots'
// home pictures, opening cover and the demos a build ships are tested over
// it as well as the shell's own writes, so there is one stand-in for the
// device's disk.
//
// A suite installs it in place of the module (the jest config maps
// `expo-file-system` to an empty shim, to be replaced like this):
//
//   jest.mock('expo-file-system', () =>
//     require('@/native-shell/bridge/__tests__/memoryFileSystem.test-utils').memoryFileSystem());
//
// and reads and steers the disk through {@link memoryDisk}. A suite that
// resets its modules to launch the app again builds the module once and
// hands that to the mock, so every launch reads the one disk the suite
// steers (a factory that requires this file would get a fresh, empty one
// after each reset):
//
//   const mockFileSystem = memoryFileSystem();
//   jest.mock('expo-file-system', () => mockFileSystem);

interface MemoryDisk {
  /** Every file there is: its URI → the base64 last written to it. */
  files: Map<string, string>;
  /** Make the calls throw, as a full or unreadable disk does. */
  fail: { write: boolean; list: boolean };
  /** How often each was called since the last reset. */
  calls: { write: number; list: number; remove: number; read: number; copy: number };
}

export const memoryDisk: MemoryDisk = {
  files: new Map(),
  fail: { write: false, list: false },
  calls: { write: 0, list: 0, remove: 0, read: 0, copy: 0 },
};

/** The documents directory of the app the disk belongs to. */
export const MEMORY_DOCUMENTS = 'file:///app/Documents';
/** …and its cache directory. */
export const MEMORY_CACHE = 'file:///app/Caches';
/** …and where the app itself is installed: the files a build ships, which
 *  a suite puts in {@link memoryDisk}'s `files` as a new build would. */
export const MEMORY_BUNDLE = 'file:///app/Bundle';

/** An empty, healthy disk. */
export function resetMemoryDisk(): void {
  memoryDisk.files.clear();
  memoryDisk.fail.write = false;
  memoryDisk.fail.list = false;
  resetMemoryDiskCalls();
}

export function resetMemoryDiskCalls(): void {
  memoryDisk.calls.write = 0;
  memoryDisk.calls.list = 0;
  memoryDisk.calls.remove = 0;
  memoryDisk.calls.read = 0;
  memoryDisk.calls.copy = 0;
}

/** The names of the files in a directory under `root` (the documents,
 *  unless said), sorted. */
export function memoryFilesIn(dir: string, root: string = MEMORY_DOCUMENTS): string[] {
  const prefix = `${root}/${dir}/`;
  return Array.from(memoryDisk.files.keys())
    .filter((uri) => uri.startsWith(prefix))
    .map((uri) => uri.slice(prefix.length))
    .sort();
}

type PathPart = string | { uri: string };

function joined(parts: PathPart[]): string {
  return parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
}

/** The module, as `jest.mock`'s factory returns it. */
export function memoryFileSystem(): Record<string, unknown> {
  const disk = memoryDisk;

  class File {
    uri: string;

    constructor(...parts: PathPart[]) {
      this.uri = joined(parts);
    }

    get name(): string {
      return this.uri.slice(this.uri.lastIndexOf('/') + 1);
    }

    get exists(): boolean {
      return disk.files.has(this.uri);
    }

    /** As the device's: the bytes, and 0 for a file that is not there. */
    get size(): number {
      const held = disk.files.get(this.uri);
      return held === undefined ? 0 : Buffer.from(held, 'base64').length;
    }

    create(options?: { overwrite?: boolean; intermediates?: boolean }): void {
      if (disk.files.has(this.uri) && !options?.overwrite) throw new Error('the file already exists');
      disk.files.set(this.uri, '');
    }

    write(content: string, options?: { encoding?: string }): void {
      disk.calls.write += 1;
      if (disk.fail.write) throw new Error('the disk is full');
      // The disk holds bytes: a picture written as text is its base64.
      if (options?.encoding !== 'base64') throw new Error('a picture is written as base64');
      disk.files.set(this.uri, content);
    }

    delete(): void {
      disk.calls.remove += 1;
      if (!disk.files.delete(this.uri)) throw new Error('no such file');
    }

    /** As the device's: onto a name nothing holds, or not at all. */
    move(destination: File): void {
      const held = disk.files.get(this.uri);
      if (held === undefined) throw new Error('no such file');
      if (disk.files.has(destination.uri)) throw new Error('the destination already exists');
      disk.files.delete(this.uri);
      disk.files.set(destination.uri, held);
      this.uri = destination.uri;
    }

    /** As the device's, and as `move`: onto a name nothing holds. The
     *  bytes go file to file, never through a reader's hands. */
    copy(destination: File): void {
      disk.calls.copy += 1;
      const held = disk.files.get(this.uri);
      if (held === undefined) throw new Error('no such file');
      if (disk.files.has(destination.uri)) throw new Error('the destination already exists');
      disk.files.set(destination.uri, held);
    }

    async base64(): Promise<string> {
      disk.calls.read += 1;
      const held = disk.files.get(this.uri);
      if (held === undefined) throw new Error('no such file');
      return held;
    }
  }

  class Directory {
    readonly uri: string;

    constructor(...parts: PathPart[]) {
      this.uri = joined(parts);
    }

    private held(): string[] {
      const prefix = `${this.uri}/`;
      return Array.from(disk.files.keys()).filter((uri) => uri.startsWith(prefix));
    }

    /** A directory is there while a file is in it: this disk keeps files
     *  alone, and a file's creation makes its directories. */
    get exists(): boolean {
      return this.held().length > 0;
    }

    create(): void {
      // Nothing to keep: see `exists`.
    }

    list(): File[] {
      disk.calls.list += 1;
      if (disk.fail.list) throw new Error('the directory cannot be read');
      return this.held().map((uri) => new File(uri));
    }

    delete(): void {
      for (const uri of this.held()) disk.files.delete(uri);
    }
  }

  return {
    File,
    Directory,
    Paths: {
      get document(): Directory {
        return new Directory(MEMORY_DOCUMENTS);
      },
      get cache(): Directory {
        return new Directory(MEMORY_CACHE);
      },
      get bundle(): Directory {
        return new Directory(MEMORY_BUNDLE);
      },
    },
  };
}
