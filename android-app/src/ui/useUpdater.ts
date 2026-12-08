import { useCallback, useRef, useState } from 'react';
import { Linking } from 'react-native';
import * as Application from 'expo-application';
import { UPDATE_REPO } from '../updateRepo';
import { UpdateInfo, checkForUpdate } from '../core/update';
import { downloadUpdate, installApk } from '../core/updateIo';

export type UpdateState =
  | { s: 'idle' } | { s: 'checking' } | { s: 'current'; latest: string } | { s: 'available'; info: UpdateInfo }
  | { s: 'downloading'; info: UpdateInfo; pct: number } | { s: 'verifying'; info: UpdateInfo } | { s: 'ready'; info: UpdateInfo; uri: string } | { s: 'error'; message: string; info?: UpdateInfo };

/** The version baked into the installed APK (the release workflow sets it, e.g. 1.1.0.57). */
export const installedVersion = (fallback: string) => Application.nativeApplicationVersion || fallback;

export function useUpdater(fallbackVersion: string) {
  const [state, setState] = useState<UpdateState>({ s: 'idle' }); const busy = useRef(false);
  const enabled = UPDATE_REPO !== '';

  const check = useCallback(async (): Promise<UpdateState> => {
    if (busy.current) return state;
    busy.current = true; setState({ s: 'checking' });
    const r = await checkForUpdate(UPDATE_REPO, installedVersion(fallbackVersion), fetch as any);
    const n: UpdateState = r.kind === 'available' ? { s: 'available', info: r.info } : r.kind === 'current' ? { s: 'current', latest: r.latest } : { s: 'error', message: r.message };
    busy.current = false; setState(n); return n;
  }, [fallbackVersion, state]);

  const install = useCallback(async (info: UpdateInfo) => {
    if (busy.current) return; busy.current = true; let last = 0;
    try {
      setState({ s: 'downloading', info, pct: 0 });
      const uri = await downloadUpdate(info, (d, t) => { const p = t > 0 ? Math.floor((d / t) * 100) : 0; if (p !== last) { last = p; setState({ s: 'downloading', info, pct: p }); } }, () => setState({ s: 'verifying', info }));
      setState({ s: 'ready', info, uri });
      await installApk(uri);
    } catch (e: any) { setState({ s: 'error', message: e?.message || 'The update could not be installed.', info }); } finally { busy.current = false; }
  }, []);

  const retryInstall = useCallback(async (uri: string, info: UpdateInfo) => { try { await installApk(uri); } catch (e: any) { setState({ s: 'error', message: e?.message || 'The installer could not be opened.', info }); } }, []);
  const openPage = useCallback((info: UpdateInfo) => { Linking.openURL(info.pageUrl).catch(() => {}); }, []);
  return { state, check, install, retryInstall, openPage, enabled, installed: installedVersion(fallbackVersion) };
}
