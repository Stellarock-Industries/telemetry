import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, PanResponder, StyleSheet, LayoutChangeEvent } from 'react-native';
import Svg, { Path, Circle } from 'react-native-svg';
import { meshFor, meshRadius, pickModel, project, MODELS, MODEL_NAMES, Model } from '../core/hologram';
import { GameState, getPath, fraction } from '../core/bindings';
import { HologramW } from '../core/layout';
import { ACCENT, C } from './theme';

const PITCH = 0.42;
/** Rotating wire-frame ship. Spins by itself, drag to turn it. Shows hull and shield state. */
export function Hologram({ w, state, editing }: { w: HologramW; state: GameState; editing: boolean }) {
  const name = getPath(state, 'ship.name'), cls = getPath(state, 'ship.class'), maker = getPath(state, 'ship.manufacturer');
  const model: Model = (MODELS as readonly string[]).includes(w.model) ? (w.model as Model) : pickModel(name, cls, maker);
  const mesh = useMemo(() => meshFor(model), [model]); const radius = useMemo(() => meshRadius(mesh), [mesh]);
  const [box, setBox] = useState({ w: 0, h: 0 }); const [yaw, setYaw] = useState(0.6); const [sweep, setSweep] = useState(0);
  const hold = useRef(false); const drag = useRef(0);
  useEffect(() => { const t = setInterval(() => { if (!hold.current) setYaw((y) => y + 0.035); setSweep((s) => (s + 0.03) % (Math.PI * 2)); }, 50); return () => clearInterval(t); }, []);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { hold.current = true; drag.current = 0; },
    onPanResponderMove: (_e, g) => { setYaw((y) => y + (g.dx - drag.current) * 0.012); drag.current = g.dx; },
    onPanResponderRelease: () => { hold.current = false; }, onPanResponderTerminate: () => { hold.current = false; },
  }), []);

  const hull = fraction(getPath(state, 'ship.hull'), 0, 100) ?? undefined, shields = fraction(getPath(state, 'ship.shields'), 0, 100) ?? undefined;
  const damaged = hull !== undefined && hull < 0.3; const col = damaged ? C.warn : ACCENT[w.color];
  const hasShip = typeof name === 'string' && name !== '';
  const P = box.w > 0 ? project(mesh, yaw, PITCH, box.w, box.h, radius) : null;
  const platform = useMemo(() => {
    if (!box.w) return { ring: '', ticks: '' }; const cx = box.w / 2, cy = box.h * 0.5 + Math.min(box.w, box.h) * 0.34, rx = Math.min(box.w, box.h) * 0.46, ry = rx * 0.28;
    let ring = '', ticks = ''; for (let i = 0; i <= 48; i++) { const t = (i / 48) * Math.PI * 2; ring += (i ? 'L' : 'M') + (cx + Math.cos(t) * rx).toFixed(1) + ' ' + (cy + Math.sin(t) * ry).toFixed(1); }
    for (let i = 0; i < 36; i++) { const t = (i / 36) * Math.PI * 2 + yaw * 0.5; const a = i % 3 === 0 ? 0.9 : 0.95; ticks += 'M' + (cx + Math.cos(t) * rx).toFixed(1) + ' ' + (cy + Math.sin(t) * ry).toFixed(1) + 'L' + (cx + Math.cos(t) * rx * a).toFixed(1) + ' ' + (cy + Math.sin(t) * ry * a).toFixed(1); }
    return { ring, ticks };
  }, [box.w, box.h, yaw]);
  const scan = useMemo(() => { let d = ''; for (let y = 2; y < box.h; y += 4) d += 'M0 ' + y + 'H' + box.w; return d; }, [box.w, box.h]);
  const sweepY = box.h * (0.5 + 0.5 * Math.sin(sweep));
  return (
    <View style={[s.fill, s.card, { borderColor: damaged ? C.warn : C.line }]} onLayout={(e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })} {...(editing ? {} : pan.panHandlers)}>
      {P ? (
        <Svg width={box.w} height={box.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={scan} stroke={col} strokeOpacity={0.07} strokeWidth={1} />
          <Path d={platform.ring} stroke={col} strokeOpacity={0.55} strokeWidth={1.5} fill="none" />
          <Path d={platform.ticks} stroke={col} strokeOpacity={0.5} strokeWidth={1} />
          {shields !== undefined ? <Circle cx={box.w / 2} cy={box.h / 2} r={Math.min(box.w, box.h) * 0.46} stroke={ACCENT.blue} strokeOpacity={0.15 + 0.55 * shields} strokeWidth={2} strokeDasharray="6 5" fill="none" /> : null}
          <Path d={P.far} stroke={col} strokeOpacity={hasShip ? 0.3 : 0.15} strokeWidth={1} />
          <Path d={P.near} stroke={col} strokeOpacity={hasShip ? 0.95 : 0.4} strokeWidth={1.8} strokeLinecap="round" />
          <Path d={'M0 ' + sweepY.toFixed(1) + 'H' + box.w} stroke={col} strokeOpacity={0.35} strokeWidth={1.5} />
        </Svg>
      ) : null}
      <Text style={[s.label, { color: col }]} numberOfLines={1}>{hasShip ? String(name) : 'No ship'}</Text>
      <Text style={s.dim} numberOfLines={1}>{typeof maker === 'string' ? maker : w.label || 'Ship'}</Text>
      <View style={s.foot} pointerEvents="none">
        <Text style={s.small}>Hull {hull === undefined ? '--' : Math.round(hull * 100) + '%'}   Shields {shields === undefined ? '--' : Math.round(shields * 100) + '%'}</Text>
        <Text style={s.dim}>{MODEL_NAMES[model]} model, stylised</Text>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  fill: { flex: 1 }, card: { backgroundColor: '#05090c', borderWidth: 1, borderRadius: 10, overflow: 'hidden', padding: 10 },
  label: { fontSize: 18, fontWeight: '800', letterSpacing: 1, textTransform: 'uppercase' }, dim: { color: C.dim, fontSize: 11 }, small: { color: C.text, fontSize: 12 },
  foot: { position: 'absolute', left: 10, right: 10, bottom: 8 },
});
