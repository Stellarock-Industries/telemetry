import React, { useState } from 'react';
import { Modal, View, Text, ScrollView, StyleSheet, Pressable } from 'react-native';
import { Widget, COLORS, GaugeW, ReadoutW, ButtonW, StickW, StatusW, Page, BUTTON_STYLES, GAUGE_STYLES, ACTION_KINDS, MOUSE_BUTTONS, MAX_MACRO_STEPS, MAX_MACRO_MS, MacroStep } from '../core/layout';
import { PAD_BUTTONS, PAD_LABELS } from '../core/hid';
import { ICON_IDS } from '../core/icons';
import { MODELS, MODEL_NAMES } from '../core/hologram';
import { Icon } from './Icon';
import { KEY_GROUPS, keyLabel, chordLabel, MAX_CHORD } from '../core/keys';
import { CATALOG, validPath } from '../core/bindings';
import { Btn, Chip, Field, Row, Dim, Toast, k } from './kit';
import { ACCENT, C } from './theme';

function KeyPicker({ value, onChange }: { value: string[]; onChange: (k: string[]) => void }) {
  const [group, setGroup] = useState(0);
  const toggle = (key: string) => onChange(value.includes(key) ? value.filter((x) => x !== key) : value.length >= MAX_CHORD ? value : [...value, key]);
  return (
    <View>
      <Text style={k.label}>Keys (up to {MAX_CHORD}, pressed together)</Text>
      <Text style={{ color: C.gold, fontSize: 16, marginBottom: 6 }}>{value.length ? chordLabel(value) : 'none chosen'}</Text>
      <Row>{KEY_GROUPS.map((g, i) => <Chip key={g.name} title={g.name} on={i === group} onPress={() => setGroup(i)} />)}</Row>
      <Row>{KEY_GROUPS[group].keys.map((key) => <Chip key={key} title={keyLabel(key)} on={value.includes(key)} onPress={() => toggle(key)} />)}</Row>
      {value.length ? <Btn title="Clear keys" onPress={() => onChange([])} /> : null}
    </View>
  );
}
const KIND_NAMES: Record<string, string> = { keys: 'Keys', pad: 'Gamepad', mouse: 'Mouse', macro: 'Macro' };
function MacroEditor({ value, onChange }: { value: MacroStep[]; onChange: (m: MacroStep[]) => void }) {
  const [open, setOpen] = useState(-1);
  const upd = (i: number, p: Partial<MacroStep>) => onChange(value.map((m, j) => (j === i ? { ...m, ...p } : m)));
  return (
    <View>
      <Text style={k.label}>Macro steps (a key press, then a wait; max {MAX_MACRO_STEPS} steps, {MAX_MACRO_MS / 1000}s total)</Text>
      {value.map((m, i) => (
        <View key={i} style={{ marginBottom: 8 }}>
          <Row>
            <Text style={{ color: C.text, flex: 1 }}>{i + 1}. {m.keys.length ? chordLabel(m.keys) : 'wait only'}, then wait {m.ms} ms</Text>
            <Btn title={open === i ? 'Close' : 'Edit'} onPress={() => setOpen(open === i ? -1 : i)} />
            <Btn title="Remove" kind="danger" onPress={() => { onChange(value.filter((_, j) => j !== i)); setOpen(-1); }} />
          </Row>
          {open === i ? <View><KeyPicker value={m.keys} onChange={(keys) => upd(i, { keys })} />
            <Field label="Wait after (ms)" keyboardType="numeric" value={String(m.ms)} onChangeText={(t) => upd(i, { ms: Math.max(0, Math.min(MAX_MACRO_MS, Math.floor(numOr(t, 0)))) })} /></View> : null}
        </View>
      ))}
      {value.length < MAX_MACRO_STEPS ? <Btn title="+ Add step" onPress={() => { onChange([...value, { keys: [], ms: 100 }]); setOpen(value.length); }} /> : null}
    </View>
  );
}
function DataPicker({ value, onChange, label = 'Data' }: { value: string; onChange: (v: string, item?: (typeof CATALOG)[number]) => void; label?: string }) {
  const [open, setOpen] = useState(false); const cur = CATALOG.find((c) => c.path === value);
  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={k.label}>{label}</Text>
      <Pressable onPress={() => setOpen(!open)} style={[k.input]}><Text style={{ color: C.text }}>{cur ? cur.label : value || 'Pick a value'}{value && cur ? '  (' + value + ')' : ''}</Text></Pressable>
      {open ? <View><Row>{CATALOG.map((c) => <Chip key={c.path} title={c.label} on={c.path === value} onPress={() => { onChange(c.path, c); setOpen(false); }} />)}</Row>
        <Field label="Or type a path (for example ship.flight.speed)" value={value} onChangeText={(t) => onChange(t.trim())} />
        {value && !validPath(value) ? <Text style={{ color: C.warn }}>Letters, numbers, underscores and dots only.</Text> : null}</View> : null}
    </View>
  );
}
const numOr = (s: string, d: number) => { const n = Number(s); return Number.isFinite(n) ? n : d; };

