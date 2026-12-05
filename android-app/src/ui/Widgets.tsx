import React from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Widget, ButtonW } from '../core/layout';
import { GameState, getPath, formatValue, isOn, fraction, level } from '../core/bindings';
import { chordLabel } from '../core/keys';
import { RosterEntry } from '../core/connection';
import { ACCENT, C } from './theme';

export interface Ctx { state: GameState; roster: RosterEntry[]; press: (keys: string[], mode: 'tap' | 'down' | 'up') => void; goPage: (id: string) => void; editing: boolean }

const Label = ({ children }: { children: React.ReactNode }) => <Text style={s.label} numberOfLines={1}>{children}</Text>;

function Button({ w, ctx }: { w: ButtonW; ctx: Ctx }) {
  const lit = w.bind ? isOn(getPath(ctx.state, w.bind)) : false; const col = ACCENT[w.color];
  const fire = (mode: 'tap' | 'down' | 'up') => { if (ctx.editing || !w.keys.length) return; Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); ctx.press(w.keys, mode); };
  return (
    <Pressable disabled={ctx.editing} onPress={w.mode === 'tap' ? () => fire('tap') : undefined} onPressIn={w.mode === 'hold' ? () => fire('down') : undefined} onPressOut={w.mode === 'hold' ? () => fire('up') : undefined}
      style={({ pressed }) => [s.fill, s.btn, { borderColor: col, backgroundColor: pressed ? col : lit ? col + '55' : C.panel2 }]}>
      <Text style={[s.btnText, { color: C.text }]} numberOfLines={2}>{w.label}</Text>
      {w.keys.length ? <Text style={s.keys}>{chordLabel(w.keys)}{w.mode === 'hold' ? ' (hold)' : ''}</Text> : null}
      {w.bind ? <View style={[s.led, { backgroundColor: lit ? col : C.line }]} /> : null}
    </Pressable>
  );
}

export function WidgetView({ w, ctx }: { w: Widget; ctx: Ctx }) {
  switch (w.type) {
    case 'button': return <Button w={w} ctx={ctx} />;
    case 'readout': {
      const v = getPath(ctx.state, w.bind);
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label}</Label><Text style={[s.big, { color: ACCENT[w.color] }]} numberOfLines={1} adjustsFontSizeToFit>{formatValue(v, w)}</Text></View>;
    }
    case 'gauge': {
      const v = getPath(ctx.state, w.bind), f = fraction(v, w.min, w.max), lv = level(v, w.warnBelow, w.warnAbove); const col = lv === 'warn' ? C.warn : ACCENT[w.color];
      const txt = formatValue(v, { format: 'number', unit: w.unit, decimals: w.max - w.min <= 10 ? 1 : 0, scale: 1 });
      return (
        <View style={[s.fill, s.card, { borderColor: lv === 'warn' ? C.warn : C.line, flexDirection: w.vertical ? 'column-reverse' : 'column' }]}>
          <View style={s.gaugeHead}><Label>{w.label}</Label><Text style={[s.small, { color: col }]}>{txt}</Text></View>
          <View style={[s.track, w.vertical ? { flex: 1, width: 14, alignSelf: 'center', justifyContent: 'flex-end' } : { height: 14 }]}>
            <View style={w.vertical ? { height: `${(f ?? 0) * 100}%`, backgroundColor: col, borderRadius: 4 } : { width: `${(f ?? 0) * 100}%`, height: '100%', backgroundColor: col, borderRadius: 4 }} />
          </View>
        </View>
      );
    }
    case 'status':
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label}</Label><ScrollView>{w.items.map((it, i) => { const v = getPath(ctx.state, it.bind); const on = isOn(v); return <View key={i} style={s.row}><View style={[s.dot, { backgroundColor: v === undefined ? C.line : on ? ACCENT[w.color] : '#444' }]} /><Text style={s.small} numberOfLines={1}>{it.label}</Text></View>; })}</ScrollView></View>;
    case 'text': return <View style={[s.fill, { justifyContent: 'center' }]}><Text style={{ color: ACCENT[w.color], fontSize: w.size === 'lg' ? 28 : w.size === 'sm' ? 13 : 19, fontWeight: '700' }} numberOfLines={2}>{w.label}</Text></View>;
    case 'online':
      return <View style={[s.fill, s.card, { borderColor: C.line }]}><Label>{w.label || 'Org online'} ({ctx.roster.length})</Label><ScrollView>{ctx.roster.length ? ctx.roster.map((m, i) => <View key={i} style={s.row}><View style={[s.dot, { backgroundColor: m.status === 'game' ? C.ok : C.gold }]} /><Text style={s.small} numberOfLines={1}>{m.name}{m.ship ? ' - ' + m.ship : ''}</Text></View>) : <Text style={s.dim}>Nobody online, or the website link is off.</Text>}</ScrollView></View>;
    case 'page':
      return <Pressable disabled={ctx.editing} onPress={() => ctx.goPage(w.target)} style={[s.fill, s.btn, { borderColor: ACCENT[w.color], backgroundColor: C.panel }]}><Text style={s.btnText}>{w.label}</Text></Pressable>;
  }
}

const s = StyleSheet.create({
  fill: { flex: 1 }, card: { backgroundColor: C.panel, borderWidth: 1, borderRadius: 8, padding: 8, overflow: 'hidden' },
  btn: { borderWidth: 2, borderRadius: 10, alignItems: 'center', justifyContent: 'center', padding: 4 },
  btnText: { color: C.text, fontWeight: '700', fontSize: 16, textAlign: 'center' }, keys: { color: C.dim, fontSize: 11, marginTop: 2 },
  led: { position: 'absolute', top: 6, right: 6, width: 8, height: 8, borderRadius: 4 },
  label: { color: C.dim, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 }, big: { fontSize: 30, fontWeight: '800', marginTop: 2 },
  small: { color: C.text, fontSize: 13 }, dim: { color: C.dim, fontSize: 12 }, gaugeHead: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  track: { backgroundColor: '#0006', borderRadius: 4, overflow: 'hidden' }, row: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 }, dot: { width: 9, height: 9, borderRadius: 5 },
});
