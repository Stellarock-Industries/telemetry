// Wire-frame "hologram" models. These are stylised shapes by ship type, not the exact ship: the game does not send geometry.
export type V3 = [number, number, number];
export interface Mesh { v: V3[]; e: [number, number][] }
export const MODELS = ['fighter', 'interceptor', 'gunship', 'freighter', 'miner', 'explorer', 'medic', 'rover'] as const;
export type Model = (typeof MODELS)[number];
export const MODEL_NAMES: Record<Model, string> = { fighter: 'Fighter', interceptor: 'Interceptor', gunship: 'Gunship', freighter: 'Freighter', miner: 'Miner', explorer: 'Explorer', medic: 'Medical', rover: 'Ground vehicle' };

class Builder {
  v: V3[] = []; e: [number, number][] = [];
  pt(p: V3): number { this.v.push(p); return this.v.length - 1; }
  line(a: number, b: number) { this.e.push([a, b]); }
  /** Closed or open outline through points. */
  poly(pts: V3[], close = true) { const ids = pts.map((p) => this.pt(p)); for (let i = 0; i < ids.length - 1; i++) this.line(ids[i], ids[i + 1]); if (close && ids.length > 2) this.line(ids[ids.length - 1], ids[0]); return ids; }
  /** Mirrored copy of an outline across x = 0, drawn as well as the original. */
  pair(pts: V3[], close = true) { this.poly(pts, close); this.poly(pts.map(([x, y, z]) => [-x, y, z] as V3), close); }
  box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number) {
    const ids: number[] = []; for (const dx of [-1, 1]) for (const dy of [-1, 1]) for (const dz of [-1, 1]) ids.push(this.pt([cx + dx * sx / 2, cy + dy * sy / 2, cz + dz * sz / 2]));
    for (let i = 0; i < 8; i++) for (const b of [1, 2, 4]) if (!(i & b)) this.line(i + ids[0], i + b + ids[0]);
  }
  /** Cylinder-like tube along z, with its own radii at both ends. */
  tube(cx: number, cy: number, z0: number, z1: number, r0: number, r1: number, n = 8) {
    const a: number[] = [], b: number[] = [];
    for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; a.push(this.pt([cx + Math.cos(t) * r0, cy + Math.sin(t) * r0, z0])); b.push(this.pt([cx + Math.cos(t) * r1, cy + Math.sin(t) * r1, z1])); }
    for (let i = 0; i < n; i++) { this.line(a[i], a[(i + 1) % n]); this.line(b[i], b[(i + 1) % n]); this.line(a[i], b[i]); }
  }
  /** Body made from rectangular cross-sections (nose first). */
  loft(sections: { z: number; hw: number; hh: number; y?: number }[]) {
    const rings = sections.map((s) => { const y = s.y ?? 0; return [this.pt([-s.hw, y - s.hh, s.z]), this.pt([s.hw, y - s.hh, s.z]), this.pt([s.hw, y + s.hh, s.z]), this.pt([-s.hw, y + s.hh, s.z])]; });
    rings.forEach((r) => { for (let i = 0; i < 4; i++) this.line(r[i], r[(i + 1) % 4]); });
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < 4; i++) this.line(rings[k][i], rings[k + 1][i]);
  }
  /** Finished mesh, moved so the middle of its bounding box sits at the origin (so it spins on the spot). */
  done(): Mesh {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of this.v) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
    const c = lo.map((l, i) => (l + hi[i]) / 2);
    return { v: this.v.map(([x, y, z]) => [x - c[0], y - c[1], z - c[2]] as V3), e: this.e };
  }
}

