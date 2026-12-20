import test from 'node:test';
import assert from 'node:assert/strict';
import { OutputRouter, Timers } from '../src/core/output';

const mk = () => {
  let now = 0, seq = 0; const q = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = { setTimeout: (fn, ms) => { q.set(++seq, { at: now + ms, fn }); return seq; }, clearTimeout: (h) => { q.delete(h); } };
  const advance = (ms: number) => { const end = now + ms; for (;;) { let n: [number, { at: number; fn: () => void }] | null = null; for (const [h, e] of q) if (e.at <= end && (!n || e.at < n[1].at)) n = [h, e]; if (!n) break; q.delete(n[0]); now = n[1].at; n[1].fn(); } now = end; };
  const log: string[] = []; const actLog: string[] = []; const said: string[] = []; let pcFail = false;
  const r = new OutputRouter({ say: (m) => said.push(m), timers, pc: async (k, m) => { log.push(k.join('+') + ':' + m); if (pcFail) throw new Error('PC not connected'); }, action: async (n, h) => { actLog.push(n + ':' + h); if (pcFail) throw new Error('PC not connected'); } });
  return { r, log, actLog, said, advance, failPc: () => { pcFail = true; } };
};
const btn = (o: any) => ({ id: 'b1', kind: 'keys', action: '', holdMs: 0, keys: [], macro: [], mode: 'tap', ...o });

test('keys go over the PC link; a button with no keys does nothing', () => {
  let t = mk(); t.r.button(btn({ keys: ['n'] }), 'tap'); assert.deepEqual(t.log, ['n:tap']);
  t = mk(); t.r.button(btn({ keys: ['lctrl', 'a'] }), 'down'); assert.deepEqual(t.log, ['lctrl+a:down']);
  t = mk(); t.r.button(btn({ keys: [] }), 'tap'); assert.deepEqual(t.log, []);
});
test('toggle latches down on the first tap and up on the next', () => {
  const t = mk(); const b = btn({ keys: ['c'], mode: 'toggle' });
  t.r.button(b, 'tap'); assert.ok(t.r.isLatched('b1')); t.r.button(b, 'tap'); assert.ok(!t.r.isLatched('b1')); assert.deepEqual(t.log, ['c:down', 'c:up']);
  t.r.button(b, 'down'); assert.equal(t.log.length, 2);   // press-in/out events are ignored for toggles
});
test('macro runs its steps in order with the delays, and cancels on releaseAll', () => {
  const t = mk(); const m = btn({ kind: 'macro', macro: [{ keys: ['a'], ms: 100 }, { keys: [], ms: 200 }, { keys: ['b', 'c'], ms: 0 }] });
  t.r.button(m, 'tap'); assert.deepEqual(t.log, ['a:down']);
  t.r.button(m, 'tap'); assert.equal(t.log.length, 1);   // second press while running is ignored
  t.advance(50); assert.equal(t.log.at(-1), 'a:up'); t.advance(100); assert.equal(t.log.length, 2); t.advance(200); assert.equal(t.log.at(-1), 'b+c:down'); t.advance(60); assert.equal(t.log.at(-1), 'b+c:up');
  const t2 = mk(); t2.r.button(m, 'tap'); t2.r.releaseAll(); t2.advance(1000); assert.deepEqual(t2.log, ['a:down']);
});
test('releaseAll lets go of keys held on the PC and clears toggles', () => {
  const t = mk(); t.r.button(btn({ keys: ['w'], mode: 'hold' }), 'down'); t.r.releaseAll(); assert.deepEqual(t.log, ['w:down', 'w:up']);
  const u = mk(); u.r.button(btn({ keys: ['c'], mode: 'toggle' }), 'tap'); u.r.releaseAll(); assert.ok(!u.r.isLatched('b1'));
});
test('a PC failure is reported', async () => {
  const t = mk(); t.failPc(); t.r.button(btn({ keys: ['n'] }), 'tap'); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual(t.said, ['PC not connected']);
});
test('game actions go through the action target with holdMs', () => {
  const t = mk();
  t.r.button(btn({ kind: 'action', action: 'v_toggle_landing_system', holdMs: 0 }), 'tap');
  t.r.button(btn({ kind: 'action', action: 'v_flightready', holdMs: 500 }), 'tap');
  t.r.button(btn({ kind: 'action', action: '' }), 'tap');
  assert.deepEqual(t.actLog, ['v_toggle_landing_system:0', 'v_flightready:500']);
});
