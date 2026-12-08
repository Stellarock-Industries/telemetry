// Bluetooth HID: this phone shows up to a PC / tablet / console as a keyboard, a mouse and a gamepad in one device.
// All the logic lives here (descriptor, key codes, report layout, press/release bookkeeping) with no native imports so it is unit tested.
// The native side (modules/stellarock-hid) only registers the descriptor with Android and forwards finished reports.
import { KEY_NAMES } from './keys';

export const REPORT_KEYBOARD = 1, REPORT_MOUSE = 2, REPORT_GAMEPAD = 3;

/** HID report descriptor for a composite device. Report 1 = keyboard (8 bytes), 2 = mouse (4), 3 = gamepad (9). */
export const REPORT_DESCRIPTOR: readonly number[] = [
  // Keyboard: modifiers (8 bits), reserved, 6 key slots
  0x05, 0x01, 0x09, 0x06, 0xa1, 0x01, 0x85, REPORT_KEYBOARD,
  0x05, 0x07, 0x19, 0xe0, 0x29, 0xe7, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x08, 0x81, 0x02,
  0x95, 0x01, 0x75, 0x08, 0x81, 0x01,
  0x95, 0x06, 0x75, 0x08, 0x15, 0x00, 0x25, 0x65, 0x05, 0x07, 0x19, 0x00, 0x29, 0x65, 0x81, 0x00,
  0xc0,
  // Mouse: 3 buttons, relative X, Y, wheel
  0x05, 0x01, 0x09, 0x02, 0xa1, 0x01, 0x85, REPORT_MOUSE, 0x09, 0x01, 0xa1, 0x00,
  0x05, 0x09, 0x19, 0x01, 0x29, 0x03, 0x15, 0x00, 0x25, 0x01, 0x95, 0x03, 0x75, 0x01, 0x81, 0x02,
  0x95, 0x01, 0x75, 0x05, 0x81, 0x01,
  0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x38, 0x15, 0x81, 0x25, 0x7f, 0x75, 0x08, 0x95, 0x03, 0x81, 0x06,
  0xc0, 0xc0,
  // Gamepad: 16 buttons, hat switch (4 bits + 4 padding), left stick X/Y, right stick X/Y (Z/Rz), two triggers (Rx/Ry)
  0x05, 0x01, 0x09, 0x05, 0xa1, 0x01, 0x85, REPORT_GAMEPAD,
  0x05, 0x09, 0x19, 0x01, 0x29, 0x10, 0x15, 0x00, 0x25, 0x01, 0x75, 0x01, 0x95, 0x10, 0x81, 0x02,
  0x05, 0x01, 0x09, 0x39, 0x15, 0x01, 0x25, 0x08, 0x35, 0x00, 0x46, 0x3b, 0x01, 0x65, 0x14, 0x75, 0x04, 0x95, 0x01, 0x81, 0x42,
  0x65, 0x00, 0x35, 0x00, 0x45, 0x00,
  0x75, 0x04, 0x95, 0x01, 0x81, 0x03,
  0x05, 0x01, 0x09, 0x30, 0x09, 0x31, 0x09, 0x32, 0x09, 0x35, 0x15, 0x00, 0x26, 0xff, 0x00, 0x75, 0x08, 0x95, 0x04, 0x81, 0x02,
  0x09, 0x33, 0x09, 0x34, 0x15, 0x00, 0x26, 0xff, 0x00, 0x75, 0x08, 0x95, 0x02, 0x81, 0x02,
  0xc0,
];
export const descriptorHex = (): string => REPORT_DESCRIPTOR.map((b) => b.toString(16).padStart(2, '0')).join('');

