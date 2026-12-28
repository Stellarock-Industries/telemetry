'use strict';
/**
 * Keyboard output for dashboard buttons and Stream Deck. Only keys from this fixed table can be sent (no free text, no commands).
 * Windows only: a long-lived PowerShell process calls SendInput with hardware scan codes, which is what games read.
 * Scan codes are "set 1"; ext = needs the E0 prefix (arrows, right ctrl/alt, nav cluster, numpad enter/divide).
 */
const { spawn } = require('child_process');

const T = {};
const add = (name, code, ext) => { T[name] = { code, ext: !!ext }; };
'1234567890'.split('').forEach((c, i) => add(c, 0x02 + i));
add('minus', 0x0c); add('equals', 0x0d); add('backspace', 0x0e); add('tab', 0x0f);
'qwertyuiop'.split('').forEach((c, i) => add(c, 0x10 + i)); add('lbracket', 0x1a); add('rbracket', 0x1b); add('enter', 0x1c);
add('lctrl', 0x1d); 'asdfghjkl'.split('').forEach((c, i) => add(c, 0x1e + i)); add('semicolon', 0x27); add('quote', 0x28); add('grave', 0x29);
add('lshift', 0x2a); add('backslash', 0x2b); 'zxcvbnm'.split('').forEach((c, i) => add(c, 0x2c + i)); add('comma', 0x33); add('period', 0x34); add('slash', 0x35); add('rshift', 0x36);
add('lalt', 0x38); add('space', 0x39); add('capslock', 0x3a); add('esc', 0x01);
for (let i = 1; i <= 10; i++) add('f' + i, 0x3a + i); add('f11', 0x57); add('f12', 0x58);
add('rctrl', 0x1d, true); add('ralt', 0x38, true);
add('insert', 0x52, true); add('delete', 0x53, true); add('home', 0x47, true); add('end', 0x4f, true); add('pageup', 0x49, true); add('pagedown', 0x51, true);
add('up', 0x48, true); add('left', 0x4b, true); add('right', 0x4d, true); add('down', 0x50, true);
for (let i = 0; i <= 9; i++) add('num' + i, [0x52, 0x4f, 0x50, 0x51, 0x4b, 0x4c, 0x4d, 0x47, 0x48, 0x49][i]);
add('numadd', 0x4e); add('numsub', 0x4a); add('nummul', 0x37); add('numdiv', 0x35, true); add('numenter', 0x1c, true); add('numdot', 0x53); add('numlock', 0x45);

const MAX_CHORD = 4;
const norm = (k) => String(k || '').toLowerCase().trim();
const knownKeys = () => Object.keys(T);

/** Validates a chord like ["lctrl","k"]. Returns the key list or throws. */
function parseChord(keys) {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > MAX_CHORD) throw new Error('A key press needs 1 to ' + MAX_CHORD + ' keys.');
  if (keys.some((k) => typeof k !== 'string')) throw new Error('Keys must be names.');
  const out = keys.map(norm);
  for (const k of out) if (!T[k]) throw new Error('Unknown key: ' + String(k).slice(0, 20));
  if (new Set(out).size !== out.length) throw new Error('Duplicate key in the same press.');
  return out;
}
/**
 * Turns a chord into low-level events.
 *  tap  = press all in order, release in reverse (hold ms between)   down = press only   up = release only
 */
function chordToEvents(keys, mode = 'tap') {
  const ks = parseChord(keys); const ev = [];
  const d = (k) => ({ down: true, ...T[k] }), u = (k) => ({ down: false, ...T[k] });
  if (mode === 'down') return ks.map(d);
  if (mode === 'up') return [...ks].reverse().map(u);
  if (mode !== 'tap') throw new Error('Unknown mode.');
  for (const k of ks) ev.push(d(k)); for (const k of [...ks].reverse()) ev.push(u(k));
  return ev;
}

const CS = `
using System; using System.Runtime.InteropServices;
public static class K {
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public U u; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] i, int size);
  public static void Send(ushort scan, bool ext, bool up) {
    INPUT[] a = new INPUT[1]; a[0].type = 1;
    a[0].u.ki.wScan = scan; a[0].u.ki.dwFlags = 0x8 | (ext ? 0x1u : 0u) | (up ? 0x2u : 0u);
    SendInput(1, a, Marshal.SizeOf(typeof(INPUT)));
  }
}`;
const PS_LOOP = `Add-Type -TypeDefinition @'${CS}\n'@\n$l = $null\nwhile (($l = [Console]::In.ReadLine()) -ne $null) { $p = $l.Split(' '); if ($p.Length -eq 3) { [K]::Send([uint16]$p[1], ($p[2] -eq '1'), ($p[0] -eq 'U')) } }`;

/** Backend that really presses keys (Windows). */
class WindowsBackend {
  constructor() { this.proc = null; }
  get available() { return process.platform === 'win32'; }
  start() {
    if (this.proc) return;
    const enc = Buffer.from(PS_LOOP, 'utf16le').toString('base64');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-EncodedCommand', enc], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    this.proc.on('exit', () => { this.proc = null; }); this.proc.on('error', () => { this.proc = null; });
  }
  send(events) { this.start(); if (!this.proc) throw new Error('Keyboard helper did not start.'); this.proc.stdin.write(events.map((e) => `${e.down ? 'D' : 'U'} ${e.code} ${e.ext ? 1 : 0}\n`).join('')); }
  stop() { try { this.proc && this.proc.kill(); } catch { /* */ } this.proc = null; }
}

/** Rate-limited front door. `backend.send(events)` is injectable so the logic can be tested anywhere. */
class Keyboard {
  constructor({ backend = new WindowsBackend(), perSecond = 25, holdMs = 35, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
    Object.assign(this, { backend, perSecond, holdMs, sleep, now }); this.stamps = [];
  }
  get available() { return this.backend.available !== false; }
  async press(keys, mode = 'tap') {
    if (!this.available) throw new Error('Key sending is only supported on Windows.');
    const ev = chordToEvents(keys, mode);
    const t = this.now(); this.stamps = this.stamps.filter((s) => t - s < 1000);
    if (this.stamps.length >= this.perSecond) throw new Error('Too many key presses. Slow down.');
    this.stamps.push(t);
    if (mode !== 'tap') { this.backend.send(ev); return; }
    const n = ev.length / 2; this.backend.send(ev.slice(0, n)); await this.sleep(this.holdMs); this.backend.send(ev.slice(n));
  }
  releaseAll() { try { this.backend.send(knownKeys().map((k) => ({ down: false, ...T[k] }))); } catch { /* */ } }
  stop() { this.backend.stop && this.backend.stop(); }
}
module.exports = { Keyboard, WindowsBackend, parseChord, chordToEvents, knownKeys, MAX_CHORD };
