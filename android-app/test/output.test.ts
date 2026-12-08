import test from 'node:test';
import assert from 'node:assert/strict';
import { OutputRouter, OutputMode } from '../src/core/output';
import { Timers } from '../src/core/hid';

const mk = (mode: OutputMode, ready = true) => {
  let now = 0, seq = 0; const q = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = { setTimeout: (fn, ms) => { q.set(++seq, { at: now + ms, fn }); return seq; }, clearTimeout: (h) => { q.delete(h); }, setInterval: () => 0, clearInterval: () => {} };
  const advance = (ms: number) => { const end = now + ms; for (;;) { let n: [number, any] | null = null; for (const [h, e] of q) if (e.at <= end && (!n || e.at < n[1].at)) n = [h, e]; if (!n) break; now = n[1].at; q.delete(n[0]); n[1].fn(); } now = end; };
  const log: string[] = []; const said: string[] = []; let pcFail = false;
  const r = new OutputRouter({ mode: () => mode, hidReady: () => ready, say: (m) => said.push(m), timers,
    pc: async (k, m) => { log.push('pc:' + k.join('+') + ':' + m); if (pcFail) throw new Error('PC not connected'); },
    hid: { key: (k, p) => log.push('hid:' + k.join('+') + ':' + p), padButton: (n, p) => log.push('pad:' + n + ':' + p), mouseButton: (n, p) => log.push('mouse:' + n + ':' + p), stick: (s, x, y) => log.push(`stick:${s}:${x},${y}`), releaseAll: () => log.push('release') } });
  return { r, log, said, advance, failPc: () => { pcFail = true; } };
};
const btn = (o: any) => ({ id: 'b1', kind: 'keys', keys: [], pad: 'a', mouse: 'left', macro: [], mode: 'tap', ...o });

test('keys go to the chosen target', async () => {
  let t = mk('pc'); t.r.button(btn({ keys: ['n'] }), 'tap'); assert.deepEqual(t.log, ['pc:n:tap']);
  t = mk('bluetooth'); t.r.button(btn({ keys: ['n'] }), 'tap'); assert.deepEqual(t.log, ['hid:n:tap']);
  t = mk('both'); t.r.button(btn({ keys: ['lctrl', 'a'] }), 'down'); assert.deepEqual(t.log, ['pc:lctrl+a:down', 'hid:lctrl+a:down']);
  t = mk('pc'); t.r.button(btn({ keys: [] }), 'tap'); assert.deepEqual(t.log, []);
});
test('gamepad and mouse buttons need Bluetooth, with a clear message otherwise', () => {
  let t = mk('pc'); t.r.button(btn({ kind: 'pad', pad: 'a' }), 'tap'); assert.deepEqual(t.log, []); assert.match(t.said[0], /Bluetooth controller/);
  t = mk('bluetooth', false); t.r.button(btn({ kind: 'mouse', mouse: 'right' }), 'tap'); assert.deepEqual(t.log, []); assert.match(t.said[0], /not connected/);
  t = mk('both'); t.r.button(btn({ kind: 'pad', pad: 'x', mode: 'hold' }), 'down'); t.r.button(btn({ kind: 'pad', pad: 'x', mode: 'hold' }), 'up'); assert.deepEqual(t.log, ['pad:x:down', 'pad:x:up']);
  t.r.button(btn({ kind: 'mouse', mouse: 'middle' }), 'tap'); assert.equal(t.log.at(-1), 'mouse:middle:tap');
});
test('toggle latches down on the first tap and up on the next', () => {
  const t = mk('bluetooth'); const b = btn({ keys: ['c'], mode: 'toggle' });
  t.r.button(b, 'tap'); assert.ok(t.r.isLatched('b1')); t.r.button(b, 'tap'); assert.ok(!t.r.isLatched('b1')); assert.deepEqual(t.log, ['hid:c:down', 'hid:c:up']);
  t.r.button(b, 'down'); assert.deepEqual(t.log.length, 2);   // press-in/out events are ignored for toggles
});
test('macro runs its steps in order with the delays, and cancels on releaseAll', () => {
  const t = mk('bluetooth'); const m = btn({ kind: 'macro', macro: [{ keys: ['a'], ms: 100 }, { keys: [], ms: 200 }, { keys: ['b', 'c'], ms: 0 }] });
  t.r.button(m, 'tap'); assert.deepEqual(t.log, ['hid:a:down']);
  t.r.button(m, 'tap'); assert.equal(t.log.length, 1);   // second press while running is ignored
  t.advance(50); assert.equal(t.log.at(-1), 'hid:a:up'); t.advance(100); assert.equal(t.log.length, 2); t.advance(200); assert.equal(t.log.at(-1), 'hid:b+c:down'); t.advance(60); assert.equal(t.log.at(-1), 'hid:b+c:up');
  const t2 = mk('bluetooth'); t2.r.button(m, 'tap'); t2.r.releaseAll(); t2.advance(1000); assert.deepEqual(t2.log, ['hid:a:down', 'release']);
});
test('releaseAll lets go of keys held on the PC too', () => {
  const t = mk('pc'); t.r.button(btn({ keys: ['w'], mode: 'hold' }), 'down'); t.r.releaseAll(); assert.deepEqual(t.log, ['pc:w:down', 'pc:w:up', 'release']);
});
test('a PC failure is reported only when nothing else delivered the key', async () => {
  let t = mk('pc'); t.failPc(); t.r.button(btn({ keys: ['n'] }), 'tap'); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual(t.said, ['PC not connected']);
  t = mk('both', true); t.failPc(); t.r.button(btn({ keys: ['n'] }), 'tap'); await new Promise((r) => setTimeout(r, 5)); assert.deepEqual(t.said, []);
});
test('sticks only reach the Bluetooth controller', () => {
  let t = mk('bluetooth'); t.r.stick('left', 0.5, -1); assert.deepEqual(t.log, ['stick:left:0.5,-1']);
  t = mk('pc'); t.r.stick('left', 0.5, 0); assert.deepEqual(t.log, []);
});
