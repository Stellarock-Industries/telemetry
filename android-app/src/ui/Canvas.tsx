import React, { useMemo, useRef, useState } from 'react';
import { View, Text, PanResponder, StyleSheet, LayoutChangeEvent } from 'react-native';
import { Layout, Page, Widget } from '../core/layout';
import { WidgetView, Ctx } from './Widgets';
import { C } from './theme';

const GAP = 6;

interface Props {
  layout: Layout; page: Page; ctx: Ctx; selectedId: string | null;
  onSelect: (id: string) => void; onMove: (id: string, x: number, y: number) => void; onResize: (id: string, w: number, h: number) => void;
}

function Frame({ w, cw, ch, ctx, selected, editing, onSelect, onMove, onResize }: { w: Widget; cw: number; ch: number; ctx: Ctx; selected: boolean; editing: boolean; onSelect: () => void; onMove: (x: number, y: number) => void; onResize: (w: number, h: number) => void }) {
  const [drag, setDrag] = useState<{ dx: number; dy: number } | null>(null); const [size, setSize] = useState<{ dw: number; dh: number } | null>(null);
  const live = useRef({ w, cw, ch, onMove, onResize, onSelect }); live.current = { w, cw, ch, onMove, onResize, onSelect };
  const mover = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onPanResponderGrant: () => live.current.onSelect(),
    onPanResponderMove: (_e, g) => setDrag({ dx: g.dx, dy: g.dy }),
    onPanResponderRelease: (_e, g) => { const L = live.current; setDrag(null); L.onMove(L.w.x + Math.round(g.dx / L.cw), L.w.y + Math.round(g.dy / L.ch)); },
    onPanResponderTerminate: () => setDrag(null),
  }), []);
  const sizer = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true, onPanResponderTerminationRequest: () => false,
    onPanResponderMove: (_e, g) => setSize({ dw: g.dx, dh: g.dy }),
    onPanResponderRelease: (_e, g) => { const L = live.current; setSize(null); L.onResize(Math.max(1, L.w.w + Math.round(g.dx / L.cw)), Math.max(1, L.w.h + Math.round(g.dy / L.ch))); },
    onPanResponderTerminate: () => setSize(null),
  }), []);
  const left = w.x * cw + (drag ? drag.dx : 0), top = w.y * ch + (drag ? drag.dy : 0);
  const width = w.w * cw - GAP + (size ? size.dw : 0), height = w.h * ch - GAP + (size ? size.dh : 0);
  return (
    <View style={[styles.frame, { left: left + GAP / 2, top: top + GAP / 2, width: Math.max(20, width), height: Math.max(20, height), zIndex: drag || size ? 10 : 1 }, editing && styles.editing, selected && styles.selected]}>
      <WidgetView w={w} ctx={ctx} />
      {editing ? <View style={StyleSheet.absoluteFill} {...mover.panHandlers} /> : null}
      {editing && selected ? <View style={styles.handle} {...sizer.panHandlers}><Text style={styles.handleText}>↘</Text></View> : null}
    </View>
  );
}

export function Canvas({ layout, page, ctx, selectedId, onSelect, onMove, onResize }: Props) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height });
  const cw = box.w / layout.cols, ch = box.h / layout.rows;
  return (
    <View style={styles.canvas} onLayout={onLayout}>
      {ctx.editing && box.w > 0 ? <Grid cols={layout.cols} rows={layout.rows} cw={cw} ch={ch} /> : null}
      {box.w > 0 ? page.widgets.map((w) => <Frame key={w.id} w={w} cw={cw} ch={ch} ctx={ctx} editing={ctx.editing} selected={selectedId === w.id} onSelect={() => onSelect(w.id)} onMove={(x, y) => onMove(w.id, x, y)} onResize={(nw, nh) => onResize(w.id, nw, nh)} />) : null}
    </View>
  );
}
const Grid = ({ cols, rows, cw, ch }: { cols: number; rows: number; cw: number; ch: number }) => (
  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
    {Array.from({ length: cols + 1 }, (_, i) => <View key={'c' + i} style={[styles.line, { left: i * cw, top: 0, bottom: 0, width: StyleSheet.hairlineWidth }]} />)}
    {Array.from({ length: rows + 1 }, (_, i) => <View key={'r' + i} style={[styles.line, { top: i * ch, left: 0, right: 0, height: StyleSheet.hairlineWidth }]} />)}
  </View>
);
const styles = StyleSheet.create({
  canvas: { flex: 1, backgroundColor: C.bg }, frame: { position: 'absolute' }, line: { position: 'absolute', backgroundColor: C.line },
  editing: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.dim, borderRadius: 10 }, selected: { borderColor: C.gold, borderStyle: 'solid', borderWidth: 2 },
  handle: { position: 'absolute', right: -6, bottom: -6, width: 30, height: 30, borderRadius: 15, backgroundColor: C.gold, alignItems: 'center', justifyContent: 'center' }, handleText: { color: '#000', fontWeight: '900' },
});
