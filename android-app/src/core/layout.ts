// Panel layouts: pages of widgets on a grid. Plain data (JSON), validated on import, so a shared layout can never carry anything but this shape.
import { isKey, MAX_CHORD } from './keys';
import { validPath, Format } from './bindings';
import { isIcon } from './icons';
import { MODELS } from './hologram';

export const LAYOUT_VERSION = 1;
export const MAX_PAGES = 12, MAX_WIDGETS = 120;
export const COLORS = ['gold', 'blue', 'green', 'red', 'purple', 'grey', 'cyan', 'orange'] as const;
export const BUTTON_STYLES = ['classic', 'neon', 'slab', 'hex', 'tactical', 'round', 'switch', 'minimal'] as const;
export type ButtonStyle = (typeof BUTTON_STYLES)[number];
export const GAUGE_STYLES = ['bar', 'segments', 'ring'] as const;
export type GaugeStyle = (typeof GAUGE_STYLES)[number];
export type Color = (typeof COLORS)[number];
export type Orientation = 'landscape' | 'portrait' | 'auto';

interface Base { id: string; x: number; y: number; w: number; h: number; label: string; color: Color }
export const ACTION_KINDS = ['action', 'keys', 'macro'] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];
export const BUTTON_MODES = ['tap', 'hold', 'toggle'] as const;
export type ButtonMode = (typeof BUTTON_MODES)[number];
export const MAX_MACRO_STEPS = 12, MAX_MACRO_MS = 5000, MAX_HOLD_MS = 10000;
export const ACTION_NAME_RE = /^[A-Za-z0-9_.\-]{1,100}$/;
export interface MacroStep { keys: string[]; ms: number }
/** What a button does: a Star Citizen game action, a key combination, or a macro (a short sequence of key presses). All go over the PC link. */
export interface ButtonW extends Base { type: 'button'; kind: ActionKind; action: string; holdMs: number; keys: string[]; macro: MacroStep[]; mode: ButtonMode; bind: string; style: ButtonStyle; icon: string }
export interface ReadoutW extends Base { type: 'readout'; bind: string; format: Format; unit: string; decimals: number; scale: number }
export interface GaugeW extends Base { type: 'gauge'; bind: string; min: number; max: number; unit: string; vertical: boolean; style: GaugeStyle; warnBelow?: number; warnAbove?: number }
export interface StatusW extends Base { type: 'status'; items: { label: string; bind: string }[] }
export interface TextW extends Base { type: 'text'; size: 'sm' | 'md' | 'lg' }
export interface OnlineW extends Base { type: 'online' }
export interface HologramW extends Base { type: 'hologram'; model: string }
export interface PageW extends Base { type: 'page'; target: string }
export type Widget = ButtonW | ReadoutW | GaugeW | StatusW | TextW | OnlineW | HologramW | PageW;
export type WidgetType = Widget['type'];
export interface Page { id: string; name: string; widgets: Widget[] }
export interface Layout { v: number; id: string; name: string; orientation: Orientation; cols: number; rows: number; pages: Page[] }

export class LayoutError extends Error {}
const fail = (m: string): never => { throw new LayoutError(m); };
const str = (v: unknown, max: number, what: string, req = false): string => {
  if (v === undefined || v === null) { if (req) fail(what + ' is missing.'); return ''; }
  if (typeof v !== 'string') return fail(what + ' must be text.');
  return v.slice(0, max);
};
const num = (v: unknown, lo: number, hi: number, what: string, def?: number): number => {
  if (v === undefined || v === null) { if (def !== undefined) return def; return fail(what + ' is missing.'); }
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail(what + ' must be a number.');
  return Math.max(lo, Math.min(hi, v));
};
const id = (v: unknown, what: string): string => { const s = str(v, 40, what, true); if (!/^[A-Za-z0-9_-]{1,40}$/.test(s)) fail(what + ' is not valid.'); return s; };
const bindOf = (v: unknown, what: string): string => { if (v === undefined || v === null || v === '') return ''; if (!validPath(v)) return fail(what + ' is not a valid data path.'); return v; };

