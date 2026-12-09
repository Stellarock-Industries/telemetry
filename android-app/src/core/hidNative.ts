// JS side of the Bluetooth controller: the native module (modules/stellarock-hid) plus the Android permission prompts.
// Everything is optional: on iOS, in Expo Go or when the native module is missing, `hidAvailable()` is false and the app hides the feature.
import { PermissionsAndroid, Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { descriptorHex, Transport } from './hid';

export interface HidState { supported: boolean; registered: boolean; connected: boolean; connecting: boolean; error: string; hostName: string; hostAddress: string }
export interface PairedDevice { name: string; address: string }
export const NO_HID: HidState = { supported: false, registered: false, connected: false, connecting: false, error: '', hostName: '', hostAddress: '' };

const Native: any = Platform.OS === 'android' ? requireOptionalNativeModule('StellarockHid') : null;
export const hidAvailable = (): boolean => { try { return !!Native && !!Native.isSupported(); } catch { return false; } };

const toHex = (d: Uint8Array) => { let s = ''; for (let i = 0; i < d.length; i++) s += d[i].toString(16).padStart(2, '0'); return s; };
export const nativeTransport: Transport = { sendReport: (id, data) => { try { Native?.sendReport(id, toHex(data)); } catch { /* host went away; the state event updates the UI */ } } };

/** Android 12+ asks for Bluetooth permissions at run time. Older versions grant them at install. */
export async function ensureBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (Number(Platform.Version) < 31) return true;
  const r = await PermissionsAndroid.requestMultiple(['android.permission.BLUETOOTH_CONNECT', 'android.permission.BLUETOOTH_ADVERTISE'] as any);
  return Object.values(r).every((v) => v === 'granted');
}
export const hidStart = (name: string): boolean => { try { return !!Native.start(descriptorHex(), name); } catch { return false; } };
export const hidStop = () => { try { Native?.stop(); } catch { /* */ } };
export const hidState = (): HidState => { try { return Native ? (Native.getState() as HidState) : NO_HID; } catch { return NO_HID; } };
export const hidPaired = (): PairedDevice[] => { try { return (Native?.pairedDevices() as PairedDevice[]) || []; } catch { return []; } };
export const hidConnect = (address: string): boolean => { try { return !!Native?.connect(address); } catch { return false; } };
export const hidDisconnect = (): boolean => { try { return !!Native?.disconnect(); } catch { return false; } };
export const hidDiscoverable = (): boolean => { try { return !!Native?.makeDiscoverable(); } catch { return false; } };
export const hidSubscribe = (cb: (s: HidState) => void): (() => void) => { try { const sub = Native?.addListener('onState', cb); return () => sub?.remove(); } catch { return () => {}; } };
