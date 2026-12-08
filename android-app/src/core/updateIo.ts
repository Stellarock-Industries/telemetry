// Device side of the updater: download the APK, check its SHA-256, hand it to Android's installer.
// (Kept apart from update.ts because it needs the native Expo modules and cannot run in the unit tests.)
import * as LegacyFS from 'expo-file-system/legacy';
import { File, FileMode } from 'expo-file-system';
import * as IntentLauncher from 'expo-intent-launcher';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { UpdateInfo, checksumMatches } from './update';

const CHUNK = 256 * 1024;

/** SHA-256 of a local file, read in chunks so a 60 MB APK never sits in memory. */
export async function fileSha256(uri: string): Promise<string> {
  const h = sha256.create(); const handle = new File(uri).open(FileMode.ReadOnly);
  try { for (;;) { const part = await handle.readBytes(CHUNK); if (!part.length) break; h.update(part); } } finally { handle.close(); }
  return bytesToHex(h.digest());
}

export type Progress = (done: number, total: number) => void;

/** Downloads, verifies and returns the local file URI. Throws an Error with a message fit to show the user. */
export async function downloadUpdate(info: UpdateInfo, onProgress: Progress, onVerify: () => void): Promise<string> {
  if (!info.sha256) throw new Error('This release has no published checksum, so it cannot be verified. Download it from the website instead.');
  const dir = LegacyFS.cacheDirectory; if (!dir) throw new Error('No storage available for the download.');
  const uri = dir + 'stellarock-update.apk';
  await LegacyFS.deleteAsync(uri, { idempotent: true });
  let res;
  try {
    const task = LegacyFS.createDownloadResumable(info.apkUrl, uri, {}, (p) => onProgress(p.totalBytesWritten, p.totalBytesExpectedToWrite > 0 ? p.totalBytesExpectedToWrite : info.size));
    res = await task.downloadAsync();
  } catch { await LegacyFS.deleteAsync(uri, { idempotent: true }).catch(() => {}); throw new Error('The download failed. Check your connection and try again.'); }
  if (!res || res.status !== 200) { await LegacyFS.deleteAsync(uri, { idempotent: true }).catch(() => {}); throw new Error('The download failed (HTTP ' + (res?.status ?? '?') + ').'); }
  onVerify();
  const actual = await fileSha256(uri);
  if (!checksumMatches(info.sha256, actual)) { await LegacyFS.deleteAsync(uri, { idempotent: true }).catch(() => {}); throw new Error('The downloaded file does not match its checksum, so it was thrown away. Try again.'); }
  return uri;
}

/** Opens Android's package installer for a verified APK. Android itself refuses it unless it is signed with the same key as the installed app. */
export async function installApk(uri: string): Promise<void> {
  const contentUri = await LegacyFS.getContentUriAsync(uri);
  await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: contentUri, flags: 1 /* FLAG_GRANT_READ_URI_PERMISSION */, type: 'application/vnd.android.package-archive' });
}
