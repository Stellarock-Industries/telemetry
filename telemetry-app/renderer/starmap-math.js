'use strict';
/**
 * Pure 3D coordinate, distance, OM, and location-matching helpers for the
 * Stellarock Fleet Atlas (shared between Electron renderer and Node tests).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.StarmapMath = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  const METERS_PER_GM = 1e9;
  const SC_TO_GM = 1e-9;

  /**
   * Maps Star Citizen world coordinates (meters, Z-up) into Three.js scene
   * coordinates (1 unit = 1 Gm, Y-up, +SC_Y -> -sceneZ so top-down matches map north).
   */
  function toSceneCoords(x, y, z) {
    return {
      x: (Number(x) || 0) * SC_TO_GM,
      y: (Number(z) || 0) * SC_TO_GM,
      z: -(Number(y) || 0) * SC_TO_GM,
    };
  }

  function distanceMeters(a, b) {
    if (!a || !b) return 0;
    return Math.hypot((a.x || 0) - (b.x || 0), (a.y || 0) - (b.y || 0), (a.z || 0) - (b.z || 0));
  }

  function formatDistance(meters) {
    if (typeof meters !== 'number' || !Number.isFinite(meters) || meters < 0) return '–';
    if (meters >= 1e9) return (meters / 1e9).toFixed(2) + ' Gm';
    if (meters >= 1e6) return (meters / 1e6).toFixed(2) + ' Mm';
    if (meters >= 1e3) return Math.round(meters / 1e3).toLocaleString() + ' km';
    return Math.round(meters).toLocaleString() + ' m';
  }

  /**
   * Computes procedural Orbital Marker positions (OM-1..OM-6) around a planet or moon
   * using its game-file radius (`size`) and `qt.sub` (`SubPointRadiusMultiplier`).
   */
  function computeProceduralOMs(body) {
    if (!body || !body.om || !(body.size > 0)) return [];
    const mult = (body.qt && body.qt.sub > 0) ? body.qt.sub : 1.5;
    const r = body.size * mult;
    const offsets = [
      { id: 'OM-1', dx: 0, dy: 0, dz: r },
      { id: 'OM-2', dx: 0, dy: 0, dz: -r },
      { id: 'OM-3', dx: r, dy: 0, dz: 0 },
      { id: 'OM-4', dx: -r, dy: 0, dz: 0 },
      { id: 'OM-5', dx: 0, dy: r, dz: 0 },
      { id: 'OM-6', dx: 0, dy: -r, dz: 0 },
    ];
    return offsets.map((o) => ({
      name: o.id,
      kind: 'om',
      x: (body.x || 0) + o.dx,
      y: (body.y || 0) + o.dy,
      z: (body.z || 0) + o.dz,
    }));
  }

  function normText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\u2019'`]/g, "'")
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  /**
   * Builds a fast lookup index per system for matching telemetry location strings
   * (e.g., "Stanton › Hurston › Everus Harbor") to exact game-file objects.
   */
  function buildLookupIndex(data) {
    const systems = (data && data.systems) || {};
    const bySystem = {};
    const kindPriority = {
      planet: 10,
      moon: 9,
      landing_zone: 8,
      station: 7,
      gateway: 7,
      lagrange: 6,
      asteroid_qt: 5,
      outpost: 4,
      comm_array: 3,
      jump_point: 2,
      star: 1,
    };

    Object.keys(systems).forEach((sid) => {
      const objs = systems[sid].objects || [];
      const byNorm = new Map();
      const byUuid = new Map();
      objs.forEach((o) => {
        byUuid.set(o.uuid, o);
        const n = normText(o.name);
        if (!n) return;
        const prev = byNorm.get(n);
        if (!prev || (kindPriority[o.kind] || 0) > (kindPriority[prev.kind] || 0)) {
          byNorm.set(n, o);
        }
      });
      bySystem[sid] = { objs, byNorm, byUuid };
    });

    return bySystem;
  }

  /**
   * Matches telemetry fields (`system`, `planet`, `sublocation`, `location`, `jurisdiction`)
   * to `{ sysId, obj, anchorObj, sublocation }`.
   */
  function matchTelemetryLocation(data, index, info) {
    if (!info || !data || !data.systems) return { sysId: '', obj: null, anchorObj: null, sublocation: '' };
    const raw = String(info.location || (info.crew && info.crew.location) || '').trim();
    const parts = raw ? raw.split(/\s*[›>\/|]\s*/).map((s) => s.trim()).filter(Boolean) : [];
    const sysHint = normText(info.system || parts[0] || '');
    const planetHint = normText(info.planet || parts[1] || '');
    const subRaw = String(info.sublocation || (parts.length > 2 ? parts.slice(2).join(' › ') : '')).trim();
    const jurHint = normText(info.jurisdiction || (info.crew && info.crew.jurisdiction) || '');

    const sysIds = Object.keys(data.systems);
    let sysId = sysIds.find((sid) => sysHint === sid || sysHint.includes(sid)) || '';

    const searchSystems = sysId ? [sysId] : sysIds;
    const candidates = [];
    for (let i = parts.length - 1; i >= 0; i--) candidates.push(parts[i]);
    if (subRaw) candidates.push(subRaw);
    if (info.planet) candidates.push(info.planet);
    if (jurHint) candidates.push(jurHint);

    let matchedObj = null;
    for (const sid of searchSystems) {
      const idx = index[sid];
      if (!idx) continue;
      for (const c of candidates) {
        const cn = normText(c);
        if (!cn || cn === sid) continue;
        const exact = idx.byNorm.get(cn);
        if (exact) {
          sysId = sid;
          matchedObj = exact;
          break;
        }
      }
      if (matchedObj) break;
      // Substring fallback on major objects (planets, moons, stations, gateways, landing zones)
      for (const c of candidates) {
        const cn = normText(c);
        if (!cn || cn.length < 3 || cn === sid) continue;
        for (const o of idx.objs) {
          if (o.kind === 'asteroid' || o.kind === 'poi') continue;
          const on = normText(o.name);
          if (on && (on === cn || (cn.length >= 4 && (on.includes(cn) || cn.includes(on))))) {
            sysId = sid;
            matchedObj = o;
            break;
          }
        }
        if (matchedObj) break;
      }
      if (matchedObj) break;
    }

    // Resolve planet/moon/major anchor if matchedObj is an outpost/LZ/station orbiting a parent
    let anchorObj = matchedObj;
    if (matchedObj && sysId && index[sysId] && matchedObj.parent_uuid) {
      let cur = matchedObj;
      let guard = 0;
      while (cur && cur.parent_uuid && cur.kind !== 'planet' && cur.kind !== 'moon' && guard++ < 5) {
        const parent = index[sysId].byUuid.get(cur.parent_uuid);
        if (!parent || parent.kind === 'star') break;
        cur = parent;
      }
      if (cur && (cur.kind === 'planet' || cur.kind === 'moon')) {
        anchorObj = cur;
      }
    } else if (!anchorObj && sysId && planetHint && index[sysId]) {
      anchorObj = index[sysId].byNorm.get(planetHint) || null;
    }

    const sublocation = subRaw || (matchedObj && anchorObj && matchedObj !== anchorObj ? matchedObj.name : '') || (info.planet || '');
    return { sysId, obj: matchedObj, anchorObj, sublocation };
  }

  return {
    METERS_PER_GM,
    SC_TO_GM,
    toSceneCoords,
    distanceMeters,
    formatDistance,
    computeProceduralOMs,
    buildLookupIndex,
    matchTelemetryLocation,
  };
}));