// ---------- keyboard ----------
/** USB HID usage codes (keyboard page) for every key name the app and the PC app know. */
export const KEY_USAGE: Record<string, number> = (() => {
  const u: Record<string, number> = {};
  'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => (u[c] = 0x04 + i));
  '123456789'.split('').forEach((c, i) => (u[c] = 0x1e + i)); u['0'] = 0x27;
  Object.assign(u, { enter: 0x28, esc: 0x29, backspace: 0x2a, tab: 0x2b, space: 0x2c, minus: 0x2d, equals: 0x2e, lbracket: 0x2f, rbracket: 0x30, backslash: 0x31, semicolon: 0x33, quote: 0x34, grave: 0x35, comma: 0x36, period: 0x37, slash: 0x38, capslock: 0x39 });
  for (let i = 1; i <= 12; i++) u['f' + i] = 0x39 + i;
  Object.assign(u, { insert: 0x49, home: 0x4a, pageup: 0x4b, delete: 0x4c, end: 0x4d, pagedown: 0x4e, right: 0x4f, left: 0x50, down: 0x51, up: 0x52, numlock: 0x53, numdiv: 0x54, nummul: 0x55, numsub: 0x56, numadd: 0x57, numenter: 0x58, numdot: 0x63 });
  for (let i = 1; i <= 9; i++) u['num' + i] = 0x58 + i; u['num0'] = 0x62;
  return u;
})();
export const MODIFIER_BIT: Record<string, number> = { lctrl: 0x01, lshift: 0x02, lalt: 0x04, rctrl: 0x10, rshift: 0x20, ralt: 0x40 };

export function keyboardReport(modifiers: number, usages: number[]): Uint8Array {
  const r = new Uint8Array(8); r[0] = modifiers & 0xff;
  for (let i = 0; i < 6; i++) r[2 + i] = usages[i] ?? 0;
  return r;
}
export function mouseReport(buttons: number, dx: number, dy: number, wheel = 0): Uint8Array {
  const c = (v: number) => Math.max(-127, Math.min(127, Math.round(v)));
  const r = new Uint8Array(4); r[0] = buttons & 7; r[1] = c(dx) & 0xff; r[2] = c(dy) & 0xff; r[3] = c(wheel) & 0xff; return r;
}

// ---------- gamepad ----------
export const PAD_BUTTONS = ['a', 'b', 'x', 'y', 'lb', 'rb', 'back', 'start', 'l3', 'r3', 'guide', 'lt', 'rt', 'dup', 'ddown', 'dleft', 'dright'] as const;
export type PadButton = (typeof PAD_BUTTONS)[number];
export const PAD_LABELS: Record<PadButton, string> = { a: 'A', b: 'B', x: 'X', y: 'Y', lb: 'LB', rb: 'RB', back: 'Back', start: 'Start', l3: 'L-stick click', r3: 'R-stick click', guide: 'Guide', lt: 'LT', rt: 'RT', dup: 'D-pad up', ddown: 'D-pad down', dleft: 'D-pad left', dright: 'D-pad right' };
const PAD_BIT: Partial<Record<PadButton, number>> = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, back: 6, start: 7, l3: 8, r3: 9, guide: 10 };
export const isPadButton = (v: unknown): v is PadButton => typeof v === 'string' && (PAD_BUTTONS as readonly string[]).includes(v);

export interface PadState { buttons: number; hat: number; lx: number; ly: number; rx: number; ry: number; lt: number; rt: number }
export const NEUTRAL_PAD: PadState = { buttons: 0, hat: 0, lx: 128, ly: 128, rx: 128, ry: 128, lt: 0, rt: 0 };
export function gamepadReport(s: PadState): Uint8Array {
  const r = new Uint8Array(9); r[0] = s.buttons & 0xff; r[1] = (s.buttons >> 8) & 0xff; r[2] = s.hat & 0x0f;
  r[3] = s.lx; r[4] = s.ly; r[5] = s.rx; r[6] = s.ry; r[7] = s.lt; r[8] = s.rt; return r;
}
/** Hat value 1..8 clockwise from up (0 = centred) for the four d-pad buttons. */
export function hatValue(up: boolean, right: boolean, down: boolean, left: boolean): number {
  if (up && left && !right && !down) return 8; if (up && right && !left && !down) return 2; if (down && right && !left && !up) return 4; if (down && left && !right && !up) return 6;
  if (up && !down) return 1; if (right && !left) return 3; if (down && !up) return 5; if (left && !right) return 7; return 0;
}
/** -1..1 (up/left negative) to a 0..255 axis with 128 at rest. */
export const axisByte = (v: number): number => Math.max(0, Math.min(255, Math.round(128 + Math.max(-1, Math.min(1, v)) * 127)));

