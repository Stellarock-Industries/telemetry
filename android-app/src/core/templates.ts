// Layouts that ship with the app. Key choices are common Star Citizen defaults; every button can be changed in the editor.
import { Layout, Widget, Color } from './layout';

type P = Partial<Widget> & Record<string, unknown>;
let n = 0;
const w = (type: Widget['type'], x: number, y: number, ww: number, h: number, label: string, extra: P = {}): Widget =>
  ({ id: `t${++n}`, type, x, y, w: ww, h, label, color: 'gold' as Color, ...extra }) as Widget;
const btn = (x: number, y: number, label: string, keys: string[], color: Color = 'blue', extra: P = {}) => w('button', x, y, 2, 2, label, { keys, mode: 'tap', bind: '', color, ...extra });

export function flightDeck(): Layout {
  n = 0;
  return {
    v: 1, id: 'tpl-flight', name: 'Flight deck', orientation: 'landscape', cols: 12, rows: 7,
    pages: [
      { id: 'flight', name: 'Flight', widgets: [
        w('readout', 0, 0, 3, 2, 'Speed', { bind: 'ship.flight.speed', format: 'number', unit: 'm/s', decimals: 0, scale: 1 }),
        w('readout', 3, 0, 3, 2, 'Altitude', { bind: 'ship.flight.altitude', format: 'number', unit: 'm', decimals: 0, scale: 1 }),
        w('readout', 6, 0, 3, 2, 'G-force', { bind: 'ship.flight.gforce', format: 'number', unit: 'G', decimals: 1, scale: 1 }),
        w('readout', 9, 0, 3, 2, 'Mode', { bind: 'ship.master_mode', format: 'text', unit: '', decimals: 0, scale: 1 }),
        w('gauge', 0, 2, 4, 1, 'Hull', { bind: 'ship.hull', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 30, color: 'green' }),
        w('gauge', 4, 2, 4, 1, 'Shields', { bind: 'ship.shields', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 20, color: 'blue' }),
        w('gauge', 8, 2, 4, 1, 'Quantum fuel', { bind: 'ship.flight.fuel_qt', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 15, color: 'purple' }),
        btn(0, 3, 'Landing gear', ['n'], 'blue', { bind: 'ship.gear' }), btn(2, 3, 'Lights', ['l'], 'gold', { bind: 'ship.lights' }), btn(4, 3, 'Quantum', ['b'], 'purple'),
        btn(6, 3, 'Flight ready', ['r'], 'green', { mode: 'hold' }), btn(8, 3, 'Power', ['u'], 'red'), btn(10, 3, 'Engines', ['i'], 'grey'),
        btn(0, 5, 'Shields', ['o'], 'blue'), btn(2, 5, 'Weapons', ['p'], 'red'), btn(4, 5, 'Decoupled', ['v'], 'gold'), btn(6, 5, 'Cruise', ['c'], 'gold'),
        w('page', 10, 5, 2, 2, 'Org', { target: 'org', color: 'grey' }),
      ] },
      { id: 'org', name: 'Org', widgets: [
        w('online', 0, 0, 5, 7, 'Org online'),
        w('status', 5, 0, 4, 3, 'Ship', { items: [{ label: 'Gear', bind: 'ship.gear' }, { label: 'Lights', bind: 'ship.lights' }, { label: 'Landed', bind: 'ship.landed' }, { label: 'Boost', bind: 'ship.flight.boost' }] }),
        w('page', 10, 5, 2, 2, 'Flight', { target: 'flight', color: 'grey' }),
      ] },
    ],
  };
}
export function onFoot(): Layout {
  n = 100;
  return {
    v: 1, id: 'tpl-foot', name: 'On foot', orientation: 'landscape', cols: 12, rows: 7,
    pages: [{ id: 'main', name: 'Vitals', widgets: [
      w('gauge', 0, 0, 6, 1, 'Health', { bind: 'actor.vitals.health', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 35, color: 'red' }),
      w('gauge', 0, 1, 6, 1, 'Oxygen', { bind: 'actor.vitals.oxygen', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 30, color: 'blue' }),
      w('gauge', 0, 2, 6, 1, 'Hunger', { bind: 'actor.vitals.hunger', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 25, color: 'gold' }),
      w('gauge', 0, 3, 6, 1, 'Thirst', { bind: 'actor.vitals.thirst', min: 0, max: 100, unit: '%', vertical: false, warnBelow: 25, color: 'blue' }),
      w('readout', 6, 0, 3, 2, 'aUEC', { bind: 'actor.uec', format: 'number', unit: '', decimals: 0, scale: 1 }),
      w('readout', 9, 0, 3, 2, 'Heart rate', { bind: 'actor.vitals.heart_rate', format: 'number', unit: 'bpm', decimals: 0, scale: 1 }),
      w('status', 6, 2, 6, 2, 'Environment', { items: [{ label: 'Breathable', bind: 'actor.env.breathable' }] }),
      btn(0, 5, 'Mobiglas', ['f1'], 'blue'), btn(2, 5, 'Starmap', ['f2'], 'purple'),
    ] }],
  };
}
export const templates = (): Layout[] => [flightDeck(), onFoot()];
