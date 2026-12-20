// Layouts that ship with the app. Key choices are common Star Citizen defaults; every button can be changed in the editor.
// Four combinations of the Flight, On foot and Org pages, plus a Ship hologram tab on the ones with Flight.
import { Layout, Page, Widget, Color, ButtonStyle } from './layout';

type P = Record<string, unknown>;
let n = 0;
const w = (type: Widget['type'], x: number, y: number, ww: number, h: number, label: string, extra: P = {}): Widget =>
  ({ id: `t${++n}`, type, x, y, w: ww, h, label, color: 'gold' as Color, ...extra }) as Widget;
const btn = (x: number, y: number, label: string, keys: string[], color: Color, style: ButtonStyle, icon: string, extra: P = {}) =>
  w('button', x, y, 2, 2, label, { kind: 'keys', action: '', holdMs: 0, keys, macro: [], mode: 'tap', bind: '', style, icon, color, ...extra });
const actBtn = (x: number, y: number, label: string, action: string, color: Color, style: ButtonStyle, icon: string, extra: P = {}) =>
  w('button', x, y, 2, 2, label, { kind: 'action', action, holdMs: 0, keys: [], macro: [], mode: 'tap', bind: '', style, icon, color, ...extra });
const readout = (x: number, y: number, label: string, bind: string, unit: string, color: Color, format = 'number', decimals = 0) =>
  w('readout', x, y, 3, 2, label, { bind, format, unit, decimals, scale: 1, color });
const gauge = (x: number, y: number, ww: number, h: number, label: string, bind: string, color: Color, warnBelow: number, style: 'bar' | 'segments' | 'ring' = 'bar') =>
  w('gauge', x, y, ww, h, label, { bind, min: 0, max: 100, unit: '%', vertical: false, style, warnBelow, color });


const flightPage = (): Page => ({ id: 'flight', name: 'Flight', widgets: [
  readout(0, 0, 'Speed', 'ship.flight.speed', 'm/s', 'cyan'), readout(3, 0, 'Altitude', 'ship.flight.altitude', 'm', 'cyan'),
  readout(6, 0, 'G-force', 'ship.flight.gforce', 'G', 'orange', 'number', 1), readout(9, 0, 'Mode', 'ship.master_mode', '', 'gold', 'text'),
  gauge(0, 2, 4, 1, 'Hull', 'ship.hull', 'green', 30, 'segments'), gauge(4, 2, 4, 1, 'Shields', 'ship.shields', 'blue', 20, 'segments'), gauge(8, 2, 4, 1, 'Quantum fuel', 'ship.flight.fuel_qt', 'purple', 15, 'segments'),
  btn(0, 3, 'Gear', ['n'], 'blue', 'neon', 'gear', { bind: 'ship.gear' }), btn(2, 3, 'Lights', ['l'], 'gold', 'neon', 'light', { bind: 'ship.lights' }), btn(4, 3, 'Quantum', ['b'], 'purple', 'neon', 'quantum'),
  btn(6, 3, 'Flight ready', ['r'], 'green', 'neon', 'power', { mode: 'hold' }), btn(8, 3, 'Power', ['u'], 'red', 'neon', 'power'), btn(10, 3, 'Engines', ['i'], 'orange', 'neon', 'engine'),
  btn(0, 5, 'Shields', ['o'], 'blue', 'tactical', 'shield'), btn(2, 5, 'Weapons', ['p'], 'red', 'tactical', 'weapon'), btn(4, 5, 'Decoupled', ['v'], 'gold', 'tactical', 'target'), btn(6, 5, 'Cruise', ['c'], 'cyan', 'tactical', 'speed'),
] });

const shipPage = (): Page => ({ id: 'ship', name: 'Ship', widgets: [
  w('hologram', 0, 0, 6, 7, 'Ship', { model: 'auto', color: 'cyan' }),
  gauge(6, 0, 3, 3, 'Hull', 'ship.hull', 'green', 30, 'ring'), gauge(9, 0, 3, 3, 'Shields', 'ship.shields', 'blue', 20, 'ring'),
  gauge(6, 3, 6, 1, 'Hydrogen', 'ship.flight.fuel_h2', 'orange', 15, 'segments'), gauge(6, 4, 6, 1, 'Quantum fuel', 'ship.flight.fuel_qt', 'purple', 15, 'segments'),
  w('status', 6, 5, 6, 2, 'Systems', { color: 'cyan', items: [{ label: 'Gear', bind: 'ship.gear' }, { label: 'Lights', bind: 'ship.lights' }, { label: 'Landed', bind: 'ship.landed' }, { label: 'Boost', bind: 'ship.flight.boost' }] }),
] });

