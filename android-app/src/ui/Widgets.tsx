import React, { useRef, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, PanResponder } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Widget, ButtonW, StickW } from '../core/layout';
import { actionLabel, hasAction } from '../core/actions';
import { GameState, getPath, formatValue, isOn, fraction, level } from '../core/bindings';
import { RosterEntry } from '../core/connection';
import Svg, { Polygon, Circle } from 'react-native-svg';
import { ACCENT, C } from './theme';
import { Icon } from './Icon';
import { Hologram } from './Hologram';

export interface Ctx { state: GameState; roster: RosterEntry[]; act: (w: ButtonW, phase: 'tap' | 'down' | 'up') => void; latched: (id: string) => boolean; stick: (side: 'left' | 'right' | 'mouse', x: number, y: number) => void; goPage: (id: string) => void; editing: boolean }

const Label = ({ children }: { children: React.ReactNode }) => <Text style={s.label} numberOfLines={1}>{children}</Text>;

function Face({ w, col, lit, pressed, size, editing }: { w: ButtonW; col: string; lit: boolean; pressed: boolean; size: { w: number; h: number }; editing: boolean }) {
  const small = Math.min(size.w, size.h); const iconSize = Math.max(16, Math.min(34, small * 0.3));
  const label = actionLabel(w); const hint = !w.icon && size.h >= 70 && label ? <Text style={s.keys}>{label}</Text> : null;
  const led = w.bind && w.style !== 'switch' ? <View style={[s.led, { backgroundColor: lit ? col : C.line }]} /> : null;
  const stack = (ink: string, glow = false) => (
    <>
      {w.icon ? <Icon id={w.icon} color={ink} size={iconSize} /> : null}
      <Text style={[s.btnText, { color: ink }, glow && { textShadowColor: col, textShadowRadius: 10 }, w.icon ? { fontSize: 13, marginTop: 2 } : null]} numberOfLines={2}>{w.label}</Text>
      {hint}
    </>
  );
  switch (w.style) {
    case 'neon': return (
      <View style={[s.fill, { borderRadius: 16, borderWidth: 3, borderColor: col + '30', padding: 0 }]}>
        <View style={[s.fill, s.center, { borderRadius: 13, borderWidth: 2, borderColor: col, backgroundColor: pressed ? col + '55' : lit ? col + '28' : '#07080a' }]}>{stack(col, true)}{led}</View>
      </View>);
    case 'slab': return (
      <View style={[s.fill, s.center, { borderRadius: 8, backgroundColor: lit || !w.bind ? col : col + '88', borderBottomWidth: pressed ? 1 : 6, borderBottomColor: '#0007', marginTop: pressed ? 5 : 0 }]}>{stack('#0b0b0d')}</View>);
    case 'hex': {
      const W = size.w, H = size.h, i = 2, pts = [[W * 0.22, i], [W * 0.78, i], [W - i, H / 2], [W * 0.78, H - i], [W * 0.22, H - i], [i, H / 2]].map((q) => q.join(',')).join(' ');
      return (
        <View style={s.fill}>
          {W > 0 ? <Svg width={W} height={H} style={StyleSheet.absoluteFill}><Polygon points={pts} fill={pressed ? col : lit ? col + '44' : C.panel2} stroke={col} strokeWidth={2} strokeLinejoin="round" /></Svg> : null}
          <View style={[StyleSheet.absoluteFill, s.center, { paddingHorizontal: W * 0.18 }]}>{stack(pressed ? '#0b0b0d' : C.text)}</View>
        </View>);
    }
    case 'tactical': return (
      <View style={[s.fill, s.center, { backgroundColor: pressed ? col + '33' : '#0d0e11', borderWidth: StyleSheet.hairlineWidth, borderColor: C.line }]}>
        {[{ top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3 }, { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3 }, { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3 }, { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3 }].map((c, i) => <View key={i} style={[{ position: 'absolute', width: 14, height: 14, borderColor: col }, c]} />)}
        {w.icon ? <Icon id={w.icon} color={col} size={iconSize} /> : null}
        <Text style={[s.btnText, { fontSize: 13, letterSpacing: 1.6, textTransform: 'uppercase' }]} numberOfLines={2}>{w.label}</Text>{hint}
        {w.bind ? <View style={{ position: 'absolute', bottom: 3, left: 18, right: 18, height: 3, backgroundColor: lit ? col : 'transparent' }} /> : null}
      </View>);
    case 'round': { const d = Math.max(20, small - 4); return (
      <View style={[s.fill, s.center]}>
        <View style={[s.center, { width: d, height: d, borderRadius: d / 2, borderWidth: 3, borderColor: col, backgroundColor: pressed ? col : lit ? col + '44' : C.panel2 }]}>
          {w.icon ? <Icon id={w.icon} color={pressed ? '#0b0b0d' : col} size={Math.max(16, d * 0.34)} /> : null}
          <Text style={[s.btnText, { fontSize: Math.max(10, Math.min(15, d * 0.17)), color: pressed ? '#0b0b0d' : C.text }]} numberOfLines={2}>{w.label}</Text>
        </View>
      </View>); }
    case 'switch': { const on = pressed || lit; return (
      <View style={[s.fill, s.center, { backgroundColor: C.panel, borderRadius: 8, borderWidth: 1, borderColor: C.line }]}>
        <View style={{ width: 54, height: 26, borderRadius: 13, backgroundColor: on ? col : '#2a2d33', justifyContent: 'center' }}><View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: on ? '#0b0b0d' : C.dim, marginLeft: on ? 30 : 4 }} /></View>
        <Text style={[s.btnText, { fontSize: 13, marginTop: 6 }]} numberOfLines={2}>{w.label}</Text>{hint}
      </View>); }
    case 'minimal': return (
      <View style={[s.fill, s.center, { backgroundColor: pressed ? col + '22' : 'transparent', borderBottomWidth: lit ? 4 : 2, borderBottomColor: col }]}>
        {w.icon ? <Icon id={w.icon} color={col} size={iconSize} /> : null}
        <Text style={[s.btnText, { color: col }]} numberOfLines={2}>{w.label}</Text>{hint}
      </View>);
    default: return (
      <View style={[s.fill, s.btn, { borderColor: col, backgroundColor: pressed ? col : lit ? col + '55' : C.panel2 }]}>{stack(C.text)}{led}</View>);
  }
}
function Button({ w, ctx }: { w: ButtonW; ctx: Ctx }) {
  const [on, setOn] = useState(false);
  const lit = (w.bind ? isOn(getPath(ctx.state, w.bind)) : false) || (w.mode === 'toggle' && w.kind !== 'macro' && on); const col = ACCENT[w.color];
  const [size, setSize] = useState({ w: 0, h: 0 });
  const holdStyle = w.mode === 'hold' && w.kind !== 'macro';
  const fire = (phase: 'tap' | 'down' | 'up') => { if (ctx.editing || !hasAction(w)) return; Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); ctx.act(w, phase); if (w.mode === 'toggle') setOn(ctx.latched(w.id)); };
  return (
    <Pressable disabled={ctx.editing} style={s.fill} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      onPress={!holdStyle ? () => fire('tap') : undefined} onPressIn={holdStyle ? () => fire('down') : undefined} onPressOut={holdStyle ? () => fire('up') : undefined}>
      {({ pressed }) => <Face w={w} col={col} lit={lit} pressed={pressed && !ctx.editing} size={size} editing={ctx.editing} />}
    </Pressable>
  );
}

