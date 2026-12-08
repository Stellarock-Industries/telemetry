import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet, BackHandler, AppState } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as NavigationBar from 'expo-navigation-bar';
import * as Application from 'expo-application';
import { StatusBar } from 'expo-status-bar';
import { useKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
import { getRandomBytes } from 'expo-crypto';
import { Connection, PcConfig, SiteConfig, Status } from './src/core/connection';
import { Layout, Widget, WidgetType, moveWidget, resizeWidget, addWidget, blankWidget, updateWidget, removeWidget, addPage, removePage, renamePage, importLayout, LayoutError, newId } from './src/core/layout';
import { loadSaved, saveLayouts, saveActive, savePc, saveSite, loadPrefs, savePrefs } from './src/storage';
import { Canvas } from './src/ui/Canvas';
import { WidgetEditor } from './src/ui/Editor';
import { Settings } from './src/ui/Settings';
import { Btn, Chip } from './src/ui/kit';
import { useUpdater } from './src/ui/useUpdater';
import { dueForCheck } from './src/core/update';
import { C } from './src/ui/theme';
import { useBluetooth } from './src/ui/useBluetooth';
import { OutputRouter } from './src/core/output';
import type { OutputPref } from './src/storage';

const APP_JSON_VERSION: string = require('./app.json').expo.version as string;
const VERSION: string = Application.nativeApplicationVersion || APP_JSON_VERSION;   // the release workflow bakes e.g. 1.1.0.57 into the APK
const TYPES: { type: WidgetType; name: string }[] = [{ type: 'button', name: 'Button' }, { type: 'stick', name: 'Stick' }, { type: 'readout', name: 'Readout' }, { type: 'gauge', name: 'Gauge' }, { type: 'status', name: 'Lights' }, { type: 'text', name: 'Text' }, { type: 'online', name: 'Org online' }, { type: 'hologram', name: 'Ship hologram' }, { type: 'page', name: 'Page link' }];

export default function App() { return <SafeAreaProvider><Main /></SafeAreaProvider>; }

function Main() {
  useKeepAwake();
  const ins = useSafeAreaInsets();
  const [fullscreen, setFullscreen] = useState(true); const [autoUpdate, setAutoUpdate] = useState(true); const lastCheck = useRef(0);
  const up = useUpdater(APP_JSON_VERSION);
  const conn = useRef<Connection | null>(null);
  if (!conn.current) conn.current = new Connection({ fetch, WebSocket, rand: getRandomBytes, appVersion: VERSION });
  const c = conn.current;

  const [ready, setReady] = useState(false);
  const [layouts, setLayouts] = useState<Layout[]>([]); const [activeId, setActiveId] = useState(''); const [pageId, setPageId] = useState('');
  const [pc, setPc] = useState<PcConfig | null>(null); const [site, setSite] = useState<SiteConfig | null>(null);
  const [editing, setEditing] = useState(false); const [selected, setSelected] = useState<string | null>(null); const [editor, setEditor] = useState<Widget | null>(null); const [settings, setSettings] = useState(false);
  const [toast, setToast] = useState(''); const [, force] = useState(0); const toastTimer = useRef<any>(null);

  // Fullscreen: hide the Android navigation bar (it comes back for a moment on an edge swipe, then hides again).
  useEffect(() => {
    if (!fullscreen) { NavigationBar.setVisibilityAsync('visible').catch(() => {}); return; }
    const hide = () => { NavigationBar.setVisibilityAsync('hidden').catch(() => {}); };
    let timer: any; hide();
    const sub = NavigationBar.addVisibilityListener((e) => { if (e.visibility === 'visible') { clearTimeout(timer); timer = setTimeout(hide, 2500); } });
    const app = AppState.addEventListener('change', (st_) => { if (st_ === 'active') hide(); });
    return () => { clearTimeout(timer); sub.remove(); app.remove(); };
  }, [fullscreen]);
  const [output, setOutput] = useState<OutputPref>('pc'); const [btAuto, setBtAuto] = useState(false);
  const prefs = useRef<import('./src/storage').Prefs>({ fullscreen: true, autoUpdate: true, lastUpdateCheck: 0, output: 'pc', btAuto: false });
  const putPrefs = useCallback((patch: Partial<typeof prefs.current>) => { prefs.current = { ...prefs.current, ...patch }; savePrefs(prefs.current).catch(() => {}); }, []);
  useEffect(() => {   // saved preferences, then one automatic update check (at most every 6 hours)
    loadPrefs().then((p) => {
      prefs.current = p; setOutput(p.output); setBtAuto(p.btAuto); if (p.btAuto) bt.start().then((ok) => { if (!ok) say('Could not turn the Bluetooth controller on.'); }); setFullscreen(p.fullscreen); setAutoUpdate(p.autoUpdate); lastCheck.current = p.lastUpdateCheck;
      if (p.autoUpdate && up.enabled && dueForCheck(p.lastUpdateCheck, Date.now())) {
        up.check().then((r) => { putPrefs({ lastUpdateCheck: Date.now() }); if (r.s === 'available') say('Update available: ' + r.info.version + '. Open Settings to install.'); });
      }
    }).catch(() => {});
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  const say = useCallback((m: string) => { setToast(m); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 3000); }, []);
  const routerRef = useRef<OutputRouter | null>(null);
  const bt = useBluetooth(() => { routerRef.current?.releaseAll(); say('Bluetooth device disconnected.'); });
  const btReady = useRef(false); btReady.current = bt.ready;
  if (!routerRef.current) routerRef.current = new OutputRouter({ mode: () => prefs.current.output, pc: (k, m) => c.press(k, m), hid: bt.driver, hidReady: () => btReady.current, say: (m) => say(m),
    timers: { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout: (h: any) => clearTimeout(h) } as any });
  const router = routerRef.current;
  useEffect(() => { const a = AppState.addEventListener('change', (n) => { if (n !== 'active') router.releaseAll(); }); return () => a.remove(); }, [router]);
  useEffect(() => { router.releaseAll(); }, [pageId, router]);
  useEffect(() => { const off = c.subscribe(() => force((n) => n + 1)); return () => { off(); }; }, [c]);
  useEffect(() => { (async () => { const s = await loadSaved(); setLayouts(s.layouts); setActiveId(s.activeId); setPageId(s.layouts.find((l) => l.id === s.activeId)!.pages[0].id); setPc(s.pc); setSite(s.site); c.configure(s.pc, s.site); c.start(); setReady(true); })(); return () => c.stop(); }, [c]);

  const layout = layouts.find((l) => l.id === activeId); const page = layout && (layout.pages.find((p) => p.id === pageId) ?? layout.pages[0]);
  useEffect(() => { if (ready) saveLayouts(layouts).catch(() => {}); }, [layouts, ready]);
  useEffect(() => { if (ready && activeId) saveActive(activeId).catch(() => {}); }, [activeId, ready]);
  useEffect(() => { if (!layout) return; ScreenOrientation.lockAsync(layout.orientation === 'portrait' ? ScreenOrientation.OrientationLock.PORTRAIT_UP : layout.orientation === 'auto' ? ScreenOrientation.OrientationLock.DEFAULT : ScreenOrientation.OrientationLock.LANDSCAPE).catch(() => {}); }, [layout?.orientation, layout?.id]);
  useEffect(() => { c.wantRoster = !!page && page.widgets.some((w) => w.type === 'online'); }, [c, page]);
  useEffect(() => { const h = BackHandler.addEventListener('hardwareBackPress', () => { if (editing) { setEditing(false); return true; } return false; }); return () => h.remove(); }, [editing]);

  const edit = (fn: (l: Layout) => Layout | null, fail = 'That does not fit there.') => { if (!layout) return; const n = fn(layout); if (!n) return say(fail); setLayouts((ls) => ls.map((l) => (l.id === n.id ? n : l))); };
  const ctx = useMemo(() => ({ state: c.state, roster: c.roster, editing, goPage: (id: string) => setPageId(id),
    act: (w: import('./src/core/layout').ButtonW, phase: 'tap' | 'down' | 'up') => router.button(w, phase), latched: (id: string) => router.isLatched(id),
    stick: (side: 'left' | 'right' | 'mouse', x: number, y: number) => router.stick(side, x, y) }), [c, c.state, c.roster, editing, router]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || !layout || !page) return <View style={st.root}><StatusBar hidden /></View>;
  const st_: Status = c.status; const sel = page.widgets.find((w) => w.id === selected) || null;
  const dot = (on: boolean, mid?: boolean) => <View style={[st.dot, { backgroundColor: on ? C.ok : mid ? C.gold : C.line }]} />;

  return (
    <View style={st.root}>
      <StatusBar hidden={fullscreen} />
      <View style={[st.bar, { paddingTop: Math.max(4, ins.top), paddingLeft: Math.max(8, ins.left), paddingRight: Math.max(8, ins.right) }]}>
        <Pressable onPress={() => setSettings(true)} style={st.menu}><Text style={st.menuText}>Settings{up.state.s === 'available' || up.state.s === 'ready' ? '  ●' : ''}</Text></Pressable>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }} style={{ flex: 1 }}>
          {layout.pages.map((p) => <Chip key={p.id} title={p.name} on={p.id === page.id} onPress={() => setPageId(p.id)} />)}
        </ScrollView>
        <Text style={st.dim}>PC</Text>{dot(st_.pc === 'connected', st_.pc === 'connecting')}<Text style={st.dim}>Web</Text>{dot(st_.site === 'ok', false)}
        <Text style={[st.dim, { color: st_.game === 'connected' ? C.ok : C.dim }]}>{st_.game === 'connected' ? 'In game' : st_.source === 'none' ? 'No data' : 'Idle'}</Text>
        <Pressable onPress={() => { setEditing(!editing); setSelected(null); }} style={[st.menu, editing && { backgroundColor: C.gold }]}><Text style={[st.menuText, editing && { color: '#000' }]}>{editing ? 'Done' : 'Edit'}</Text></Pressable>
      </View>

      {editing ? (
        <View style={[st.tools, { paddingLeft: Math.max(8, ins.left), paddingRight: Math.max(8, ins.right) }]}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, alignItems: 'center' }}>
            {TYPES.map((t) => <Btn key={t.type} title={'+ ' + t.name} onPress={() => edit((l) => addWidget(l, page.id, blankWidget(t.type, page.id, l.pages.find((p) => p.id !== page.id)?.id)), 'No free space on this page.')} />)}
            <View style={st.sep} />
            {sel ? <><Btn title="Edit" kind="primary" onPress={() => setEditor(sel)} /><Btn title="Delete" kind="danger" onPress={() => { edit((l) => removeWidget(l, page.id, sel.id)); setSelected(null); }} /></> : <Text style={st.dim}>Tap a widget to select it. Drag to move, drag the corner to resize.</Text>}
            <View style={st.sep} />
            <Btn title="+ Page" onPress={() => edit((l) => { const n = addPage(l, 'Page ' + (l.pages.length + 1)); if (n) setPageId(n.pages[n.pages.length - 1].id); return n; }, 'Too many pages.')} />
            <Btn title="Rename page" onPress={() => { setSettings(false); setEditor({ ...blankWidget('text', page.id), id: '__page', label: page.name }); }} />
            {layout.pages.length > 1 ? <Btn title="Delete page" kind="danger" onPress={() => edit((l) => { const n = removePage(l, page.id); if (n) setPageId(n.pages[0].id); return n; })} /> : null}
          </ScrollView>
        </View>
      ) : null}

      <View style={{ flex: 1, paddingLeft: ins.left, paddingRight: ins.right, paddingBottom: ins.bottom }}>
      <Canvas layout={layout} page={page} ctx={ctx} selectedId={selected} onSelect={setSelected}
        onMove={(id, x, y) => edit((l) => moveWidget(l, page.id, id, x, y))} onResize={(id, w, h) => edit((l) => resizeWidget(l, page.id, id, w, h), 'It does not fit there.')} />
      </View>
      {toast ? <View style={st.toast} pointerEvents="none"><Text style={{ color: C.text }}>{toast}</Text></View> : null}

      {editor ? <WidgetEditor widget={editor} pages={layout.pages}
        onClose={() => setEditor(null)} onDelete={() => { if (editor.id !== '__page') edit((l) => removeWidget(l, page.id, editor.id)); setEditor(null); setSelected(null); }}
        onSave={(w) => { if (w.id === '__page') { edit((l) => renamePage(l, page.id, w.label)); setEditor(null); return null; } let bad = false; edit((l) => { const n = updateWidget(l, page.id, w); bad = !n; return n; }); if (bad) return 'Something in this widget is not valid.'; setEditor(null); return null; }} /> : null}

      {settings ? <Settings bt={{ available: bt.available, state: bt.state, running: bt.running, paired: bt.paired, message: bt.message, output, auto: btAuto,
          onOutput: (o) => { setOutput(o); putPrefs({ output: o }); }, onAuto: (on) => { setBtAuto(on); putPrefs({ btAuto: on }); }, onStart: () => { bt.start(); }, onStop: bt.stop, onConnect: bt.connect, onDisconnect: bt.disconnect, onDiscoverable: bt.discoverable, onRefresh: bt.refresh }}
        status={st_} pc={pc} site={site} layouts={layouts} activeId={activeId} version={VERSION} fullscreen={fullscreen} onFullscreen={(on) => { setFullscreen(on); putPrefs({ fullscreen: on }); }}
        updates={{ enabled: up.enabled, state: up.state, installed: up.installed, auto: autoUpdate, onAuto: (on) => { setAutoUpdate(on); putPrefs({ autoUpdate: on }); },
          onCheck: () => { up.check().then(() => putPrefs({ lastUpdateCheck: Date.now() })); }, onInstall: () => { if ('info' in up.state && up.state.info) up.install(up.state.info); },
          onRetry: () => { if (up.state.s === 'ready') up.retryInstall(up.state.uri, up.state.info); }, onPage: () => { if ('info' in up.state && up.state.info) up.openPage(up.state.info); } }}
        onClose={() => setSettings(false)}
        onPc={(n) => { setPc(n); savePc(n).catch(() => {}); c.configure(n, site); }}
        onSite={(n) => { setSite(n); saveSite(n).catch(() => {}); c.configure(pc, n); }}
        onSelect={(id) => { setActiveId(id); const l = layouts.find((x) => x.id === id); if (l) setPageId(l.pages[0].id); setEditing(false); }}
        onAddTemplate={(t) => { const l = { ...t, id: newId('l') }; setLayouts((ls) => [...ls, l]); setActiveId(l.id); setPageId(l.pages[0].id); }}
        onDelete={(id) => { if (layouts.length < 2) return; const rest = layouts.filter((l) => l.id !== id); setLayouts(rest); setActiveId(rest[0].id); setPageId(rest[0].pages[0].id); }}
        onRename={(id, name) => setLayouts((ls) => ls.map((l) => (l.id === id ? { ...l, name: name.slice(0, 40) } : l)))}
        onImport={(text) => { try { const l = importLayout(text); setLayouts((ls) => [...ls, l]); setActiveId(l.id); setPageId(l.pages[0].id); return null; } catch (e) { return e instanceof LayoutError ? e.message : 'Could not import that.'; } }} /> : null}
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg }, bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 4, backgroundColor: C.panel, borderBottomWidth: 1, borderColor: C.line },
  tools: { paddingHorizontal: 8, paddingVertical: 6, backgroundColor: C.panel2, borderBottomWidth: 1, borderColor: C.line }, menu: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: C.line }, menuText: { color: C.text, fontWeight: '600', fontSize: 13 },
  dim: { color: C.dim, fontSize: 12 }, dot: { width: 9, height: 9, borderRadius: 5 }, sep: { width: 1, height: 24, backgroundColor: C.line, marginHorizontal: 4 },
  toast: { position: 'absolute', bottom: 16, alignSelf: 'center', backgroundColor: '#000c', borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
});
