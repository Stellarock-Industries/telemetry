// Button icons: simple line drawings on a 24x24 grid. Only these ids are accepted in a layout.
export const ICONS: Record<string, string[]> = {
  gear: ['M12 3v12', 'M6 21h12', 'M12 15l-5 6', 'M12 15l5 6'],
  light: ['M12 3a6 6 0 0 1 3 11v3H9v-3A6 6 0 0 1 12 3z', 'M9 20h6', 'M10 22h4'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  power: ['M12 3v9', 'M6.5 6.5a8 8 0 1 0 11 0'],
  quantum: ['M12 2c3 3 4 7 3 12H9c-1-5 0-9 3-12z', 'M9 14l-3 4h3', 'M15 14l3 4h-3', 'M12 18v4'],
  weapon: ['M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0', 'M12 3v5', 'M12 16v5', 'M3 12h5', 'M16 12h5'],
  lock: ['M7 11V8a5 5 0 0 1 10 0v3', 'M5 11h14v10H5z'],
  door: ['M6 3h12v18H6z', 'M14 12h.5'],
  fuel: ['M6 21V4h8v17', 'M4 21h12', 'M14 9h3l2 2v7a1.5 1.5 0 0 1-3 0v-4', 'M8 8h4'],
  scan: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M9 12a3 3 0 1 0 6 0a3 3 0 1 0-6 0'],
  speed: ['M4 6l7 6-7 6', 'M12 6l7 6-7 6'],
  medical: ['M9 4h6v5h5v6h-5v5H9v-5H4V9h5z'],
  star: ['M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z'],
  phone: ['M7 2h10v20H7z', 'M11 19h2'],
  engine: ['M5 8h8l5 4-5 4H5z', 'M2 10v4'],
  chat: ['M4 5h16v11H9l-5 4z'],
  eject: ['M12 3l5 7h-3v6h-4v-6H7z', 'M6 21h12'],
  target: ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M8 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0', 'M12 12h.5'],
};
export const ICON_IDS = Object.keys(ICONS);
export const isIcon = (v: unknown): v is string => typeof v === 'string' && Object.prototype.hasOwnProperty.call(ICONS, v);
