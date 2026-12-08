// Decides where a button press goes: the PC link, the Bluetooth controller, or both, and runs toggles and macros.
// Plain TypeScript so it is unit tested; the app gives it the real PC connection and the real HID driver.
import type { ButtonW } from './layout';
import { PadButton, Phase, TAP_MS, Timers, MouseButton } from './hid';

export type OutputMode = 'pc' | 'bluetooth' | 'both';
export interface HidLike { key(names: string[], p: Phase): void; padButton(n: PadButton, p: Phase): void; mouseButton(n: MouseButton, p: Phase): void; stick(side: 'left' | 'right' | 'mouse', x: number, y: number): void; releaseAll(): void }
export interface Targets {
  mode(): OutputMode;
  pc(keys: string[], mode: 'tap' | 'down' | 'up'): Promise<void>;
  hid: HidLike; hidReady(): boolean;
  say(message: string): void; timers: Timers;
}
type Btn = Pick<ButtonW, 'id' | 'kind' | 'keys' | 'pad' | 'mouse' | 'macro' | 'mode'>;

export class OutputRouter {
  private latched = new Map<string, boolean>(); private pcHeld = new Map<string, string[]>(); private macroRun = 0; private macroTimers = new Set<any>(); private lastWarn = 0;
  constructor(private d: Targets) {}

  private warn(m: string) { const n = Date.now(); if (n - this.lastWarn > 1500) { this.lastWarn = n; this.d.say(m); } }
  private useHid(): boolean {
    if (this.d.mode() === 'pc') { this.warn('This button needs the Bluetooth controller. Turn it on in Settings.'); return false; }
    if (!this.d.hidReady()) { this.warn('The Bluetooth controller is not connected to a device yet. See Settings.'); return false; }
    return true;
  }
  /** Key combination to the chosen target(s). */
  private keys(keys: string[], phase: Phase, holdId = '') {
    const m = this.d.mode();
    if (m !== 'bluetooth') {
      if (holdId) { if (phase === 'down') this.pcHeld.set(holdId, keys); else if (phase === 'up') this.pcHeld.delete(holdId); }
      this.d.pc(keys, phase).catch((e) => { if (m === 'pc' || !this.d.hidReady()) this.warn(e && e.message ? e.message : 'The key press failed.'); });
    }
    if (m !== 'pc') { if (this.d.hidReady()) this.d.hid.key(keys, phase); else if (m === 'bluetooth') this.warn('The Bluetooth controller is not connected to a device yet. See Settings.'); }
  }

  /** phase: 'tap' for a press-and-release, 'down'/'up' while a hold-style button is held. */
  button(w: Btn, phase: Phase) {
    let p = phase;
    if (w.mode === 'toggle' && w.kind !== 'macro') { if (phase !== 'tap') return; const on = !this.latched.get(w.id); this.latched.set(w.id, on); p = on ? 'down' : 'up'; }
    switch (w.kind ?? 'keys') {
      case 'keys': if (w.keys.length) this.keys(w.keys, p, w.id); break;
      case 'pad': if (this.useHid()) this.d.hid.padButton(w.pad as PadButton, p); break;
      case 'mouse': if (this.useHid()) this.d.hid.mouseButton(w.mouse, p); break;
      case 'macro': if (phase === 'tap' || phase === 'down') this.runMacro(w); break;
    }
  }
  isLatched(id: string) { return !!this.latched.get(id); }

  private runMacro(w: Btn) {
    if (!w.macro.length || this.macroTimers.size) return;   // one macro at a time; a second press while it runs is ignored
    const run = ++this.macroRun; let i = 0; const T = this.d.timers;
    const later = (fn: () => void, ms: number) => { const h = T.setTimeout(() => { this.macroTimers.delete(h); if (run === this.macroRun) fn(); }, ms); this.macroTimers.add(h); };
    const step = () => {
      if (i >= w.macro.length) return; const s = w.macro[i++];
      if (s.keys.length) { this.keys(s.keys, 'down'); later(() => { this.keys(s.keys, 'up'); later(step, s.ms); }, TAP_MS); } else later(step, s.ms);
    };
    step();
  }

  stick(side: 'left' | 'right' | 'mouse', x: number, y: number) { if (this.d.mode() === 'pc' || !this.d.hidReady()) { if (x || y) this.useHid(); return; } this.d.hid.stick(side, x, y); }

  /** Let go of everything held (page change, app in the background, Bluetooth device lost). */
  releaseAll() {
    this.macroRun++; for (const h of this.macroTimers) this.d.timers.clearTimeout(h); this.macroTimers.clear();
    for (const [, keys] of this.pcHeld) this.d.pc(keys, 'up').catch(() => {}); this.pcHeld.clear(); this.latched.clear();
    this.d.hid.releaseAll();
  }
}