// ---------- driver ----------
export interface Transport { sendReport(id: number, data: Uint8Array): void }
export interface Timers { setTimeout(fn: () => void, ms: number): any; clearTimeout(h: any): void; setInterval(fn: () => void, ms: number): any; clearInterval(h: any): void }
export type Phase = 'tap' | 'down' | 'up';
export const TAP_MS = 45, MOUSE_TICK_MS = 16, MOUSE_SPEED = 14, SEND_EVERY_MS = 16;
export type MouseButton = 'left' | 'right' | 'middle';
const MOUSE_BIT: Record<MouseButton, number> = { left: 1, right: 2, middle: 4 };

export class HidDriver {
  private keys = new Map<string, number>(); private pads = new Map<PadButton, number>(); private mouseBtns = new Map<MouseButton, number>();
  private pad: PadState = { ...NEUTRAL_PAD }; private mouseVec = { x: 0, y: 0 }; private mouseTimer: any = null;
  private padWait: any = null; private padDirty = false; private lastKb = ''; private tapTimers = new Set<any>();
  constructor(private t: Transport, private timers: Timers = { setTimeout: (f, m) => setTimeout(f, m), clearTimeout: (h) => clearTimeout(h), setInterval: (f, m) => setInterval(f, m), clearInterval: (h) => clearInterval(h) }) {}

  // keyboard
  private sendKeyboard() {
    let mods = 0; const usages: number[] = [];
    for (const k of this.keys.keys()) { if (MODIFIER_BIT[k]) mods |= MODIFIER_BIT[k]; else if (KEY_USAGE[k] !== undefined && usages.length < 6) usages.push(KEY_USAGE[k]); }
    const r = keyboardReport(mods, usages); const sig = r.join(','); if (sig === this.lastKb) return; this.lastKb = sig; this.t.sendReport(REPORT_KEYBOARD, r);
  }
  private hold<K>(m: Map<K, number>, k: K, down: boolean) { const n = (m.get(k) ?? 0) + (down ? 1 : -1); if (n <= 0) m.delete(k); else m.set(k, n); }
  private after(fn: () => void) { const h = this.timers.setTimeout(() => { this.tapTimers.delete(h); fn(); }, TAP_MS); this.tapTimers.add(h); }
  /** Press, release or tap a key combination (all keys go down together). */
  key(names: string[], phase: Phase) {
    const ks = names.map((n) => n.toLowerCase()).filter((n) => KEY_USAGE[n] !== undefined || MODIFIER_BIT[n]);
    if (!ks.length) return;
    if (phase === 'up') { ks.forEach((k) => this.hold(this.keys, k, false)); this.sendKeyboard(); return; }
    ks.forEach((k) => this.hold(this.keys, k, true)); this.sendKeyboard();
    if (phase === 'tap') this.after(() => { ks.forEach((k) => this.hold(this.keys, k, false)); this.sendKeyboard(); });
  }

