// Bytes the app holds as base64, written to a file natively: the ONE way
// the shell and an app's native side put a picture on disk — the cache
// file a save or a share hands the OS (cameraRoll.writeCacheFile), and an
// app's own stores (DrawBots' home pictures and opening cover). One
// implementation, so the writes cannot come to differ in the one thing
// that matters about them: whether a file cut short can stand under the
// name a reader looks for.
//
// Native only in use — it require()s expo-file-system — though nothing
// here throws for want of it until it is called.

/** What a file is called while its bytes go down, beside its own name. A
 *  part left behind (the app killed mid-write, a part that would not go)
 *  is a file under a name no reader asks for, for the owner's sweep. */
export const PART_SUFFIX = '.part';

/** A directory as expo-file-system takes one: a `Directory` (`Paths.cache`,
 *  a store's own) or a `file://` uri. */
export type FileDirectory = string | { readonly uri: string };

/**
 * Write base64 bytes to the file `name` in `dir`, in place of whatever was
 * under that name, and return the file's `file://` uri. `dir` and any
 * directories above it are made if they are not there.
 *
 * Atomic as far as the name goes: the bytes are written beside it
 * (`name` + {@link PART_SUFFIX}) and the file MOVED onto the name once
 * whole, so the name only ever names a whole file. A write is not
 * all-or-nothing — the app can be killed in the middle of one — and a
 * file cut short under its final name would be taken for the file it is
 * not: a picture a cache reports held, a cover drawn half blank.
 *
 * Throws where it cannot write, after taking its part away again. A write
 * that fails leaves what was under the name as it was; a move that fails
 * once the old file is gone (a rename in one directory, so rare) leaves
 * nothing there, and never part of a file. Callers turn the throw into
 * their own result shape.
 */
export function writeBase64File(dir: FileDirectory, name: string, base64: string): string {
  const { File: FSFile } = require('expo-file-system');
  const part = new FSFile(dir, `${name}${PART_SUFFIX}`);
  try {
    part.create({ overwrite: true, intermediates: true });
    part.write(base64, { encoding: 'base64' });
    const file = new FSFile(dir, name);
    // expo-file-system moves only onto a name nothing holds.
    if (file.exists) file.delete();
    part.move(file);
    return file.uri;
  } catch (e) {
    try {
      if (part.exists) part.delete();
    } catch {
      // Left for the owner's sweep (PART_SUFFIX).
    }
    throw e;
  }
}