/** Virtual analog stick. The first touch is the centre, so it works wherever your thumb lands. */
function Stick({ w, ctx }: { w: StickW; ctx: Ctx }) {
  const [size, setSize] = useState(0); const [thumb, setThumb] = useState({ x: 0, y: 0 }); const col = ACCENT[w.color];
  const live = useRef({ w, ctx, size }); live.current = { w, ctx, size };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => !live.current.ctx.editing, onMoveShouldSetPanResponder: () => !live.current.ctx.editing, onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_e, g) => {
      const r = Math.max(20, live.current.size * 0.32); let x = g.dx / r, y = g.dy / r; const len = Math.hypot(x, y); if (len > 1) { x /= len; y /= len; }
      setThumb({ x: x * r, y: y * r }); live.current.ctx.stick(live.current.w.side, x, live.current.w.invertY ? -y : y);
    },
    onPanResponderRelease: () => { setThumb({ x: 0, y: 0 }); live.current.ctx.stick(live.current.w.side, 0, 0); },
    onPanResponderTerminate: () => { setThumb({ x: 0, y: 0 }); live.current.ctx.stick(live.current.w.side, 0, 0); },
  })).current;
  const d = Math.max(20, size * 0.9), td = d * 0.38;
  return (
    <View style={[s.fill, s.center]} onLayout={(e) => setSize(Math.min(e.nativeEvent.layout.width, e.nativeEvent.layout.height))} {...(ctx.editing ? {} : pan.panHandlers)}>
      <View style={[s.center, { width: d, height: d, borderRadius: d / 2, borderWidth: 2, borderColor: col + '88', backgroundColor: '#0a0b0d' }]}>
        <View style={{ position: 'absolute', width: d * 0.6, height: d * 0.6, borderRadius: d * 0.3, borderWidth: 1, borderColor: C.line }} />
        <View style={{ width: td, height: td, borderRadius: td / 2, backgroundColor: col, opacity: thumb.x || thumb.y ? 1 : 0.6, transform: [{ translateX: thumb.x }, { translateY: thumb.y }] }} />
      </View>
      {w.label ? <Text style={[s.keys, { position: 'absolute', bottom: 2 }]} numberOfLines={1}>{w.label}</Text> : null}
    </View>
  );
}

