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
  if (hierarchy.length) out.location = hierarchy.join(' › ');
  if (loc) {
    const jur = cleanStr(loc.jurisdiction && (loc.jurisdiction.display_name || loc.jurisdiction.id));
    if (jur) out.jurisdiction = jur;
    if (typeof loc.armistice_zone === 'boolean') out.armistice = loc.armistice_zone;
  }
  return Object.keys(out).length ? out : null;
}

module.exports = { extractPlayerInfo };
