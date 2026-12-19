'use strict';
/**
 * Extracts local-only player dossier fields from a raw TelemetryStreamResponse (sc.game.telemetry.v1)
 * for the desktop Dashboard without changing the website upload payload.
 */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const cleanStr = (v) => (typeof v === 'string' && v.trim() ? v.trim() : '');

function extractPlayerInfo(frame) {
  const st = isObj(frame) && isObj(frame.actor) && isObj(frame.actor.state) ? frame.actor.state : null;
  if (!st) return null;
  const loc = isObj(st.location) ? st.location : null;
  const hierarchy = loc && Array.isArray(loc.hierarchy)
    ? loc.hierarchy.map((x) => cleanStr(x && (x.display_name || x.id))).filter(Boolean)
    : [];
  const cs = typeof st.crime_stat === 'number' && Number.isFinite(st.crime_stat) && st.crime_stat >= 0 ? Math.round(st.crime_stat) : undefined;
  const out = {};
  const name = cleanStr(st.player_name); if (name) out.player_name = name;
  if (cs !== undefined) out.crime_stat = cs;
  if (hierarchy.length) {
    out.location = hierarchy.join(' › ');
    if (hierarchy[0]) out.system = hierarchy[0];
    if (hierarchy[1]) out.planet = hierarchy[1];
    if (hierarchy[2]) out.sublocation = hierarchy.slice(2).join(' › ');
  }
  if (loc) {
    const jur = cleanStr(loc.jurisdiction && (loc.jurisdiction.display_name || loc.jurisdiction.id));
    if (jur) out.jurisdiction = jur;
    if (typeof loc.armistice_zone === 'boolean') out.armistice = loc.armistice_zone;
  }
  const tc = isObj(st.tracked_contract) && isObj(st.tracked_contract.details) ? st.tracked_contract.details : null;
  if (tc && cleanStr(tc.title)) {
    out.contract = {
      title: cleanStr(tc.title),
      completed: typeof tc.objectives_completed === 'number' ? tc.objectives_completed : 0,
      total: typeof tc.objectives_total === 'number' ? tc.objectives_total : 0,
      objective: isObj(tc.current_objective) ? cleanStr(tc.current_objective.text) : '',
    };
  }
  const hdr = isObj(frame.header) ? frame.header : null;
  const dbg = isObj(frame.game) && isObj(frame.game.debug) ? frame.game.debug : null;
  if (hdr || dbg) {
    const srv = {};
    if (dbg && isObj(dbg.server) && typeof dbg.server.fps === 'number' && Number.isFinite(dbg.server.fps)) srv.fps = Math.round(dbg.server.fps * 10) / 10;
    if (dbg && cleanStr(dbg.shard_id)) srv.shard_id = cleanStr(dbg.shard_id);
    if (dbg && cleanStr(dbg.shard_name)) srv.shard_name = cleanStr(dbg.shard_name);
    const gt = (dbg && dbg.universe_time_unix_ms) || (hdr && hdr.game_time_unix_ms);
    if (gt !== undefined && gt !== null && Number(gt) > 0) srv.game_time_ms = Number(gt);
    if (Object.keys(srv).length) out.server = srv;
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { extractPlayerInfo };