function SegBar({ f, col, vertical }: { f: number; col: string; vertical: boolean }) {
  const n = 20, on = Math.round(f * n);
  return <View style={[{ flex: 1, gap: 2 }, vertical ? { flexDirection: 'column-reverse', width: 18, alignSelf: 'center' } : { flexDirection: 'row' }]}>{Array.from({ length: n }, (_, i) => <View key={i} style={{ flex: 1, borderRadius: 1, backgroundColor: i < on ? col : '#ffffff12' }} />)}</View>;
}
function Ring({ f, col, text, label, warn }: { f: number; col: string; text: string; label: string; warn: boolean }) {
  const [sz, setSz] = useState(0); const r = Math.max(10, sz / 2 - 8), circ = 2 * Math.PI * r, arc = circ * 0.75;
  return (
    <View style={s.fill} onLayout={(e) => setSz(Math.min(e.nativeEvent.layout.width, e.nativeEvent.layout.height))}>
      {sz > 0 ? <View style={[StyleSheet.absoluteFill, s.center]}><Svg width={sz} height={sz}>
        <Circle cx={sz / 2} cy={sz / 2} r={r} stroke="#ffffff14" strokeWidth={7} strokeDasharray={`${arc} ${circ}`} strokeLinecap="round" fill="none" rotation={135} origin={`${sz / 2}, ${sz / 2}`} />
        <Circle cx={sz / 2} cy={sz / 2} r={r} stroke={col} strokeWidth={7} strokeDasharray={`${Math.max(0.01, arc * f)} ${circ}`} strokeLinecap="round" fill="none" rotation={135} origin={`${sz / 2}, ${sz / 2}`} />
      </Svg></View> : null}
      <View style={[StyleSheet.absoluteFill, s.center]}><Text style={[s.big, { fontSize: Math.max(14, sz * 0.2), color: warn ? C.warn : C.text }]} numberOfLines={1}>{text}</Text><Label>{label}</Label></View>
    </View>
  );
}