export function WidgetEditor({ widget, pages, toast, onSave, onDelete, onClose }: { toast: string; widget: Widget; pages: Page[]; onSave: (w: Widget) => string | null; onDelete: () => void; onClose: () => void }) {
  const [w, setW] = useState<Widget>(widget); const [err, setErr] = useState('');
  const set = (p: Partial<Widget> & Record<string, unknown>) => setW((cur) => ({ ...cur, ...p }) as Widget);
  const pick = (path: string, item?: (typeof CATALOG)[number]) => {
    if (w.type === 'readout' && item) set({ bind: path, format: item.format, unit: item.unit ?? '', label: w.label === 'Speed' || !w.label ? item.label : w.label });
    else if (w.type === 'gauge' && item) set({ bind: path, min: item.min ?? 0, max: item.max ?? 100, unit: item.unit ?? (item.format === 'percent' ? '%' : '') });
    else set({ bind: path });
  };
  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={st.wrap}>
        <ScrollView contentContainerStyle={{ padding: 14 }} keyboardShouldPersistTaps="handled">
          <Text style={st.title}>Edit {w.type}</Text>
          {w.type !== 'online' ? <Field label="Label" value={w.label} maxLength={40} onChangeText={(t) => set({ label: t })} autoCapitalize="sentences" /> : null}
          <Text style={k.label}>Colour</Text><Row>{COLORS.map((c) => <Pressable key={c} onPress={() => set({ color: c })} style={[st.swatch, { backgroundColor: ACCENT[c] }, w.color === c && st.swatchOn]} />)}</Row>
          {w.type === 'button' ? <>
            <Text style={k.label}>Design</Text><Row>{BUTTON_STYLES.map((b) => <Chip key={b} title={b[0].toUpperCase() + b.slice(1)} on={(w as ButtonW).style === b} onPress={() => set({ style: b })} />)}</Row>
            <Text style={k.label}>Icon</Text>
            <Row><Pressable onPress={() => set({ icon: '' })} style={[st.ico, (w as ButtonW).icon === '' && st.icoOn]}><Text style={{ color: C.dim, fontSize: 11 }}>None</Text></Pressable>
              {ICON_IDS.map((id) => <Pressable key={id} onPress={() => set({ icon: id })} style={[st.ico, (w as ButtonW).icon === id && st.icoOn]}><Icon id={id} color={(w as ButtonW).icon === id ? C.gold : C.text} size={22} /></Pressable>)}</Row>
            <Text style={k.label}>Action</Text><Row>{ACTION_KINDS.map((a) => <Chip key={a} title={KIND_NAMES[a]} on={(w as ButtonW).kind === a} onPress={() => set({ kind: a })} />)}</Row>
            {(w as ButtonW).kind === 'keys' ? <KeyPicker value={(w as ButtonW).keys} onChange={(keys) => set({ keys })} /> : null}
            {(w as ButtonW).kind === 'pad' ? <><Text style={k.label}>Gamepad button</Text><Row>{PAD_BUTTONS.map((b) => <Chip key={b} title={PAD_LABELS[b]} on={(w as ButtonW).pad === b} onPress={() => set({ pad: b })} />)}</Row></> : null}
            {(w as ButtonW).kind === 'mouse' ? <><Text style={k.label}>Mouse button</Text><Row>{MOUSE_BUTTONS.map((b) => <Chip key={b} title={b[0].toUpperCase() + b.slice(1)} on={(w as ButtonW).mouse === b} onPress={() => set({ mouse: b })} />)}</Row></> : null}
            {(w as ButtonW).kind === 'macro' ? <MacroEditor value={(w as ButtonW).macro} onChange={(macro) => set({ macro })} /> : null}
            {(w as ButtonW).kind !== 'keys' ? <Dim>Gamepad, mouse and macro actions need the Bluetooth controller (Settings). Macro keys also go to the PC link if that output is on.</Dim> : null}
            {(w as ButtonW).kind !== 'macro' ? <><Text style={k.label}>When pressed</Text><Row><Chip title="Tap (press and release)" on={(w as ButtonW).mode === 'tap'} onPress={() => set({ mode: 'tap' })} /><Chip title="Hold while pressed" on={(w as ButtonW).mode === 'hold'} onPress={() => set({ mode: 'hold' })} /><Chip title="Toggle (stays on)" on={(w as ButtonW).mode === 'toggle'} onPress={() => set({ mode: 'toggle' })} /></Row></> : null}
            <DataPicker label="Light up when this is on (optional)" value={(w as ButtonW).bind} onChange={(p) => set({ bind: p })} />
            {(w as ButtonW).bind ? <Btn title="Remove indicator" onPress={() => set({ bind: '' })} /> : null}
          </> : null}
          {w.type === 'stick' ? <>
            <Text style={k.label}>Controls</Text><Row>{(['left', 'right', 'mouse'] as const).map((sd) => <Chip key={sd} title={sd === 'mouse' ? 'Mouse pointer' : sd === 'left' ? 'Left stick' : 'Right stick'} on={(w as StickW).side === sd} onPress={() => set({ side: sd })} />)}</Row>
            <Row><Chip title="Invert up / down" on={(w as StickW).invertY} onPress={() => set({ invertY: !(w as StickW).invertY })} /></Row>
            <Dim>Needs the Bluetooth controller. Touch anywhere in the area and slide; it works like an analog stick, or moves the mouse pointer.</Dim>
          </> : null}
          {w.type === 'readout' ? <>
            <DataPicker value={(w as ReadoutW).bind} onChange={pick} />
            <Text style={k.label}>Show as</Text><Row>{(['number', 'percent', 'text', 'onoff'] as const).map((f) => <Chip key={f} title={f === 'onoff' ? 'On / off' : f} on={(w as ReadoutW).format === f} onPress={() => set({ format: f })} />)}</Row>
            <Field label="Unit" value={(w as ReadoutW).unit} maxLength={10} onChangeText={(t) => set({ unit: t })} />
            <Field label="Decimals (0-4)" keyboardType="numeric" value={String((w as ReadoutW).decimals)} onChangeText={(t) => set({ decimals: Math.max(0, Math.min(4, Math.floor(numOr(t, 0)))) })} />
            <Field label="Multiply value by" keyboardType="numeric" value={String((w as ReadoutW).scale)} onChangeText={(t) => set({ scale: numOr(t, 1) })} />
          </> : null}
          {w.type === 'gauge' ? <>
            <DataPicker value={(w as GaugeW).bind} onChange={pick} />
            <Row><View style={{ flex: 1 }}><Field label="Empty at" keyboardType="numeric" value={String((w as GaugeW).min)} onChangeText={(t) => set({ min: numOr(t, 0) })} /></View><View style={{ flex: 1 }}><Field label="Full at" keyboardType="numeric" value={String((w as GaugeW).max)} onChangeText={(t) => set({ max: numOr(t, 100) })} /></View></Row>
            <Field label="Unit" value={(w as GaugeW).unit} maxLength={10} onChangeText={(t) => set({ unit: t })} />
            <Field label="Turn red below (optional)" keyboardType="numeric" value={(w as GaugeW).warnBelow === undefined ? '' : String((w as GaugeW).warnBelow)} onChangeText={(t) => set({ warnBelow: t === '' ? undefined : numOr(t, 0) })} />
            <Field label="Turn red above (optional)" keyboardType="numeric" value={(w as GaugeW).warnAbove === undefined ? '' : String((w as GaugeW).warnAbove)} onChangeText={(t) => set({ warnAbove: t === '' ? undefined : numOr(t, 0) })} />
            <Text style={k.label}>Design</Text><Row>{GAUGE_STYLES.map((g) => <Chip key={g} title={g[0].toUpperCase() + g.slice(1)} on={(w as GaugeW).style === g} onPress={() => set({ style: g })} />)}</Row>
            <Row><Chip title="Horizontal" on={!(w as GaugeW).vertical} onPress={() => set({ vertical: false })} /><Chip title="Vertical" on={(w as GaugeW).vertical} onPress={() => set({ vertical: true })} /></Row>
          </> : null}
          {w.type === 'status' ? <>
            <Text style={k.label}>Lights (each shows on when its value is on)</Text>
            {(w as StatusW).items.map((it, i) => <View key={i} style={st.item}><Field label="Name" value={it.label} maxLength={20} onChangeText={(t) => set({ items: (w as StatusW).items.map((x, j) => (j === i ? { ...x, label: t } : x)) })} />
              <DataPicker value={it.bind} onChange={(p, c) => set({ items: (w as StatusW).items.map((x, j) => (j === i ? { label: x.label || (c ? c.label : ''), bind: p } : x)) })} /><Btn title="Remove" kind="danger" onPress={() => set({ items: (w as StatusW).items.filter((_, j) => j !== i) })} /></View>)}
            {(w as StatusW).items.length < 16 ? <Btn title="Add a light" onPress={() => set({ items: [...(w as StatusW).items, { label: 'New', bind: 'ship.lights' }] })} /> : null}
          </> : null}
          {w.type === 'text' ? <><Text style={k.label}>Size</Text><Row>{(['sm', 'md', 'lg'] as const).map((z) => <Chip key={z} title={z === 'sm' ? 'Small' : z === 'md' ? 'Medium' : 'Large'} on={(w as any).size === z} onPress={() => set({ size: z })} />)}</Row></> : null}
          {w.type === 'page' ? <><Text style={k.label}>Goes to page</Text><Row>{pages.map((p) => <Chip key={p.id} title={p.name} on={(w as any).target === p.id} onPress={() => set({ target: p.id })} />)}</Row></> : null}
          {w.type === 'hologram' ? <><Text style={k.label}>Model</Text><Row><Chip title="Match my ship" on={(w as any).model === 'auto'} onPress={() => set({ model: 'auto' })} />{MODELS.map((m) => <Chip key={m} title={MODEL_NAMES[m]} on={(w as any).model === m} onPress={() => set({ model: m })} />)}</Row><Dim>A stylised wire-frame picked from your ship's name. The game does not send the real 3D model, so it shows a ship of the same type, not an exact copy.</Dim></> : null}
          {w.type === 'online' ? <Dim>Shows who in your org is online and in game. Needs the website link in Settings.</Dim> : null}
          {err ? <Text style={{ color: C.warn, marginTop: 8 }}>{err}</Text> : null}
          <Row><Btn title="Save" kind="primary" onPress={() => { const e = onSave(w); if (e) setErr(e); }} /><Btn title="Cancel" onPress={onClose} /><Btn title="Delete widget" kind="danger" onPress={onDelete} /></Row>
        </ScrollView>
        <Toast text={toast} />
      </View>
    </Modal>
  );
}
const st = StyleSheet.create({ wrap: { flex: 1, backgroundColor: C.bg }, title: { color: C.text, fontSize: 20, fontWeight: '700', marginBottom: 12, textTransform: 'capitalize' }, swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: 'transparent' }, swatchOn: { borderColor: '#fff' }, ico: { width: 40, height: 40, borderRadius: 8, borderWidth: 1, borderColor: C.line, backgroundColor: C.panel2, alignItems: 'center', justifyContent: 'center' }, icoOn: { borderColor: C.gold }, item: { borderWidth: 1, borderColor: C.line, borderRadius: 8, padding: 8, marginBottom: 8 } });
