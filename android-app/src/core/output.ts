// Runs button presses over the PC link: taps, hold-while-pressed, toggles (latched on/off) and macros (a short key sequence).
// Plain TypeScript so it is unit tested; the app gives it the real PC connection.
import type { ButtonW } from './layout';

export type Phase = 'tap' | 'down' | 'up';
export const TAP_MS = 40;   // how long a macro step holds its keys before letting go
export interface Timers { setTimeout(fn: () => void, ms: number): any; clearTimeout(h: any): void }
export interface Targets {
  pc(keys: string[], mode: Phase): Promise<void>;
  action(name: string, holdMs: number): Promise<void>;
  say(message: string): void; timers: Timers;
}
type Btn = Pick<ButtonW, 'id' | 'kind' | 'action' | 'holdMs' | 'keys' | 'macro' | 'mode'>;

export class OutputRouter {
  private latched = new Map<string, boolean>(); private held = new Map<string, string[]>(); private macroRun = 0; private macroTimers = new Set<any>(); private lastWarn = 0;
  constructor(private d: Targets) {}

  private warn(m: string) { const n = Date.now(); if (n - this.lastWarn > 1500) { this.lastWarn = n; this.d.say(m); } }
  private keys(keys: string[], phase: Phase, holdId = '') {
    if (holdId) { if (phase === 'down') this.held.set(holdId, keys); else if (phase === 'up') this.held.delete(holdId); }
    this.d.pc(keys, phase).catch((e) => this.warn(e && e.message ? e.message : 'The key press failed.'));
  }

  /** phase: 'tap' for a press-and-release, 'down'/'up' while a hold-style button is held. */
  button(w: Btn, phase: Phase) {
    let p = phase;
    if (w.mode === 'toggle' && w.kind !== 'macro') { if (phase !== 'tap') return; const on = !this.latched.get(w.id); this.latched.set(w.id, on); p = on ? 'down' : 'up'; }
    switch (w.kind ?? 'keys') {
      case 'action': if (w.action && (phase === 'tap' || phase === 'down')) this.d.action(w.action, w.holdMs || 0).catch((e) => this.warn(e && e.message ? e.message : 'The action failed.')); break;
      case 'keys': if (w.keys.length) this.keys(w.keys, p, w.id); break;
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

  /** Let go of everything held (page change, app in the background). */
  releaseAll() {
    this.macroRun++; for (const h of this.macroTimers) this.d.timers.clearTimeout(h); this.macroTimers.clear();
    for (const [, keys] of this.held) this.d.pc(keys, 'up').catch(() => {}); this.held.clear(); this.latched.clear();
  }
}