const builders: Record<Model, (b: Builder) => void> = {
  fighter: (b) => {
    b.loft([{ z: 1.7, hw: 0.03, hh: 0.03 }, { z: 0.9, hw: 0.22, hh: 0.14 }, { z: -0.4, hw: 0.3, hh: 0.18 }, { z: -1.2, hw: 0.26, hh: 0.2 }]);
    b.pair([[0.3, 0, 0.5], [1.4, 0, -0.9], [1.4, 0, -1.25], [0.3, 0, -1.1]]);
    b.pair([[0.22, 0.18, -0.9], [0.42, 0.75, -1.3], [0.42, 0.75, -1.45], [0.22, 0.2, -1.2]]);
    b.tube(-0.38, 0, -1.2, -1.55, 0.1, 0.12); b.tube(0.38, 0, -1.2, -1.55, 0.1, 0.12);
  },
  interceptor: (b) => {
    b.loft([{ z: 1.9, hw: 0.02, hh: 0.02 }, { z: 0.6, hw: 0.14, hh: 0.1 }, { z: -1.1, hw: 0.2, hh: 0.12 }]);
    b.pair([[0.14, 0, 0.5], [1.1, 0, -1.2], [0.14, 0, -1.2]]);
    b.pair([[0.12, 0.1, -0.8], [0.2, 0.5, -1.2], [0.12, 0.12, -1.1]], true);
    b.tube(0, 0, -1.1, -1.45, 0.11, 0.14);
  },
  gunship: (b) => {
    b.loft([{ z: 1.5, hw: 0.1, hh: 0.1 }, { z: 0.6, hw: 0.4, hh: 0.25 }, { z: -0.7, hw: 0.5, hh: 0.3 }, { z: -1.3, hw: 0.45, hh: 0.28 }]);
    b.box(0.85, -0.05, -0.2, 0.35, 0.3, 1.2); b.box(-0.85, -0.05, -0.2, 0.35, 0.3, 1.2);
    b.box(0, 0.42, 0.1, 0.35, 0.18, 0.5);
    b.pair([[0.5, 0, 0.3], [0.7, 0, 0.3]], false); b.pair([[0.5, 0, -0.5], [0.7, 0, -0.5]], false);
    b.tube(-0.3, 0, -1.3, -1.6, 0.13, 0.15); b.tube(0.3, 0, -1.3, -1.6, 0.13, 0.15);
  },
  freighter: (b) => {
    b.loft([{ z: 1.9, hw: 0.12, hh: 0.14 }, { z: 1.3, hw: 0.32, hh: 0.26 }, { z: 0.8, hw: 0.38, hh: 0.3 }]);
    b.box(0, 0, -0.4, 0.8, 0.6, 1.9); b.box(0.75, -0.05, -0.6, 0.55, 0.45, 1.2); b.box(-0.75, -0.05, -0.6, 0.55, 0.45, 1.2);
    for (const x of [-0.5, -0.17, 0.17, 0.5]) b.tube(x, 0, -1.35, -1.7, 0.1, 0.12, 6);
  },
  miner: (b) => {
    b.box(0, 0, -0.2, 0.9, 0.7, 1.6); b.loft([{ z: 1.15, hw: 0.2, hh: 0.2, y: 0.1 }, { z: 0.6, hw: 0.4, hh: 0.3, y: 0.1 }]);
    b.tube(0, -0.28, 0.8, 2.0, 0.08, 0.26, 6); b.box(0.7, -0.15, -0.9, 0.4, 0.5, 0.6); b.box(-0.7, -0.15, -0.9, 0.4, 0.5, 0.6);
    b.tube(0, 0, -1.0, -1.35, 0.2, 0.24);
  },
  explorer: (b) => {
    b.tube(0, 0, 0.6, -0.8, 0.95, 0.95, 14); b.tube(0, 0, 1.4, 0.6, 0.25, 0.95, 14); b.tube(0, 0, -0.8, -1.2, 0.95, 0.4, 14);
    b.poly([[0.3, 0.3, 1.1], [0.3, 0.55, 0.7]], false); b.poly([[-0.3, 0.3, 1.1], [-0.3, 0.55, 0.7]], false);
  },
  medic: (b) => {
    b.tube(0, 0, 1.2, -1.1, 0.36, 0.36, 8); b.tube(0, 0, 1.7, 1.2, 0.04, 0.36, 8);
    b.box(0.7, 0, -0.1, 0.3, 0.3, 1.2); b.box(-0.7, 0, -0.1, 0.3, 0.3, 1.2); b.pair([[0.36, 0, 0.3], [0.55, 0, 0.3]], false); b.pair([[0.36, 0, -0.5], [0.55, 0, -0.5]], false);
    b.poly([[0, 0.45, 0.4], [0, 0.75, 0.4]], false); b.poly([[-0.15, 0.6, 0.4], [0.15, 0.6, 0.4]], false);
    b.tube(0, 0, -1.1, -1.4, 0.2, 0.26);
  },
  rover: (b) => {
    b.box(0, 0, 0, 0.9, 0.35, 1.7); b.box(0, 0.3, 0.2, 0.7, 0.3, 0.8);
    for (const x of [-0.55, 0.55]) for (const z of [-0.6, 0.6]) { const y = -0.25; const n = 8, r = 0.28; const a: number[] = [], c: number[] = []; for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; a.push(b.pt([x - 0.12, y + Math.cos(t) * r, z + Math.sin(t) * r])); c.push(b.pt([x + 0.12, y + Math.cos(t) * r, z + Math.sin(t) * r])); } for (let i = 0; i < n; i++) { b.line(a[i], a[(i + 1) % n]); b.line(c[i], c[(i + 1) % n]); b.line(a[i], c[i]); } }
  },
};
const cache = new Map<Model, Mesh>();
export function meshFor(m: Model): Mesh { let x = cache.get(m); if (!x) { const b = new Builder(); builders[m](b); x = b.done(); cache.set(m, x); } return x; }
export function meshRadius(m: Mesh): number { let r = 0; for (const [x, y, z] of m.v) r = Math.max(r, Math.hypot(x, y, z)); return r || 1; }

