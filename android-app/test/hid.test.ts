import test from 'node:test';
import assert from 'node:assert/strict';
import { REPORT_DESCRIPTOR, KEY_USAGE, MODIFIER_BIT, keyboardReport, mouseReport, gamepadReport, hatValue, axisByte, HidDriver, Timers, TAP_MS, REPORT_KEYBOARD, REPORT_MOUSE, REPORT_GAMEPAD, NEUTRAL_PAD, PAD_BUTTONS, descriptorHex } from '../src/core/hid';
import { KEY_NAMES } from '../src/core/keys';

/** Minimal HID descriptor reader: input bits per report ID, so the descriptor and the report builders cannot drift apart. */
function inputBits(desc: readonly number[]) {
  const sizes: Record<number, number> = {}; let size = 0, count = 0, id = 0, depth = 0;
  for (let i = 0; i < desc.length;) {
    const b = desc[i], sz = [0, 1, 2, 4][b & 3], type = (b >> 2) & 3, tag = b >> 4; i += 1 + sz;
    let v = 0; for (let j = 0; j < sz; j++) v |= desc[i - sz + j] << (8 * j);
    if (type === 1) { if (tag === 7) size = v; else if (tag === 9) count = v; else if (tag === 8) id = v; }
    if (type === 0) { if (tag === 8) sizes[id] = (sizes[id] || 0) + size * count; if (tag === 10) depth++; if (tag === 12) depth--; }
  }
  return { sizes, depth };
}
const fakeTimers = () => { let now = 0; let seq = 0; const q = new Map<number, { at: number; fn: () => void; every?: number }>();
  const t: Timers = { setTimeout: (fn, ms) => { q.set(++seq, { at: now + ms, fn }); return seq; }, clearTimeout: (h) => { q.delete(h); },
    setInterval: (fn, ms) => { q.set(++seq, { at: now + ms, fn, every: ms }); return seq; }, clearInterval: (h) => { q.delete(h); } };
  const advance = (ms: number) => { const end = now + ms; for (;;) { let nx: [number, any] | null = null; for (const [h, e] of q) if (e.at <= end && (!nx || e.at < nx[1].at)) nx = [h, e]; if (!nx) break; now = nx[1].at; if (nx[1].every) nx[1].at += nx[1].every; else q.delete(nx[0]); nx[1].fn(); } now = end; };
  return { t, advance }; };
const mk = () => { const sent: [number, number[]][] = []; const ft = fakeTimers(); const d = new HidDriver({ sendReport: (id, data) => sent.push([id, [...data]]) }, ft.t); return { d, sent, ...ft }; };