export function parseWidget(raw: any, cols: number, rows: number): Widget {
  if (!raw || typeof raw !== 'object') fail('A widget is not an object.');
  const base: Base = {
    id: id(raw.id, 'Widget id'), label: str(raw.label, 40, 'Label'), color: (COLORS as readonly string[]).includes(raw.color) ? raw.color : 'gold',
    x: Math.floor(num(raw.x, 0, cols - 1, 'x')), y: Math.floor(num(raw.y, 0, rows - 1, 'y')), w: 1, h: 1,
  };
  base.w = Math.floor(num(raw.w, 1, cols, 'Width')); base.h = Math.floor(num(raw.h, 1, rows, 'Height'));
  base.w = Math.min(base.w, cols - base.x); base.h = Math.min(base.h, rows - base.y);
  switch (raw.type) {
    case 'button': {
      const keys = raw.keys === undefined ? [] : raw.keys;
      if (!Array.isArray(keys) || keys.length > MAX_CHORD) fail('Keys must be a list of up to ' + MAX_CHORD + '.');
      const ks = keys.map((k: unknown) => { if (!isKey(k)) fail('Unknown key: ' + String(k).slice(0, 20)); return (k as string).toLowerCase(); });
      if (new Set(ks).size !== ks.length) fail('A key is listed twice in one button.');
      const kind: ActionKind = (ACTION_KINDS as readonly string[]).includes(raw.kind) ? raw.kind : 'keys';
      const action = raw.action === undefined || raw.action === null ? '' : str(raw.action, 100, 'Action name');
      if (action && !ACTION_NAME_RE.test(action)) fail('Action name is not valid.');
      const holdMs = Math.floor(num(raw.holdMs, 0, MAX_HOLD_MS, 'Hold duration', 0));
      const macro: MacroStep[] = []; const mr = raw.macro === undefined || raw.macro === null ? [] : raw.macro;
      if (!Array.isArray(mr) || mr.length > MAX_MACRO_STEPS) fail('A macro has up to ' + MAX_MACRO_STEPS + ' steps.');
      for (const m of mr) {
        const mk = m && m.keys === undefined ? [] : m && m.keys; if (!Array.isArray(mk) || mk.length > MAX_CHORD) fail('Each macro step holds up to ' + MAX_CHORD + ' keys.');
        macro.push({ keys: mk.map((k: unknown) => { if (!isKey(k)) fail('Unknown key in a macro: ' + String(k).slice(0, 20)); return (k as string).toLowerCase(); }), ms: Math.floor(num(m.ms, 0, MAX_MACRO_MS, 'Macro delay', 100)) });
      }
      return { ...base, type: 'button', kind, action, holdMs, keys: ks, macro,
        mode: (BUTTON_MODES as readonly string[]).includes(raw.mode) ? raw.mode : 'tap', bind: bindOf(raw.bind, 'Indicator'), style: (BUTTON_STYLES as readonly string[]).includes(raw.style) ? raw.style : 'classic', icon: isIcon(raw.icon) ? raw.icon : '' };
    }
    case 'readout': return { ...base, type: 'readout', bind: bindOf(raw.bind, 'Data'), format: ['number', 'percent', 'text', 'onoff'].includes(raw.format) ? raw.format : 'number', unit: str(raw.unit, 10, 'Unit'), decimals: Math.floor(num(raw.decimals, 0, 4, 'Decimals', 0)), scale: num(raw.scale, -1e6, 1e6, 'Scale', 1) };
    case 'gauge': {
      const g: GaugeW = { ...base, type: 'gauge', bind: bindOf(raw.bind, 'Data'), min: num(raw.min, -1e9, 1e9, 'Min', 0), max: num(raw.max, -1e9, 1e9, 'Max', 100), unit: str(raw.unit, 10, 'Unit'), vertical: raw.vertical === true, style: (GAUGE_STYLES as readonly string[]).includes(raw.style) ? raw.style : 'bar' };
      if (g.max <= g.min) fail('Gauge max must be bigger than min.');
      if (raw.warnBelow !== undefined && raw.warnBelow !== null) g.warnBelow = num(raw.warnBelow, -1e9, 1e9, 'Warn below');
      if (raw.warnAbove !== undefined && raw.warnAbove !== null) g.warnAbove = num(raw.warnAbove, -1e9, 1e9, 'Warn above');
      return g;
    }
    case 'status': {
      const items = raw.items === undefined ? [] : raw.items; if (!Array.isArray(items) || items.length > 16) fail('Status lists hold up to 16 items.');
      return { ...base, type: 'status', items: items.map((it: any) => ({ label: str(it && it.label, 20, 'Item label'), bind: bindOf(it && it.bind, 'Item data') })) };
    }
    case 'text': return { ...base, type: 'text', size: ['sm', 'md', 'lg'].includes(raw.size) ? raw.size : 'md' };
    case 'online': return { ...base, type: 'online' };
    case 'hologram': return { ...base, type: 'hologram', model: raw.model === 'auto' || (MODELS as readonly string[]).includes(raw.model) ? raw.model : 'auto' };
    case 'page': return { ...base, type: 'page', target: id(raw.target, 'Page target') };
    default: return fail('Unknown widget type: ' + String(raw.type).slice(0, 20));
  }
}

