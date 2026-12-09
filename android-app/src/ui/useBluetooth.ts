import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HidDriver } from '../core/hid';
import { HidState, NO_HID, PairedDevice, hidAvailable, hidConnect, hidDisconnect, hidDiscoverable, hidPaired, hidStart, hidState, hidStop, hidSubscribe, nativeTransport, ensureBluetoothPermissions } from '../core/hidNative';

/** The phone as a Bluetooth keyboard / mouse / gamepad. `driver` turns button presses into HID reports; the rest is pairing and status. */
export function useBluetooth(onLost: () => void) {
  const available = useMemo(() => hidAvailable(), []);
  const driver = useMemo(() => new HidDriver(nativeTransport), []);
  const [state, setState] = useState<HidState>(NO_HID); const [running, setRunning] = useState(false);
  const [paired, setPaired] = useState<PairedDevice[]>([]); const [message, setMessage] = useState('');
  const wasConnected = useRef(false); const lost = useRef(onLost); lost.current = onLost; const runningRef = useRef(false);

  useEffect(() => {
    if (!available) return;
    return hidSubscribe((s) => { setState(s); if (s.error) setMessage(s.error); else if (s.connected) setMessage(''); if (wasConnected.current && !s.connected) { driver.releaseAll(); lost.current(); } wasConnected.current = s.connected; });
  }, [available, driver]);

  const refresh = useCallback(() => { setPaired(hidPaired()); setState(hidState()); }, []);
  const start = useCallback(async (): Promise<boolean> => {
    if (!available) return false; setMessage('');
    if (!(await ensureBluetoothPermissions())) { setMessage('Bluetooth permission was refused. Allow "Nearby devices" for this app in Android settings.'); return false; }
    const ok = hidStart('Stellarock Controller');
    if (!ok) { setMessage('This phone\'s Bluetooth does not support acting as a keyboard or gamepad (some manufacturers switch the feature off).'); return false; }
    runningRef.current = true; setRunning(true); refresh();
    for (let i = 0; i < 20 && !hidState().registered; i++) await new Promise((r) => setTimeout(r, 200));   // Android registers the controller a moment after start
    const st = hidState(); setState(st);
    if (!st.registered) { setMessage(st.error || 'The controller did not finish starting. Turn Bluetooth off and on, then try again.'); return true; }
    return true;
  }, [available, refresh]);
  const stop = useCallback(() => { driver.releaseAll(); hidStop(); runningRef.current = false; setRunning(false); wasConnected.current = false; setState(hidState()); }, [driver]);
  const connect = useCallback((address: string) => { if (hidConnect(address)) setMessage('Connecting...'); else setMessage(hidState().error || 'Could not start the connection. Pair the device first.'); }, []);
  const disconnect = useCallback(() => { hidDisconnect(); }, []);
  const discoverable = useCallback(() => { setMessage(hidDiscoverable() ? '' : 'Turn the controller on first.'); }, []);
  const ready = running && state.connected;
  return { available, driver, state, running, ready, paired, message, start, stop, connect, disconnect, discoverable, refresh, isRunning: () => runningRef.current };
}
