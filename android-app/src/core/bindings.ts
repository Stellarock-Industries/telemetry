// Reading values out of the live game state (the same compact JSON the PC app builds and the site stores).
export type GameState = Record<string, any>;

export function getPath(state: GameState | null | undefined, path: string): unknown {
  if (!state || !path) return undefined;
  let cur: any = state;
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
    cur = cur[part];
  }
  return cur;
}
export const validPath = (p: unknown): p is string => typeof p === 'string' && p.length <= 80 && /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/.test(p);

const OFF_WORDS = new Set(['off', 'none', 'false', 'closed', 'retracted', 'unlocked', 'normal', 'ok', '0', '']);
/** Truthy in the "indicator is lit" sense: true, a non-zero number, or a state word that is not an off-like word. */
export function isOn(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && Number.isFinite(v);
  if (typeof v === 'string') return !OFF_WORDS.has(v.trim().toLowerCase());
  return false;
}

export type Format = 'number' | 'percent' | 'text' | 'onoff';
export interface ReadoutSpec { format: Format; unit: string; decimals: number; scale: number }
const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function formatValue(v: unknown, spec: ReadoutSpec): string {
  if (v === undefined || v === null) return '--';
  switch (spec.format) {
    case 'onoff': return isOn(v) ? 'ON' : 'OFF';
    case 'text': return typeof v === 'string' ? titleCase(v) : String(v);
    case 'percent': case 'number': {
      const n = typeof v === 'number' ? v : Number(v);
      if (!Number.isFinite(n)) return '--';
      const x = n * (spec.scale || 1), d = Math.max(0, Math.min(4, Math.floor(spec.decimals)));
      const unit = spec.format === 'percent' ? (spec.unit || '%') : spec.unit;
      return x.toFixed(d) + (unit ? (unit === '%' ? '%' : ' ' + unit) : '');
    }
  }
}
export function fraction(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'number' ? v : Number(v);
  if (v === undefined || v === null || !Number.isFinite(n) || max <= min) return null;
  return Math.max(0, Math.min(1, (n - min) / (max - min)));
}
export type Level = 'ok' | 'warn' | 'none';
export function level(v: unknown, warnBelow?: number, warnAbove?: number): Level {
  const n = typeof v === 'number' ? v : Number(v);
  if (v === undefined || v === null || !Number.isFinite(n)) return 'none';
  if (warnBelow !== undefined && n < warnBelow) return 'warn';
  if (warnAbove !== undefined && n > warnAbove) return 'warn';
  return 'ok';
}

/** Values the PC app / site provide, for the editor's picker. Anything else can be typed in by hand. */
export interface CatalogItem { path: string; label: string; format: Format; unit?: string; min?: number; max?: number }
export const CATALOG: CatalogItem[] = [
  { path: 'ship.name', label: 'Ship name', format: 'text' },
  { path: 'ship.hull', label: 'Hull', format: 'percent', min: 0, max: 100 },
  { path: 'ship.shields', label: 'Shields', format: 'percent', min: 0, max: 100 },
  { path: 'ship.master_mode', label: 'Master mode', format: 'text' },
  { path: 'ship.landed', label: 'Landed', format: 'onoff' },
  { path: 'ship.gear', label: 'Landing gear', format: 'text' },
  { path: 'ship.vtol', label: 'VTOL', format: 'text' },
  { path: 'ship.lights', label: 'Lights', format: 'onoff' },
  { path: 'ship.flight.speed', label: 'Speed', format: 'number', unit: 'm/s', min: 0, max: 1400 },
  { path: 'ship.flight.altitude', label: 'Altitude', format: 'number', unit: 'm' },
  { path: 'ship.flight.radar_altitude', label: 'Radar altitude', format: 'number', unit: 'm' },
  { path: 'ship.flight.vspeed', label: 'Vertical speed', format: 'number', unit: 'm/s' },
  { path: 'ship.flight.gforce', label: 'G-force', format: 'number', unit: 'G', min: -10, max: 15 },
  { path: 'ship.flight.heading', label: 'Heading', format: 'number', unit: 'deg', min: 0, max: 360 },
  { path: 'ship.flight.fuel_h2', label: 'Hydrogen fuel', format: 'percent', min: 0, max: 100 },
  { path: 'ship.flight.fuel_qt', label: 'Quantum fuel', format: 'percent', min: 0, max: 100 },
  { path: 'ship.flight.boost', label: 'Afterburner', format: 'onoff' },
  { path: 'ship.doors.open', label: 'Doors', format: 'text' },
  { path: 'ship.doors.lock', label: 'Door locks', format: 'text' },
  { path: 'weapons.preset', label: 'Weapon preset', format: 'text' },
  { path: 'weapons.countermeasures.flare', label: 'Flares', format: 'number', min: 0, max: 60 },
  { path: 'weapons.countermeasures.chaff', label: 'Chaff', format: 'number', min: 0, max: 60 },
  { path: 'actor.vitals.health', label: 'Health', format: 'percent', min: 0, max: 100 },
  { path: 'actor.vitals.oxygen', label: 'Oxygen', format: 'percent', min: 0, max: 100 },
  { path: 'actor.vitals.hunger', label: 'Hunger', format: 'percent', min: 0, max: 100 },
  { path: 'actor.vitals.thirst', label: 'Thirst', format: 'percent', min: 0, max: 100 },
  { path: 'actor.vitals.body_temp', label: 'Body temperature', format: 'number', unit: 'C' },
  { path: 'actor.vitals.heart_rate', label: 'Heart rate', format: 'number', unit: 'bpm' },
  { path: 'actor.uec', label: 'aUEC balance', format: 'number', unit: 'aUEC' },
  { path: 'actor.loco', label: 'Movement state', format: 'text' },
  { path: 'actor.seat_role', label: 'Seat role', format: 'text' },
  { path: 'actor.env.breathable', label: 'Breathable air', format: 'onoff' },
];