export function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Strict: throws LayoutError with a readable message. Overlapping widgets are moved to free space or rejected. */
export function parseLayout(raw: unknown): Layout {
  const r = raw as any;
  if (!r || typeof r !== 'object' || Array.isArray(r)) fail('That is not a layout.');
  if (r.v !== LAYOUT_VERSION) fail('This layout is from a different version of the app (v' + String(r.v) + ').');
  const cols = Math.floor(num(r.cols, 4, 24, 'Columns')), rows = Math.floor(num(r.rows, 3, 16, 'Rows'));
  if (!Array.isArray(r.pages) || r.pages.length < 1 || r.pages.length > MAX_PAGES) fail('A layout needs 1 to ' + MAX_PAGES + ' pages.');
  const pageIds = new Set<string>(); let total = 0;
  const pages: Page[] = r.pages.map((p: any) => {
    const pid = id(p && p.id, 'Page id'); if (pageIds.has(pid)) fail('Two pages share an id.'); pageIds.add(pid);
    if (!Array.isArray(p.widgets)) fail('A page has no widget list.');
    const seen = new Set<string>(); const widgets: Widget[] = [];
    for (const wr of p.widgets) {
      if (wr && wr.type === 'stick') continue;   // Bluetooth stick widgets from an older version are dropped
      total++; if (total > MAX_WIDGETS) fail('Too many widgets (max ' + MAX_WIDGETS + ').');
      const w = parseWidget(wr, cols, rows); if (seen.has(w.id)) fail('Two widgets share an id.'); seen.add(w.id);
      if (widgets.some((o) => overlaps(o, w))) fail('Widgets overlap on page "' + str(p.name, 30, 'Page name') + '".');
      widgets.push(w);
    }
    return { id: pid, name: str(p.name, 30, 'Page name', true) || 'Page', widgets };
  });
  for (const p of pages) for (const w of p.widgets) if (w.type === 'page' && !pageIds.has(w.target)) fail('A page button points to a page that does not exist.');
  return { v: LAYOUT_VERSION, id: id(r.id, 'Layout id'), name: str(r.name, 40, 'Layout name', true) || 'Layout', orientation: ['landscape', 'portrait', 'auto'].includes(r.orientation) ? r.orientation : 'landscape', cols, rows, pages };
}