const footPage = (): Page => ({ id: 'foot', name: 'On foot', widgets: [
  gauge(0, 0, 6, 1, 'Health', 'actor.vitals.health', 'red', 35, 'segments'), gauge(0, 1, 6, 1, 'Oxygen', 'actor.vitals.oxygen', 'cyan', 30, 'segments'),
  gauge(0, 2, 6, 1, 'Hunger', 'actor.vitals.hunger', 'gold', 25, 'segments'), gauge(0, 3, 6, 1, 'Thirst', 'actor.vitals.thirst', 'blue', 25, 'segments'),
  readout(6, 0, 'aUEC', 'actor.uec', '', 'gold'), readout(9, 0, 'Heart rate', 'actor.vitals.heart_rate', 'bpm', 'red'),
  w('status', 6, 2, 6, 2, 'Environment', { color: 'green', items: [{ label: 'Breathable', bind: 'actor.env.breathable' }] }),
  btn(0, 5, 'Mobiglas', ['f1'], 'blue', 'hex', 'phone'), btn(2, 5, 'Starmap', ['f2'], 'purple', 'hex', 'star'), btn(4, 5, 'Scan', ['tab'], 'cyan', 'round', 'scan'),
] });

const orgPage = (): Page => ({ id: 'org', name: 'Org', widgets: [
  w('online', 0, 0, 5, 7, 'Org online', { color: 'gold' }),
  w('status', 5, 0, 4, 3, 'Ship', { color: 'cyan', items: [{ label: 'Gear', bind: 'ship.gear' }, { label: 'Lights', bind: 'ship.lights' }, { label: 'Landed', bind: 'ship.landed' }, { label: 'Boost', bind: 'ship.flight.boost' }] }),
  readout(9, 0, 'aUEC', 'actor.uec', '', 'gold'),
  btn(5, 3, 'Chat', ['enter'], 'blue', 'slab', 'chat'),
] });

const deckPage = (): Page => ({ id: 'deck', name: 'Action Deck', widgets: [
  readout(0, 0, 'Speed', 'ship.flight.speed', 'm/s', 'cyan'), gauge(3, 0, 3, 2, 'Hull', 'ship.hull', 'green', 30, 'segments'),
  gauge(6, 0, 3, 2, 'Shields', 'ship.shields', 'blue', 20, 'segments'), gauge(9, 0, 3, 2, 'Quantum', 'ship.flight.fuel_qt', 'purple', 15, 'segments'),
  actBtn(0, 2, 'Landing Gear', 'v_toggle_landing_system', 'blue', 'tactical', 'gear', { bind: 'ship.gear' }),
  actBtn(2, 2, 'Lights', 'v_lights', 'gold', 'tactical', 'light', { bind: 'ship.lights' }),
  actBtn(4, 2, 'Ping', 'v_invoke_ping', 'cyan', 'tactical', 'scan', { holdMs: 400 }),
  actBtn(6, 2, 'Flight Ready', 'v_flightready', 'green', 'tactical', 'power', { holdMs: 500 }),
  actBtn(8, 2, 'Power', 'v_power_toggle', 'red', 'tactical', 'power'),
  actBtn(10, 2, 'Engines', 'v_power_toggle_thrusters', 'orange', 'tactical', 'engine'),
  actBtn(0, 4, 'Shields', 'v_power_toggle_shields', 'blue', 'neon', 'shield'),
  actBtn(2, 4, 'Weapons', 'v_power_toggle_weapons', 'red', 'neon', 'weapon'),
  actBtn(4, 4, 'Quantum', 'v_toggle_qdrive_engagement', 'purple', 'neon', 'quantum', { holdMs: 500 }),
  actBtn(6, 4, 'Cruise', 'v_ifcs_toggle_cruise_control', 'cyan', 'neon', 'speed'),
  actBtn(8, 4, 'Decoupled', 'v_ifcs_toggle_vector_decoupling', 'gold', 'neon', 'target'),
  actBtn(10, 4, 'Doors', 'v_doors_toggle_all', 'grey', 'neon', 'lock'),
] });

function build(id: string, name: string, pages: (() => Page)[]): Layout {
  n = 0;
  return { v: 1, id, name, orientation: 'landscape', cols: 12, rows: 7, pages: pages.map((p) => p()) };
}
export const actionDeck = (): Layout => build('tpl-action-deck', 'Action Deck (Game Actions)', [deckPage, shipPage, footPage]);
export const flightFootOrg = (): Layout => build('tpl-flight-foot-org', 'Flight / On foot / Org', [flightPage, shipPage, footPage, orgPage]);
export const flightFoot = (): Layout => build('tpl-flight-foot', 'Flight / On foot', [flightPage, shipPage, footPage]);
export const flightOrg = (): Layout => build('tpl-flight-org', 'Flight / Org', [flightPage, shipPage, orgPage]);
export const footOrg = (): Layout => build('tpl-foot-org', 'On foot / Org', [footPage, orgPage]);
export const templates = (): Layout[] => [actionDeck(), flightFootOrg(), flightFoot(), flightOrg(), footOrg()];