export function WidgetView({ w, ctx }: { w: Widget; ctx: Ctx }) {
  switch (w.type) {
    case 'button': return <Button w={w} ctx={ctx} />;
    case 'stick': return <Stick w={w} ctx={ctx} />;
    case 'readout': {
      const v = getPath(ctx.state, w.bind);
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label}</Label><Text style={[s.big, { color: ACCENT[w.color] }]} numberOfLines={1} adjustsFontSizeToFit>{formatValue(v, w)}</Text></View>;
    }
    case 'gauge': {
      const v = getPath(ctx.state, w.bind), f = fraction(v, w.min, w.max), lv = level(v, w.warnBelow, w.warnAbove); const col = lv === 'warn' ? C.warn : ACCENT[w.color];
      const txt = formatValue(v, { format: 'number', unit: w.unit, decimals: w.max - w.min <= 10 ? 1 : 0, scale: 1 });
      if (w.style === 'ring') return <View style={[s.fill, s.card, { borderColor: lv === 'warn' ? C.warn : C.line }]}><Ring f={f ?? 0} col={col} text={txt} label={w.label} warn={lv === 'warn'} /></View>;
      return (
        <View style={[s.fill, s.card, { borderColor: lv === 'warn' ? C.warn : C.line, flexDirection: w.vertical ? 'column-reverse' : 'column' }]}>
          <View style={s.gaugeHead}><Label>{w.label}</Label><Text style={[s.small, { color: col }]}>{txt}</Text></View>
          {w.style === 'segments' ? <SegBar f={f ?? 0} col={col} vertical={w.vertical} /> : (
          <View style={[s.track, w.vertical ? { flex: 1, width: 14, alignSelf: 'center', justifyContent: 'flex-end' } : { height: 14 }]}>
            <View style={w.vertical ? { height: `${(f ?? 0) * 100}%`, backgroundColor: col, borderRadius: 4 } : { width: `${(f ?? 0) * 100}%`, height: '100%', backgroundColor: col, borderRadius: 4 }} />
          </View>)}
        </View>
      );
    }
    case 'status':
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label}</Label><ScrollView>{w.items.map((it, i) => { const v = getPath(ctx.state, it.bind); const on = isOn(v); return <View key={i} style={s.row}><View style={[s.dot, { backgroundColor: v === undefined ? C.line : on ? ACCENT[w.color] : '#444' }]} /><Text style={s.small} numberOfLines={1}>{it.label}</Text></View>; })}</ScrollView></View>;
    case 'text': return <View style={[s.fill, { justifyContent: 'center' }]}><Text style={{ color: ACCENT[w.color], fontSize: w.size === 'lg' ? 28 : w.size === 'sm' ? 13 : 19, fontWeight: '700' }} numberOfLines={2}>{w.label}</Text></View>;
    case 'online':
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label || 'Org online'} ({ctx.roster.length})</Label><ScrollView>{ctx.roster.length ? ctx.roster.map((m, i) => <View key={i} style={s.row}><View style={[s.dot, { backgroundColor: m.status === 'game' ? C.ok : C.gold }]} /><Text style={s.small} numberOfLines={1}>{m.name}{m.ship ? ' - ' + m.ship : ''}</Text></View>) : <Text style={s.dim}>Nobody online, or the website link is off.</Text>}</ScrollView></View>;
    case 'hologram': return <Hologram w={w} state={ctx.state} editing={ctx.editing} />;
    case 'page':
      return <Pressable disabled={ctx.editing} onPress={() => ctx.goPage(w.target)} style={[s.fill, s.btn, { borderColor: ACCENT[w.color], backgroundColor: C.panel }]}><Text style={s.btnText}>{w.label}</Text></Pressable>;
  }
}

const s = StyleSheet.create({
  fill: { flex: 1 }, card: { backgroundColor: C.panel, borderWidth: 1, borderRadius: 8, padding: 8, overflow: 'hidden' },
  btn: { borderWidth: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center', padding: 4 }, center: { alignItems: 'center', justifyContent: 'center', padding: 4 },
  btnText: { color: C.text, fontWeight: '700', fontSize: 16, textAlign: 'center' }, keys: { color: C.dim, fontSize: 11, marginTop: 2 },
  led: { position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4 },
  label: { color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 }, big: { fontSize: 30, fontWeight: '800', marginTop: 2 },
  small: { color: C.text, fontSize: 13 }, dim: { color: C.dim, fontSize: 12 }, gaugeHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  track: { backgroundColor: '#0006', borderRadius: 4, overflow: 'hidden' }, row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }, dot: { width: 9, height: 9, borderRadius: 5 },
});