test('descriptor: balanced collections and report sizes match the builders', () => {
  const { sizes, depth } = inputBits(REPORT_DESCRIPTOR);
  assert.equal(depth, 0);
  assert.equal(sizes[REPORT_KEYBOARD], 64); assert.equal(sizes[REPORT_MOUSE], 32); assert.equal(sizes[REPORT_GAMEPAD], 72);
  assert.equal(keyboardReport(0, []).length * 8, sizes[REPORT_KEYBOARD]); assert.equal(mouseReport(0, 0, 0).length * 8, sizes[REPORT_MOUSE]); assert.equal(gamepadReport(NEUTRAL_PAD).length * 8, sizes[REPORT_GAMEPAD]);
  assert.match(descriptorHex(), /^[0-9a-f]+$/); assert.ok(REPORT_DESCRIPTOR.length < 512);
});
test('every key the app offers has a USB usage code (and none collide)', () => {
  for (const k of KEY_NAMES) assert.ok(KEY_USAGE[k] !== undefined || MODIFIER_BIT[k] !== undefined, 'no HID code for ' + k);
  const codes = Object.values(KEY_USAGE); assert.equal(new Set(codes).size, codes.length);
  assert.equal(KEY_USAGE.a, 0x04); assert.equal(KEY_USAGE.z, 0x1d); assert.equal(KEY_USAGE['1'], 0x1e); assert.equal(KEY_USAGE['0'], 0x27); assert.equal(KEY_USAGE.f1, 0x3a); assert.equal(KEY_USAGE.f12, 0x45); assert.equal(KEY_USAGE.num1, 0x59); assert.equal(KEY_USAGE.num0, 0x62);
});
test('report builders', () => {
  assert.deepEqual([...keyboardReport(0x05, [0x04, 0x05])], [5, 0, 4, 5, 0, 0, 0, 0]);
  assert.deepEqual([...mouseReport(1, -5, 300, -1)], [1, 251, 127, 255]);
  assert.deepEqual([...gamepadReport({ ...NEUTRAL_PAD, buttons: 0x0102, hat: 3, lx: 255, lt: 9 })], [2, 1, 3, 255, 128, 128, 128, 9, 0]);
  assert.equal(hatValue(true, false, false, false), 1); assert.equal(hatValue(true, true, false, false), 2); assert.equal(hatValue(false, false, true, true), 6); assert.equal(hatValue(true, false, true, false), 0);
  assert.equal(hatValue(false, false, false, false), 0); assert.equal(axisByte(0), 128); assert.equal(axisByte(1), 255); assert.equal(axisByte(-1), 1); assert.equal(axisByte(9), 255);
});
test('key tap = down then up; chords; two buttons sharing a key', () => {
  const { d, sent, advance } = mk();
  d.key(['lctrl', 'a'], 'tap'); assert.deepEqual(sent.at(-1), [REPORT_KEYBOARD, [1, 0, 4, 0, 0, 0, 0, 0]]);
  advance(TAP_MS + 1); assert.deepEqual(sent.at(-1), [REPORT_KEYBOARD, [0, 0, 0, 0, 0, 0, 0, 0]]);
  d.key(['w'], 'down'); d.key(['w', 'a'], 'down'); d.key(['w'], 'up');   assert.ok(sent.at(-1)![1].slice(2, 8).includes(0x1a)); assert.ok(sent.at(-1)![1].slice(2, 8).includes(0x04));   // w is still held by the second press
  d.key(['w', 'a'], 'up'); assert.deepEqual(sent.at(-1)![1], [0, 0, 0, 0, 0, 0, 0, 0]);
  const n = sent.length; d.key(['nonsense'], 'tap'); assert.equal(sent.length, n);
});
test('only 6 normal keys at once; modifiers do not count', () => {
  const { d, sent } = mk(); d.key(['lshift'], 'down'); for (const k of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) d.key([k], 'down');
  const r = sent.at(-1)![1]; assert.equal(r[0], 2); assert.equal(r.slice(2).filter(Boolean).length, 6);
});
test('gamepad buttons, d-pad hat, triggers and sticks', () => {
  const { d, sent, advance } = mk();
  d.padButton('a', 'down'); assert.deepEqual(sent.at(-1), [REPORT_GAMEPAD, [1, 0, 0, 128, 128, 128, 128, 0, 0]]); advance(20);
  d.padButton('dup', 'down'); d.padButton('dright', 'down'); advance(20); assert.equal(sent.at(-1)![1][2], 2);
  d.padButton('lt', 'down'); advance(20); assert.equal(sent.at(-1)![1][7], 255);
  d.stick('left', 1, -1); advance(20); assert.deepEqual(sent.at(-1)![1].slice(3, 5), [255, 1]);
  d.padButton('a', 'up'); advance(20); assert.equal(sent.at(-1)![1][0], 0);
  d.padButton('b', 'tap'); advance(5); assert.equal(sent.at(-1)![1][0], 2); advance(TAP_MS + 20); assert.equal(sent.at(-1)![1][0], 0);
});
test('stick changes are rate limited but the last value always arrives', () => {
  const { d, sent, advance } = mk(); const before = sent.length;
  for (let i = 1; i <= 10; i++) d.stick('right', i / 10, 0);
  assert.equal(sent.length - before, 1); advance(40); assert.equal(sent.length - before, 2); assert.equal(sent.at(-1)![1][5], 255);
});
test('mouse buttons and the mouse stick', () => {
  const { d, sent, advance } = mk();
  d.mouseButton('left', 'down'); assert.deepEqual(sent.at(-1), [REPORT_MOUSE, [1, 0, 0, 0]]); d.mouseButton('left', 'up'); assert.equal(sent.at(-1)![1][0], 0);
  d.stick('mouse', 1, 0); advance(50); const moves = sent.filter((s) => s[0] === REPORT_MOUSE && s[1][1] > 0); assert.ok(moves.length >= 2); assert.equal(moves[0][1][1], 14);
  d.stick('mouse', 0, 0); const n = sent.length; advance(100); assert.equal(sent.length, n);
});
test('releaseAll lets go of everything and cancels pending releases', () => {
  const { d, sent, advance } = mk(); d.key(['w'], 'down'); d.padButton('a', 'down'); d.mouseButton('right', 'down'); d.stick('mouse', 1, 1); advance(40);
  d.releaseAll(); advance(100); const last = (id: number) => sent.filter((s) => s[0] === id).at(-1)![1];
  assert.deepEqual(last(REPORT_KEYBOARD), [0, 0, 0, 0, 0, 0, 0, 0]); assert.deepEqual(last(REPORT_GAMEPAD), [0, 0, 0, 128, 128, 128, 128, 0, 0]); assert.deepEqual(last(REPORT_MOUSE), [0, 0, 0, 0]);
  assert.equal(PAD_BUTTONS.length, 17);
});
