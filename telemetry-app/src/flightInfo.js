'use strict';
/**
 * Extracts local-only flight cockpit data from a raw TelemetryStreamResponse (sc.game.telemetry.v1)
 * for the desktop Flight view without changing the website upload payload.
 */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e30 ? v : undefined);
const near = (v) => { const n = num(v); return n !== undefined && Math.abs(n) < 1e9 ? n : undefined; };
const pct = (v) => (num(v) === undefined ? undefined : Math.round(Math.max(0, Math.min(1, v)) * 1000) / 10);
const enumName = (v, prefix) => {
  if (typeof v !== 'string') return undefined;
  const s = v.startsWith(prefix) ? v.slice(prefix.length) : v;
  return s === 'UNSPECIFIED' || s === '' ? undefined : s;
};
const cleanStr = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const avail = (a) => (isObj(a) && typeof a.enabled === 'boolean' && typeof a.active === 'boolean'
  ? (a.active ? 'ACTIVE' : a.enabled ? 'ENABLED' : 'OFF')
  : undefined);

function extractFlightInfo(frame) {
  if (!isObj(frame)) return null;
  const ast = isObj(frame.actor) && isObj(frame.actor.state) ? frame.actor.state : null;
  const crewRole = ast ? enumName(ast.crew_role, 'ACTOR_CREW_ROLE_') : undefined;
  const operatorMode = ast ? enumName(ast.operator_mode, 'ACTOR_OPERATOR_MODE_') : undefined;
  const seatName = ast ? cleanStr(ast.seat_name) : undefined;
  const vs = isObj(frame.vehicle) && isObj(frame.vehicle.state) ? frame.vehicle.state : null;

  const out = { isPilot: crewRole === 'PILOT' };
  if (crewRole) out.crewRole = crewRole;
  if (operatorMode) out.operatorMode = operatorMode;
  if (seatName) out.seatName = seatName;

  if (!vs) return crewRole || operatorMode || seatName ? out : null;

  const ship = {
    name: cleanStr(vs.name) || cleanStr(vs.class_name) || 'Unknown ship',
    class_name: cleanStr(vs.class_name),
    manufacturer: cleanStr(vs.manufacturer),
    type: enumName(vs.type, 'VEHICLE_TYPE_'),
    lights: typeof vs.lights_enabled === 'boolean' ? vs.lights_enabled : undefined,
    hull: pct(vs.health),
  };
  if (isObj(vs.shields)) {
    ship.shields = pct(vs.shields.level);
    if (Array.isArray(vs.shields.faces) && vs.shields.faces.length) {
      ship.shieldFaces = vs.shields.faces.slice(0, 4).map((f) => pct(f)).filter((f) => f !== undefined);
    }
  }
  if (isObj(vs.master_mode)) {
    ship.masterMode = enumName(vs.master_mode.mode, 'VEHICLE_MASTER_MODE_');
    ship.masterSpooled = typeof vs.master_mode.spooled === 'boolean' ? vs.master_mode.spooled : undefined;
  }
  if (isObj(vs.doors)) {
    ship.doorsOpen = enumName(vs.doors.open_state, 'DOOR_OPEN_STATE_');
    ship.doorsLock = enumName(vs.doors.lock_state, 'DOOR_LOCK_STATE_');
  }
  if (isObj(vs.power)) {
    const p = {};
    for (const [k, v] of Object.entries(vs.power)) if (typeof v === 'boolean') p[k] = v;
    if (Object.keys(p).length) ship.power = p;
  }
  if (isObj(vs.annunciators)) {
    const w = {};
    for (const [k, v] of Object.entries(vs.annunciators)) {
      const n = enumName(v, 'ANNUNCIATOR_STATE_');
      if (n) w[k.toUpperCase()] = n;
    }
    if (Object.keys(w).length) ship.warnings = w;
  }
  if (isObj(vs.quantum_travel)) {
    const q = vs.quantum_travel;
    ship.quantum = {
      state: enumName(q.state, 'QUANTUM_TRAVEL_STATE_'),
      spool: pct(q.spool_ratio),
      calibration: pct(q.calibration_ratio),
      destination: isObj(q.destination) ? cleanStr(q.destination.display_name) || cleanStr(q.destination.id) : undefined,
      etaSeconds: num(q.eta_seconds),
      remainingDistanceM: num(q.remaining_distance_m),
    };
  }
  if (isObj(vs.flight)) {
    const fl = vs.flight;
    const fst = isObj(fl.state) ? fl.state : {};
    const ins = isObj(fl.instruments) ? fl.instruments : {};
    const fset = isObj(fl.settings) ? fl.settings : {};
    ship.flight = {
      isLanded: typeof fst.is_landed === 'boolean' ? fst.is_landed : undefined,
      gear: enumName(fst.gear, 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_'),
      vtol: enumName(fst.vtol, 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_'),
      transformation: enumName(fst.transformation, 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_'),
      speed: near(ins.speed),
      altitude: near(ins.altitude),
      radarAltitude: near(ins.radar_altitude),
      vspeed: near(ins.vertical_speed_indicator),
      airDensity: near(ins.atmospheric_density),
      heading: near(ins.heading),
      fuelH2: pct(ins.hydrogen_fuel),
      fuelQT: pct(ins.quantum_fuel),
      gCurrent: isObj(ins.g_meter) ? near(ins.g_meter.current) : undefined,
      gMax: isObj(ins.g_meter) ? near(ins.g_meter.max) : undefined,
      boost: isObj(ins.boost) ? {
        engaged: !!ins.boost.engaged,
        output: pct(ins.boost.output),
        reserves: pct(ins.boost.reserves),
        critical: !!ins.boost.critical,
      } : undefined,
      assist: {
        ifcs_coupled: avail(fset.ifcs_coupled),
        ifcs_esp: avail(fset.ifcs_esp),
        ifcs_gravity_compensation: avail(fset.ifcs_gravity_compensation),
        ifcs_g_safe: avail(fset.ifcs_g_safe),
        ifcs_cruise_mode: avail(fset.ifcs_cruise_mode),
        ifcs_speed_limiter: avail(fset.ifcs_speed_limiter),
        ifcs_proximity_assist: avail(fset.ifcs_proximity_assist),
        ifcs_proximity_assist_landing: avail(fset.ifcs_proximity_assist_landing),
        ifcs_stability: avail(fset.ifcs_stability),
        ifcs_core: avail(fset.ifcs_core),
        ifcs_wind_compensation: avail(fset.ifcs_wind_compensation),
        ifcs_command_behaviour: avail(fset.ifcs_command_behaviour),
        flight_light_amplification: typeof fset.flight_light_amplification === 'boolean' ? fset.flight_light_amplification : undefined,
        course_prediction: typeof fset.course_prediction === 'boolean' ? fset.course_prediction : undefined,
      },
    };
  }
  out.ship = ship;

  if (isObj(frame.weapons)) {
    const w = frame.weapons;
    const ws = isObj(w.settings) ? w.settings : {};
    const cm = {};
    const cmMap = { 1: 'decoy', 2: 'noise' };
    for (const c of Array.isArray(w.countermeasures) ? w.countermeasures : []) {
      const k = typeof c.type === 'number' ? cmMap[c.type] : (enumName(c && c.type, 'COUNTERMEASURE_TYPE_') || '').toLowerCase();
      if (k) cm[k] = (cm[k] || 0) + (num(c && c.amount) ?? 0);
    }
    out.weapons = {
      presetName: cleanStr(w.preset_name),
      presetIndex: num(w.preset_index),
      items: (Array.isArray(w.weapons) ? w.weapons : []).slice(0, 16).map((x) => ({
        name: cleanStr(x && x.name) || 'Weapon',
        powered: !!(x && x.is_powered),
        ready: !!(x && x.ready_to_fire),
        inPreset: !!(x && x.contained_in_preset),
      })),
      countermeasures: cm,
      settings: {
        gimbals_locked: typeof ws.gimbals_locked === 'boolean' ? ws.gimbals_locked : undefined,
        staggered_fire: typeof ws.staggered_fire === 'boolean' ? ws.staggered_fire : undefined,
        use_lag_pips: typeof ws.use_lag_pips === 'boolean' ? ws.use_lag_pips : undefined,
        use_single_pips: typeof ws.use_single_pips === 'boolean' ? ws.use_single_pips : undefined,
        use_fading_pips: typeof ws.use_fading_pips === 'boolean' ? ws.use_fading_pips : undefined,
        precision_lines: typeof ws.precision_lines === 'boolean' ? ws.precision_lines : undefined,
        magnified_ui: typeof ws.magnified_ui === 'boolean' ? ws.magnified_ui : undefined,
        fallback_convergence_distance: typeof ws.fallback_convergence_distance === 'boolean' ? ws.fallback_convergence_distance : undefined,
      },
    };
  }
  return out;
}

module.exports = { extractFlightInfo };