const KEYWORDS: [Model, string[]][] = [
  ['rover', ['ursa', 'nova', 'cyclone', 'ptv', 'greycat', 'tonk', 'roc ', 'ballista', 'tumbril', 'spartan', 'mule']],
  ['medic', ['apollo', 'cutlass red', 'medivac', 'ambulance', 'clipper']],
  ['miner', ['prospector', 'mole', 'orion', 'reclaimer', 'vulture', 'fortune', 'expanse', 'salvage']],
  ['freighter', ['freelancer', 'caterpillar', 'hercules', 'c2', 'm2', 'a2', 'msr', 'raft', 'starlancer', 'starfarer', 'mercury', 'spirit', 'crucible', 'cargo', 'hull']],
  ['explorer', ['carrack', '600i', '890', 'terrapin', 'nomad', 'odyssey', 'pioneer', 'zeus', 'constellation']],
  ['gunship', ['redeemer', 'hammerhead', 'cutlass', 'valkyrie', 'corsair', 'vanguard', 'sentinel', 'idris', 'polaris', 'retaliator', 'gunship']],
  ['interceptor', ['gladius', 'arrow', 'sabre', 'talon', 'scythe', 'razor', 'blade', 'mustang', 'aurora', '85x', '100i', '125a', '135c', 'm50', 'khartu', 'pisces']],
  ['fighter', ['hornet', 'f7', 'f8', 'ares', 'buccaneer', 'lightning', 'hurricane', 'eclipse', 'glaive', 'avenger', 'herald', 'prowler', 'defender', 'hawk', 'inferno', 'ion']],
];
/** The model shown for a ship: a keyword match on its name, otherwise a stable pick so a ship always gets the same shape. */
export function pickModel(...names: unknown[]): Model {
  const s = ' ' + names.filter((n) => typeof n === 'string').join(' ').toLowerCase().replace(/[_-]+/g, ' ') + ' ';
  if (s.trim() === '') return 'fighter';
  for (const [m, words] of KEYWORDS) if (words.some((w) => (w.length <= 3 ? s.includes(' ' + w) : s.includes(w)))) return m;
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return MODELS[h % MODELS.length];
}

const f1 = (n: number) => (Math.round(n * 10) / 10).toString();
export interface Projected { near: string; far: string; points: [number, number, number][] }
/** Rotates and projects a mesh to 2D path strings. Edges in front are drawn brighter than those behind. */
export function project(mesh: Mesh, yaw: number, pitch: number, w: number, h: number, radius = meshRadius(mesh)): Projected {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const R = Math.min(w, h) * 0.42 / radius, D = 6;
  const pts: [number, number, number][] = mesh.v.map(([x, y, z]) => {
    const x1 = x * cy + z * sy, z1 = -x * sy + z * cy; const y2 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    const k = D / (D + z2 / radius); return [w / 2 + x1 * R * k, h / 2 - y2 * R * k, z2];
  });
  let near = '', far = '';
  for (const [a, b] of mesh.e) { const p = pts[a], q = pts[b]; const seg = 'M' + f1(p[0]) + ' ' + f1(p[1]) + 'L' + f1(q[0]) + ' ' + f1(q[1]); if ((p[2] + q[2]) / 2 > 0) far += seg; else near += seg; }
  return { near, far, points: pts };
}
