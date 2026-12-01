// Native camera-roll save, factored out of nativeBridge's SAVE_TO_CAMERA_ROLL
// handler so RN screens can save an image directly (no WebView round-trip)
// and the bridge handler stays the thin transport wrapper around it. There is
// exactly ONE implementation of "image → cache file → MediaLibrary"; callers
// differ only in how they report the result (bridge message vs. return value)
// and in what they hold: the image's bytes as base64, or a file it is
// already in (saveFileToCameraRoll), which is saved without being read.
//
// Native only — it require()s expo-file-system / expo-media-library, which
// have no browser implementation. Web callers want webBridge's
// savePngToCameraRoll instead (Web Share API, falling back to a download).

import { writeBase64File } from './base64File';

export interface CameraRollResult {
  success: boolean;
  /** 'permission_denied' when the user declined the photo-library prompt;
   *  otherwise the underlying error message. Absent on success. */
  error?: string;
}

/**
 * Write raw base64 bytes to a file in the cache directory and return its
 * `file://` uri, in place of any previous file of that name.
 *
 * Every native hand-off of an image the app holds in memory starts here — the
 * photo-library save below, and the share sheet (shareImage.ts) — because both
 * OS APIs take a file, not bytes. Written through the shell's one base64
 * writer (base64File.writeBase64File: beside the name, moved onto it whole),
 * so this and an app's own stores can't come to disagree about encoding or
 * overwrite behaviour. Throws on a filesystem failure; callers turn that
 * into their own result shape.
 */
export function writeCacheFile(base64Data: string, filename: string): string {
  const { Paths } = require('expo-file-system');
  return writeBase64File(Paths.cache, filename, base64Data);
}

/**
 * {@link writeCacheFile} for an image that is already a file: copy the file
 * at `sourceUri` into the cache under `filename`, in place of any file of
 * that name, and return the copy's `file://` uri. The copy is the file
 * system's own, so the image's bytes never come into the JS heap — where
 * reading a file back to base64 to write it out again would hold them
 * there, a third larger, for the length of the hand-off. Copied rather
 * than handed on as it is because `filename` is what the OS shows: the
 * attachment's name in a share, the asset's in the library. Throws where
 * the source is not there or the copy fails.
 */
export function copyToCacheFile(sourceUri: string, filename: string): string {
  const { Paths, File: FSFile } = require('expo-file-system');
  const copy = new FSFile(Paths.cache, filename);
  if (copy.uri === sourceUri) return copy.uri;
  // expo-file-system copies only onto a name nothing holds.
  if (copy.exists) copy.delete();
  new FSFile(sourceUri).copy(copy);
  return copy.uri;
}

/**
 * Write raw base64 image bytes to a cache file and add it to the photo
 * library, prompting for ADD-ONLY permission first. Never throws — every failure
 * comes back as `{ success: false, error }` so callers can decide whether to
 * toast, retry, or ignore.
 *
 * `filename` needs an extension that matches the bytes (`.jpg`, `.png`);
 * MediaLibrary infers the asset type from it.
 */
export async function saveBase64ToCameraRoll(
  base64Data: string,
  filename: string,
): Promise<CameraRollResult> {
  return saveToCameraRoll(() => writeCacheFile(base64Data, filename));
}

/**
 * {@link saveBase64ToCameraRoll} for an image the app keeps as a file: the
 * file at `sourceUri` is copied into the cache under `filename`
 * ({@link copyToCacheFile}) and added to the photo library, never read. The
 * same permission, the same results, never throws; a source that is not
 * there comes back as `{ success: false, error }` like any other failure.
 */
export async function saveFileToCameraRoll(
  sourceUri: string,
  filename: string,
): Promise<CameraRollResult> {
  return saveToCameraRoll(() => copyToCacheFile(sourceUri, filename));
}

/** The save itself, given how to put the image in the cache: asked for only
 *  once the permission is granted, so a declined prompt writes nothing. */
async function saveToCameraRoll(cacheFile: () => string): Promise<CameraRollResult> {
  try {
    const MediaLibrary = require('expo-media-library');

    // writeOnly: this function only ever ADDS an asset, so ask for add-only
    // access (iOS PHAccessLevel.addOnly, worded by
    // NSPhotoLibraryAddUsageDescription) rather than the full read/write
    // library prompt, which asks for far more than a save needs and reads
    // as an over-broad purpose string in App Store review (guideline 5.1.1).
    // Picking a photo goes through the system picker and needs no permission
    // at all, so nothing in the app should ever raise the full prompt.
    const { status } = await MediaLibrary.requestPermissionsAsync(true);
    if (status !== 'granted') {
      return { success: false, error: 'permission_denied' };
    }

    await MediaLibrary.saveToLibraryAsync(cacheFile());
    return { success: true };
  } catch (e) {
    console.warn('Save to camera roll failed:', e);
    const message = e instanceof Error ? (e.message || e.name) : String(e);
    return { success: false, error: message || 'failed' };
  }
}
