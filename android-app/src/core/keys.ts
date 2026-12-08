// Names the PC app accepts (kept identical to telemetry-app/src/keys.js; test/protocol.test.ts compares the two).
const names: string[] = [];
const add = (...n: string[]) => names.push(...n);
add(...'1234567890'.split(''), 'minus', 'equals', 'backspace', 'tab', ...'qwertyuiop'.split(''), 'lbracket', 'rbracket', 'enter', 'lctrl', ...'asdfghjkl'.split(''), 'semicolon', 'quote', 'grave', 'lshift', 'backslash', ...'zxcvbnm'.split(''), 'comma', 'period', 'slash', 'rshift', 'lalt', 'space', 'capslock', 'esc');
for (let i = 1; i <= 12; i++) add('f' + i);
add('rctrl', 'ralt', 'insert', 'delete', 'home', 'end', 'pageup', 'pagedown', 'up', 'left', 'right', 'down');
for (let i = 0; i <= 9; i++) add('num' + i);
add('numadd', 'numsub', 'nummul', 'numdiv', 'numenter', 'numdot', 'numlock');

export const KEY_NAMES: readonly string[] = names;
export const MAX_CHORD = 4;
export const isKey = (k: unknown): k is string => typeof k === 'string' && KEY_NAMES.includes(k.toLowerCase());

const LABELS: Record<string, string> = { lctrl: 'Ctrl', rctrl: 'R-Ctrl', lalt: 'Alt', ralt: 'R-Alt', lshift: 'Shift', rshift: 'R-Shift', space: 'Space', enter: 'Enter', esc: 'Esc', backspace: 'Bksp', tab: 'Tab', capslock: 'Caps',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', pageup: 'PgUp', pagedown: 'PgDn', minus: '-', equals: '=', lbracket: '[', rbracket: ']', semicolon: ';', quote: "'", grave: '`', backslash: '\\', comma: ',', period: '.', slash: '/',
  numadd: 'Num +', numsub: 'Num -', nummul: 'Num *', numdiv: 'Num /', numenter: 'Num Enter', numdot: 'Num .', numlock: 'NumLk', insert: 'Ins', delete: 'Del', home: 'Home', end: 'End' };
export function keyLabel(k: string): string {
  if (LABELS[k]) return LABELS[k];
  if (/^num\d$/.test(k)) return 'Num ' + k.slice(3);
  return k.length === 1 ? k.toUpperCase() : k.toUpperCase();
}
export const chordLabel = (keys: string[]) => keys.map(keyLabel).join(' + ');

export const KEY_GROUPS: { name: string; keys: string[] }[] = [
  { name: 'Letters', keys: 'abcdefghijklmnopqrstuvwxyz'.split('') },
  { name: 'Numbers', keys: '1234567890'.split('') },
  { name: 'Function', keys: Array.from({ length: 12 }, (_, i) => 'f' + (i + 1)) },
  { name: 'Modifiers', keys: ['lctrl', 'rctrl', 'lalt', 'ralt', 'lshift', 'rshift'] },
  { name: 'Navigation', keys: ['up', 'down', 'left', 'right', 'home', 'end', 'pageup', 'pagedown', 'insert', 'delete'] },
  { name: 'Other', keys: ['space', 'enter', 'esc', 'tab', 'backspace', 'capslock', 'grave', 'minus', 'equals', 'lbracket', 'rbracket', 'semicolon', 'quote', 'backslash', 'comma', 'period', 'slash'] },
  { name: 'Numpad', keys: ['num0', 'num1', 'num2', 'num3', 'num4', 'num5', 'num6', 'num7', 'num8', 'num9', 'numadd', 'numsub', 'nummul', 'numdiv', 'numenter', 'numdot', 'numlock'] },
];