// ---------- editing (pure functions: they return a new layout, or null when the change is not allowed) ----------
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const find = (l: Layout, pageId: string) => l.pages.find((p) => p.id === pageId);
export function canPlace(l: Layout, pageId: string, rect: { x: number; y: number; w: number; h: number }, ignoreId?: string): boolean {
  const p = find(l, pageId); if (!p) return false;
  if (rect.x < 0 || rect.y < 0 || rect.w < 1 || rect.h < 1 || rect.x + rect.w > l.cols || rect.y + rect.h > l.rows) return false;
  return !p.widgets.some((o) => o.id !== ignoreId && overlaps(o, rect));
}
export function firstFree(l: Layout, pageId: string, w: number, h: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= l.rows; y++) for (let x = 0; x + w <= l.cols; x++) if (canPlace(l, pageId, { x, y, w, h })) return { x, y };
  return null;
}
export function moveWidget(l: Layout, pageId: string, wid: string, x: number, y: number): Layout | null {
  const w = find(l, pageId)?.widgets.find((o) => o.id === wid); if (!w || !canPlace(l, pageId, { x, y, w: w.w, h: w.h }, wid)) return null;
  const n = clone(l); const t = find(n, pageId)!.widgets.find((o) => o.id === wid)!; t.x = x; t.y = y; return n;
}
export function resizeWidget(l: Layout, pageId: string, wid: string, w: number, h: number): Layout | null {
  const cur = find(l, pageId)?.widgets.find((o) => o.id === wid); if (!cur || !canPlace(l, pageId, { x: cur.x, y: cur.y, w, h }, wid)) return null;
  const n = clone(l); const t = find(n, pageId)!.widgets.find((o) => o.id === wid)!; t.w = w; t.h = h; return n;
}
export const newId = (prefix = 'w') => prefix + Math.random().toString(36).slice(2, 9);
export const DEFAULT_SIZE: Record<WidgetType, { w: number; h: number }> = { button: { w: 2, h: 2 }, readout: { w: 3, h: 2 }, gauge: { w: 3, h: 1 }, status: { w: 3, h: 2 }, text: { w: 3, h: 1 }, online: { w: 3, h: 3 }, hologram: { w: 5, h: 5 }, page: { w: 2, h: 1 } };
export function blankWidget(type: WidgetType, pageId: string, targetPage = ''): Widget {
  const b = { id: newId(), x: 0, y: 0, ...DEFAULT_SIZE[type], label: '', color: 'gold' as Color };
  switch (type) {
    case 'button': return { ...b, type, label: 'Button', kind: 'action', action: '', holdMs: 0, keys: [], macro: [], mode: 'tap', bind: '', style: 'classic', icon: '' };
    case 'readout': return { ...b, type, label: 'Speed', bind: 'ship.flight.speed', format: 'number', unit: 'm/s', decimals: 0, scale: 1 };
    case 'gauge': return { ...b, type, label: 'Hull', bind: 'ship.hull', min: 0, max: 100, unit: '%', vertical: false, style: 'bar', warnBelow: 25 };
    case 'status': return { ...b, type, label: 'Systems', items: [{ label: 'Gear', bind: 'ship.gear' }, { label: 'Lights', bind: 'ship.lights' }] };
    case 'text': return { ...b, type, label: 'Heading', size: 'md' };
    case 'online': return { ...b, type, label: 'Org online' };
    case 'hologram': return { ...b, type, label: 'Ship', model: 'auto' };
    case 'page': return { ...b, type, label: 'Page', target: targetPage || pageId };
  }
}
export function addWidget(l: Layout, pageId: string, w: Widget): Layout | null {
  if (!find(l, pageId) || l.pages.reduce((a, q) => a + q.widgets.length, 0) >= MAX_WIDGETS) return null;
  // Largest size that still fits, trying the requested size first and shrinking one side at a time.
  const sizes: { w: number; h: number }[] = [];
  for (let ww = Math.min(w.w, l.cols); ww >= 1; ww--) for (let hh = Math.min(w.h, l.rows); hh >= 1; hh--) sizes.push({ w: ww, h: hh });
  sizes.sort((a, b) => b.w * b.h - a.w * a.h || b.w - a.w);
  for (const sz of sizes) {
    const spot = firstFree(l, pageId, sz.w, sz.h); if (!spot) continue;
    const n = clone(l); find(n, pageId)!.widgets.push({ ...w, ...spot, ...sz }); return n;
  }
  return null;
}
export function updateWidget(l: Layout, pageId: string, w: Widget): Layout | null {
  const n = clone(l); const p = find(n, pageId); if (!p) return null; const i = p.widgets.findIndex((o) => o.id === w.id); if (i < 0) return null;
  try { p.widgets[i] = parseWidget({ ...w, x: p.widgets[i].x, y: p.widgets[i].y, w: p.widgets[i].w, h: p.widgets[i].h }, l.cols, l.rows); } catch { return null; }
  return n;
}
export function removeWidget(l: Layout, pageId: string, wid: string): Layout {
  const n = clone(l); const p = find(n, pageId); if (p) p.widgets = p.widgets.filter((o) => o.id !== wid); return n;
}
export function duplicateWidget(l: Layout, pageId: string, wid: string): Layout | null {
  const w = find(l, pageId)?.widgets.find((o) => o.id === wid); if (!w) return null;
  return addWidget(l, pageId, { ...clone(w), id: newId() });
}
export function configureLayout(l: Layout, patch: { cols?: number; rows?: number; orientation?: Orientation }): Layout | null {
  const cols = patch.cols !== undefined ? Math.max(4, Math.min(24, Math.floor(patch.cols))) : l.cols;
  const rows = patch.rows !== undefined ? Math.max(3, Math.min(16, Math.floor(patch.rows))) : l.rows;
  const orientation = patch.orientation && (['landscape', 'portrait', 'auto'] as const).includes(patch.orientation) ? patch.orientation : l.orientation;
  for (const p of l.pages) for (const w of p.widgets) if (w.x + w.w > cols || w.y + w.h > rows) return null;
  return { ...clone(l), cols, rows, orientation };
}
export function addPage(l: Layout, name: string): Layout | null {
  if (l.pages.length >= MAX_PAGES) return null; const n = clone(l); n.pages.push({ id: newId('p'), name: name.slice(0, 30) || 'Page', widgets: [] }); return n;
}
export function removePage(l: Layout, pageId: string): Layout | null {
  if (l.pages.length <= 1) return null; const n = clone(l); n.pages = n.pages.filter((p) => p.id !== pageId);
  for (const p of n.pages) p.widgets = p.widgets.filter((w) => !(w.type === 'page' && w.target === pageId)); return n;
}
export function renamePage(l: Layout, pageId: string, name: string): Layout { const n = clone(l); const p = find(n, pageId); if (p) p.name = name.slice(0, 30) || p.name; return n; }
/** Export is just the layout JSON; import goes through parseLayout. A fresh id is given so an import never overwrites an existing layout. */
export const exportLayout = (l: Layout): string => JSON.stringify(l, null, 1);
export function importLayout(text: string): Layout {
  if (text.length > 400000) throw new LayoutError('That layout is too large.');
  let raw: unknown; try { raw = JSON.parse(text); } catch { throw new LayoutError('That is not valid layout text.'); }
  const l = parseLayout(raw); return { ...l, id: newId('l') };
}
