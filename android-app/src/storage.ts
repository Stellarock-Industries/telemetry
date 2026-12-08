import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Layout, parseLayout } from './core/layout';
import { templates } from './core/templates';
import { PcConfig, SiteConfig } from './core/connection';

const K = { prefs: 'prefs.v1', layouts: 'layouts.v1', active: 'active.v1', pc: 'pc.v1', site: 'site.v1' };

export interface Saved { layouts: Layout[]; activeId: string; pc: PcConfig | null; site: SiteConfig | null }

async function secureGet<T>(k: string): Promise<T | null> { try { const s = await SecureStore.getItemAsync(k); return s ? (JSON.parse(s) as T) : null; } catch { return null; } }

export async function loadSaved(): Promise<Saved> {
  let layouts: Layout[] = [];
  try { const raw = JSON.parse((await AsyncStorage.getItem(K.layouts)) || '[]'); for (const l of Array.isArray(raw) ? raw : []) { try { layouts.push(parseLayout(l)); } catch { /* skip a damaged layout */ } } } catch { /* */ }
  if (!layouts.length) layouts = templates();
  const active = (await AsyncStorage.getItem(K.active)) || '';
  const pc = await secureGet<PcConfig>(K.pc), site = await secureGet<SiteConfig>(K.site);
  return { layouts, activeId: layouts.some((l) => l.id === active) ? active : layouts[0].id, pc: pc && typeof pc.token === 'string' ? pc : null, site: site && typeof site.token === 'string' ? site : null };
}
export const saveLayouts = (l: Layout[]) => AsyncStorage.setItem(K.layouts, JSON.stringify(l));
export const saveActive = (id: string) => AsyncStorage.setItem(K.active, id);
export async function savePc(c: PcConfig | null) { if (c) await SecureStore.setItemAsync(K.pc, JSON.stringify(c)); else await SecureStore.deleteItemAsync(K.pc); }
export async function saveSite(c: SiteConfig | null) { if (c) await SecureStore.setItemAsync(K.site, JSON.stringify(c)); else await SecureStore.deleteItemAsync(K.site); }

export type OutputPref = 'pc' | 'bluetooth' | 'both';
export interface Prefs { fullscreen: boolean; autoUpdate: boolean; lastUpdateCheck: number; output: OutputPref; btAuto: boolean }
export async function loadPrefs(): Promise<Prefs> { try { const p = JSON.parse((await AsyncStorage.getItem(K.prefs)) || '{}'); return { fullscreen: p.fullscreen !== false, autoUpdate: p.autoUpdate !== false, lastUpdateCheck: Number(p.lastUpdateCheck) || 0, output: ['pc', 'bluetooth', 'both'].includes(p.output) ? p.output : 'pc', btAuto: p.btAuto === true }; } catch { return { fullscreen: true, autoUpdate: true, lastUpdateCheck: 0, output: 'pc', btAuto: false }; } }
export const savePrefs = (p: Prefs) => AsyncStorage.setItem(K.prefs, JSON.stringify(p));
