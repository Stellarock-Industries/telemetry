'use strict';
/**
 * Custom panel layouts ("Panels" tab). Saved as layouts.json in the app data folder, one file per PC.
 * Everything that comes from disk or from an imported file goes through sanitize(): unknown keys are dropped, numbers clamped,
 * strings length-limited, so a hand-edited or shared file can never inject markup or unbounded data.
 */
const fs = require('fs');
const path = require('path');

const COLS = 12;
const LIMITS = { pages: 20, widgets: 150, bytes: 512 * 1024 };
const TYPES = ['bar', 'gauge', 'value', 'text', 'light', 'weapons', 'countermeasures', 'graph', 'button', 'label'];
const MODES = ['action', 'group', 'page'];
const COLORS = ['gold', 'green', 'blue', 'red', 'amber', 'white'];
const PATH_RE = /^[A-Za-z0-9_.\[\]=\-]{0,120}$/;
const ACTION_RE = /^[A-Za-z0-9_.\-]{0,100}$/;

const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, n) : '');
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const int = (v, lo, hi, d) => Math.round(num(v, lo, hi, d));
const id = (v, fallback) => { const s = str(v, 40).replace(/[^A-Za-z0-9_-]/g, ''); return s || fallback; };
const NUM_OPTS = { min: [-1e9, 1e9], max: [-1e9, 1e9], dec: [0, 4], scale: [-1e9, 1e9], warnLow: [-1e9, 1e9], warnHigh: [-1e9, 1e9], win: [5, 600], hold: [0, 10000] };

function sanitizeOpts(o) {
  o = o && typeof o === 'object' ? o : {}; const out = {};
  for (const [k, [lo, hi]] of Object.entries(NUM_OPTS)) if (o[k] !== undefined && o[k] !== null && o[k] !== '' && Number.isFinite(Number(o[k]))) out[k] = k === 'dec' || k === 'win' || k === 'hold' ? int(o[k], lo, hi, 0) : num(o[k], lo, hi, 0);
  if (typeof o.unit === 'string') out.unit = str(o.unit, 12);
  if (typeof o.group === 'string') out.group = str(o.group, 30);
  if (typeof o.target === 'string') out.target = str(o.target, 40);
  if (COLORS.includes(o.color)) out.color = o.color;
  if (MODES.includes(o.mode)) out.mode = o.mode;
  if (typeof o.action === 'string' && ACTION_RE.test(o.action)) out.action = o.action;
  if (typeof o.state === 'string' && PATH_RE.test(o.state)) out.state = o.state;
  for (const k of ['vertical', 'invert', 'big', 'asPct']) if (typeof o[k] === 'boolean') out[k] = o[k];
  return out;
}
function sanitizeWidget(w, i) {
  if (!w || typeof w !== 'object' || !TYPES.includes(w.type)) return null;
  const x = int(w.x, 0, COLS - 1, 0), ww = int(w.w, 1, COLS, 3);
  return { id: id(w.id, 'w' + i), type: w.type, x: Math.min(x, COLS - ww), y: int(w.y, 0, 400, 0), w: ww, h: int(w.h, 1, 30, 2), title: str(w.title, 40), src: typeof w.src === 'string' && PATH_RE.test(w.src) ? w.src : '', opts: sanitizeOpts(w.opts) };
}
function sanitizePage(p, i) {
  if (!p || typeof p !== 'object') return null;
  const seen = new Set(), widgets = [];
  for (const [n, w] of (Array.isArray(p.widgets) ? p.widgets : []).slice(0, LIMITS.widgets).entries()) { const s = sanitizeWidget(w, n); if (!s) continue; while (seen.has(s.id)) s.id += 'x'; seen.add(s.id); widgets.push(s); }
  return { id: id(p.id, 'p' + i), name: str(p.name, 30) || 'Page ' + (i + 1), accent: /^#[0-9a-fA-F]{6}$/.test(p.accent) ? p.accent : '#d4a73a', scale: num(p.scale, 0.7, 1.6, 1), widgets };
}
/** -> a clean layout, or null if the input is not a layout at all. */
function sanitize(l) {
  if (!l || typeof l !== 'object' || !Array.isArray(l.pages)) return null;
  const seen = new Set(), pages = [];
  for (const [i, p] of l.pages.slice(0, LIMITS.pages).entries()) { const s = sanitizePage(p, i); if (!s) continue; while (seen.has(s.id)) s.id += 'x'; seen.add(s.id); pages.push(s); }
  const active = pages.some((p) => p.id === l.active) ? l.active : (pages[0] && pages[0].id) || '';
  return { v: 1, active, pages };
}

class LayoutStore {
  constructor(dir) { this.file = path.join(dir, 'layouts.json'); }
  /** -> a layout, or null when nothing is saved yet (the page then offers the built-in templates). */
  load() { try { return sanitize(JSON.parse(fs.readFileSync(this.file, 'utf8'))); } catch { return null; } }
  save(layout) {
    const clean = sanitize(layout); if (!clean) throw new Error('That is not a valid layout.');
    const text = JSON.stringify(clean, null, 1); if (Buffer.byteLength(text) > LIMITS.bytes) throw new Error('The layout is too large.');
    fs.mkdirSync(path.dirname(this.file), { recursive: true }); const tmp = this.file + '.tmp'; fs.writeFileSync(tmp, text, { mode: 0o600 }); fs.renameSync(tmp, this.file);   // atomic: a crash never leaves half a file
    return clean;
  }
}
/** Reads a file the user picked to import. Only the layout shape is accepted. */
function readImport(file) {
  const st = fs.statSync(file); if (st.size > LIMITS.bytes) throw new Error('That file is too large to be a layout.');
  const l = sanitize(JSON.parse(fs.readFileSync(file, 'utf8'))); if (!l || !l.pages.length) throw new Error('That file is not a Stellarock panel layout.');
  return l;
}
module.exports = { sanitize, LayoutStore, readImport, COLS, TYPES, LIMITS };