  // gamepad
  private rebuildPad() {
    let b = 0; for (const k of this.pads.keys()) { const bit = PAD_BIT[k]; if (bit !== undefined) b |= 1 << bit; }
    this.pad.buttons = b; this.pad.hat = hatValue(this.pads.has('dup'), this.pads.has('dright'), this.pads.has('ddown'), this.pads.has('dleft'));
    this.pad.lt = this.pads.has('lt') ? 255 : this.analogLt; this.pad.rt = this.pads.has('rt') ? 255 : this.analogRt;
  }
  private analogLt = 0; private analogRt = 0;
  private sendPad() {
    if (this.padWait) { this.padDirty = true; return; }
    this.t.sendReport(REPORT_GAMEPAD, gamepadReport(this.pad)); this.padDirty = false;
    this.padWait = this.timers.setTimeout(() => { this.padWait = null; if (this.padDirty) this.sendPad(); }, SEND_EVERY_MS);
  }
  padButton(name: PadButton, phase: Phase) {
    if (!isPadButton(name)) return;
    if (phase === 'up') { this.hold(this.pads, name, false); this.rebuildPad(); this.sendPad(); return; }
    this.hold(this.pads, name, true); this.rebuildPad(); this.sendPad();
    if (phase === 'tap') this.after(() => { this.hold(this.pads, name, false); this.rebuildPad(); this.sendPad(); });
  }
  /** Analog stick: x,y from -1 to 1. 'mouse' moves the pointer instead. */
  stick(side: 'left' | 'right' | 'mouse', x: number, y: number) {
    if (side === 'mouse') { this.mouseVec = { x, y }; this.mouseLoop(); return; }
    const bx = axisByte(x), by = axisByte(y);
    if (side === 'left') { this.pad.lx = bx; this.pad.ly = by; } else { this.pad.rx = bx; this.pad.ry = by; }
    this.sendPad();
  }
  trigger(side: 'left' | 'right', v: number) { const b = Math.max(0, Math.min(255, Math.round(v * 255))); if (side === 'left') this.analogLt = b; else this.analogRt = b; this.rebuildPad(); this.sendPad(); }

  // mouse
  private mouseButtons() { let b = 0; for (const k of this.mouseBtns.keys()) b |= MOUSE_BIT[k]; return b; }
  mouseButton(name: MouseButton, phase: Phase) {
    if (!(name in MOUSE_BIT)) return;
    const send = () => this.t.sendReport(REPORT_MOUSE, mouseReport(this.mouseButtons(), 0, 0));
    if (phase === 'up') { this.hold(this.mouseBtns, name, false); send(); return; }
    this.hold(this.mouseBtns, name, true); send();
    if (phase === 'tap') this.after(() => { this.hold(this.mouseBtns, name, false); send(); });
  }
  mouseMove(dx: number, dy: number, wheel = 0) { this.t.sendReport(REPORT_MOUSE, mouseReport(this.mouseButtons(), dx, dy, wheel)); }
  private mouseLoop() {
    const moving = Math.abs(this.mouseVec.x) > 0.02 || Math.abs(this.mouseVec.y) > 0.02;
    if (moving && !this.mouseTimer) this.mouseTimer = this.timers.setInterval(() => this.mouseMove(this.mouseVec.x * MOUSE_SPEED, this.mouseVec.y * MOUSE_SPEED), MOUSE_TICK_MS);
    if (!moving && this.mouseTimer) { this.timers.clearInterval(this.mouseTimer); this.mouseTimer = null; }
  }

  /** Lets go of everything (page change, app in the background, Bluetooth host lost). */
  releaseAll() {
    for (const h of this.tapTimers) this.timers.clearTimeout(h); this.tapTimers.clear();
    this.keys.clear(); this.lastKb = ''; this.sendKeyboard();
    this.pads.clear(); this.analogLt = this.analogRt = 0; this.pad = { ...NEUTRAL_PAD }; if (this.padWait) { this.timers.clearTimeout(this.padWait); this.padWait = null; } this.sendPad();
    this.mouseBtns.clear(); this.mouseVec = { x: 0, y: 0 }; this.mouseLoop(); this.t.sendReport(REPORT_MOUSE, mouseReport(0, 0, 0));
  }
}
