import React, { useState } from 'react';
import { Modal, View, Text, ScrollView, Share, StyleSheet, Pressable } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Layout } from '../core/layout';
import { templates } from '../core/templates';
import { PcConfig, SiteConfig, Status, pairWithPc } from '../core/connection';
import { parseToken, normalizeSiteUrl } from '../core/signing';
import { Btn, Chip, Field, Row, Section, Dim, Toast } from './kit';
import { C } from './theme';
import { UpdateState } from './useUpdater';
import type { OutputPref } from '../storage';
import type { HidState, PairedDevice } from '../core/hidNative';

export interface BtProps { available: boolean; state: HidState; running: boolean; paired: PairedDevice[]; message: string; output: OutputPref; auto: boolean;
  onOutput: (o: OutputPref) => void; onAuto: (on: boolean) => void; onStart: () => void; onStop: () => void; onConnect: (address: string) => void; onDisconnect: () => void; onDiscoverable: () => void; onRefresh: () => void }
export interface SettingsProps {
  toast: string; bt: BtProps;
  status: Status; pc: PcConfig | null; site: SiteConfig | null; layouts: Layout[]; activeId: string; version: string; fullscreen: boolean; onFullscreen: (on: boolean) => void;
  updates: { enabled: boolean; state: UpdateState; installed: string; auto: boolean; onAuto: (on: boolean) => void; onCheck: () => void; onInstall: () => void; onRetry: () => void; onPage: () => void };
  onPc: (c: PcConfig | null) => void; onSite: (c: SiteConfig | null) => void; onSelect: (id: string) => void; onAddTemplate: (l: Layout) => void;
  onDelete: (id: string) => void; onRename: (id: string, name: string) => void; onImport: (text: string) => string | null; onClose: () => void;
}
const deviceName = () => 'Phone';

function Scanner({ onCode, onClose }: { onCode: (data: string) => void; onClose: () => void }) {
  const [perm, ask] = useCameraPermissions();
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        {perm?.granted ? <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data }) => onCode(data)} />
          : <View style={{ flex: 1, justifyContent: 'center', padding: 20, gap: 12 }}><Text style={{ color: C.text }}>The camera is only used to read the pairing code shown in the PC app.</Text><Btn title="Allow camera" kind="primary" onPress={() => ask()} /></View>}
        <View style={{ position: 'absolute', top: 30, right: 16 }}><Btn title="Close" onPress={onClose} /></View>
      </View>
    </Modal>
  );
}

function UpdateBlock(u: SettingsProps['updates']) {
  const s = u.state; const info = 'info' in s ? s.info : undefined; const busy = s.s === 'checking' || s.s === 'downloading' || s.s === 'verifying';
  const line = !u.enabled ? 'Updates are not set up in this build. Install new versions from your org website.'
    : s.s === 'checking' ? 'Checking for updates...' : s.s === 'current' ? 'You have the latest version.' : s.s === 'available' ? 'Version ' + s.info.version + ' is available.'
    : s.s === 'downloading' ? 'Downloading ' + s.info.version + '... ' + s.pct + '%' : s.s === 'verifying' ? 'Checking the download...' : s.s === 'ready' ? 'Downloaded and verified. If the installer did not open, press Install again.'
    : s.s === 'error' ? s.message : 'Installed version ' + u.installed + '.';
  return (<>
    <Dim>Installed: {u.installed}</Dim>
    <Dim>{line}</Dim>
    {info && info.notes && (s.s === 'available' || s.s === 'ready') ? <Dim>What is new: {info.notes}</Dim> : null}
    {u.enabled ? <Row>
      {s.s === 'available' ? <Btn title={'Download and install ' + s.info.version} kind="primary" onPress={u.onInstall} /> : s.s === 'ready' ? <Btn title="Install" kind="primary" onPress={u.onRetry} /> : s.s === 'error' && s.info ? <Btn title="Try again" kind="primary" onPress={u.onInstall} /> : null}
      <Btn title={s.s === 'checking' ? 'Checking...' : 'Check for updates'} disabled={busy} onPress={u.onCheck} />
      {info ? <Btn title="Release page" onPress={u.onPage} /> : null}
    </Row> : null}
    {u.enabled ? <Row><Chip title="Check automatically when the app opens" on={u.auto} onPress={() => u.onAuto(!u.auto)} /></Row> : null}
    {u.enabled ? <Dim>Android asks you to confirm every install, and only accepts updates signed with the same key as this app. The first time it may ask you to allow installs from Stellarock Industries.</Dim> : null}
  </>);
}

function BtBlock(b: BtProps) {
  const connected = b.running && b.state.connected;
  const line = !b.available ? 'This phone or build cannot act as a Bluetooth controller.' : !b.running ? 'Controller is off.' : connected ? 'Connected to ' + (b.state.hostName || b.state.hostAddress) + '.' : 'On, waiting for a device to connect.';
  return (<>
    <Dim>Send button presses to any PC, console or tablet over Bluetooth, as a keyboard, mouse and gamepad. Button actions are set per button in Edit mode.</Dim>
    <Row>
      <Chip title="PC link only" on={b.output === 'pc'} onPress={() => b.onOutput('pc')} />
      <Chip title="Bluetooth only" on={b.output === 'bluetooth'} onPress={() => b.onOutput('bluetooth')} />
      <Chip title="Both" on={b.output === 'both'} onPress={() => b.onOutput('both')} />
    </Row>
    <Dim>Status: {line}</Dim>
    {b.message ? <Dim>{b.message}</Dim> : null}
    {b.available ? <>
      <Row>
        {b.running ? <Btn title="Turn controller off" onPress={b.onStop} /> : <Btn title="Turn controller on" kind="primary" onPress={b.onStart} />}
        {b.running ? <Btn title="Make discoverable" onPress={b.onDiscoverable} /> : null}
        {connected ? <Btn title="Disconnect" onPress={b.onDisconnect} /> : null}
      </Row>
      <Row><Chip title="Turn the controller on when the app opens" on={b.auto} onPress={() => b.onAuto(!b.auto)} /></Row>
      {b.running && !connected ? <>
        <Row><Text style={st.sub}>Paired devices</Text><Btn title="Refresh" onPress={b.onRefresh} /></Row>
        {b.paired.length ? b.paired.map((d) => <Row key={d.address}><Text style={{ color: C.text, flex: 1 }}>{d.name || d.address}</Text><Btn title="Connect" onPress={() => b.onConnect(d.address)} /></Row>) : <Dim>None yet.</Dim>}
      </> : null}
      <Dim>Windows shows your phone under its normal Bluetooth name (for example "Jack's phone"), not "Stellarock Controller". That is expected.</Dim>
      <Dim>First time: 1) On the PC, open Settings, Bluetooth and devices, and remove your phone if it is already listed (Windows remembers what it could do when first paired, and a phone paired before the controller was on will never show up as a controller). 2) Here, turn the controller on and press Make discoverable. 3) On the PC press Add device, Bluetooth, pick your phone and accept on both sides. 4) Back here, find your PC under Paired devices and press Connect. Windows then adds a keyboard and game controller under the phone.</Dim>
      <Dim>If Connect fails, check the message above. Turn the controller off and on, then try Connect again. Next time, just turn the controller on and press Connect.</Dim>
    </> : null}
    <Dim>Keyboard and mouse buttons work in every game. The gamepad shows up as a generic HID controller, so games that only accept Xbox (XInput) pads will not see it. Some phones switch this Bluetooth feature off.</Dim>
  </>);
}

export function Settings(p: SettingsProps) {
  const [host, setHost] = useState(''), [port, setPort] = useState('47821'), [code, setCode] = useState(''), [pcMsg, setPcMsg] = useState(''), [scan, setScan] = useState(false), [busy, setBusy] = useState(false);
  const [url, setUrl] = useState(p.site?.url || ''), [tok, setTok] = useState(''), [siteMsg, setSiteMsg] = useState('');
  const [imp, setImp] = useState(''), [impMsg, setImpMsg] = useState(''), [ren, setRen] = useState('');
  const active = p.layouts.find((l) => l.id === p.activeId); const ins = useSafeAreaInsets();

  async function pair(hosts: string[], prt: number, cd: string) {
    setBusy(true); setPcMsg('Pairing...'); let last = '';
    for (const h of hosts) { try { const c = await pairWithPc(h, prt, cd, deviceName()); p.onPc(c); setPcMsg('Paired with ' + h + '.'); setBusy(false); return; } catch (e: any) { last = e.message; } }
    setPcMsg(last || 'Could not pair.'); setBusy(false);
  }
  function scanned(data: string) {
    setScan(false);
    try { const j = JSON.parse(data); if (j && j.v === 1 && Array.isArray(j.h) && Number.isInteger(j.p) && /^\d{6}$/.test(String(j.c))) { pair(j.h.filter((x: unknown) => typeof x === 'string').slice(0, 4), j.p, String(j.c)); return; } } catch { /* */ }
    setPcMsg('That is not a Stellarock pairing code.');
  }
  function saveSite() {
    const u = normalizeSiteUrl(url), t = tok.trim() || (p.site?.token ?? '');
    if (!u) return setSiteMsg('Use the full https:// address of your org website.');
    if (!parseToken(t)) return setSiteMsg('Paste a device token (it starts with sctd1.).');
    p.onSite({ url: u, token: t }); setTok(''); setSiteMsg('Saved.');
  }
  const siteState = p.status.site === 'ok' ? 'Connected' : p.status.site === 'error' ? p.status.siteError : p.site ? 'Connecting...' : 'Not set up';
  const pcState = p.status.pc === 'connected' ? 'Connected' + (p.status.keys ? ', keys on' : ', keys unavailable') : p.pc ? 'Looking for your PC...' : 'Not paired';

  return (
    <Modal visible animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={p.onClose}>
      <View style={{ flex: 1, backgroundColor: C.bg }}>
        <ScrollView contentContainerStyle={{ paddingTop: Math.max(14, ins.top + 8), paddingBottom: Math.max(14, ins.bottom + 8), paddingLeft: Math.max(14, ins.left + 8), paddingRight: Math.max(14, ins.right + 8) }} keyboardShouldPersistTaps="handled">
          <Row><Text style={st.title}>Settings</Text><View style={{ flex: 1 }} /><Btn title="Done" kind="primary" onPress={p.onClose} /></Row>

          <Section title="Display">
            <Row><Chip title="Fullscreen: hide the Android navigation bar" on={p.fullscreen} onPress={() => p.onFullscreen(!p.fullscreen)} /></Row>
            <Dim>Swipe in from the screen edge to bring the bar back for a moment. Turn this off if your phone's gestures get in the way.</Dim>
          </Section>

          <Section title="App updates">
            <UpdateBlock {...p.updates} />
          </Section>

          <Section title="Controller (Bluetooth)">
            <BtBlock {...p.bt} />
          </Section>

          <Section title="PC link (live data and key presses)">
            <Dim>Status: {pcState}</Dim>
            {p.pc ? <Row><Dim>{p.pc.host}:{p.pc.port}</Dim><Btn title="Unpair" kind="danger" onPress={() => { p.onPc(null); setPcMsg(''); }} /></Row> : <>
              <Dim>In the PC app open Setup, turn the phone link on and press "Pair a phone". Your phone must be on the same Wi-Fi.</Dim>
              <Row><Btn title="Scan the QR code" kind="primary" onPress={() => setScan(true)} /></Row>
              <Field label="Or enter the PC address" placeholder="192.168.1.20" keyboardType="numbers-and-punctuation" value={host} onChangeText={setHost} />
              <Row><View style={{ flex: 1 }}><Field label="Port" keyboardType="numeric" value={port} onChangeText={setPort} /></View><View style={{ flex: 1 }}><Field label="6-digit code" keyboardType="numeric" maxLength={7} value={code} onChangeText={setCode} /></View></Row>
              <Btn title={busy ? 'Pairing...' : 'Pair'} disabled={busy} onPress={() => pair([host.trim()], Number(port), code)} />
            </>}
            {pcMsg ? <Dim>{pcMsg}</Dim> : null}
          </Section>

          <Section title="Website link (works anywhere, data only)">
            <Dim>Status: {siteState}</Dim>
            <Dim>On your org website open Account, Game telemetry and create a device token for this phone.</Dim>
            <Field label="Website address" placeholder="https://your-org-site.example" keyboardType="url" value={url} onChangeText={setUrl} />
            <Field label={p.site ? 'Device token (leave empty to keep the saved one)' : 'Device token'} placeholder="sctd1...." secureTextEntry value={tok} onChangeText={setTok} />
            <Row><Btn title="Paste token" onPress={async () => setTok((await Clipboard.getStringAsync()).trim())} /><Btn title="Save" kind="primary" onPress={saveSite} />{p.site ? <Btn title="Remove" kind="danger" onPress={() => { p.onSite(null); setUrl(''); setSiteMsg(''); }} /> : null}</Row>
            {siteMsg ? <Dim>{siteMsg}</Dim> : null}
            <Dim>The token signs every request and is kept in the phone's secure storage. Without the PC link, the website shows your last uploaded game data.</Dim>
          </Section>

          <Section title="Layouts">
            {p.layouts.map((l) => <Row key={l.id}><Chip title={l.name} on={l.id === p.activeId} onPress={() => p.onSelect(l.id)} /><Dim>{l.pages.length} page{l.pages.length === 1 ? '' : 's'}</Dim></Row>)}
            <Text style={st.sub}>Add from a template</Text>
            <Row>{templates().map((t) => <Btn key={t.id} title={t.name} onPress={() => p.onAddTemplate(t)} />)}</Row>
            {active ? <>
              <Field label="Rename the current layout" placeholder={active.name} autoCapitalize="sentences" value={ren} onChangeText={setRen} maxLength={40} />
              <Row><Btn title="Rename" disabled={!ren.trim()} onPress={() => { p.onRename(active.id, ren.trim()); setRen(''); }} /><Btn title="Share / export" onPress={() => Share.share({ message: JSON.stringify(active) }).catch(() => {})} />{p.layouts.length > 1 ? <Btn title="Delete" kind="danger" onPress={() => p.onDelete(active.id)} /> : null}</Row></> : null}
            <Field label="Import a layout (paste the text someone shared)" multiline numberOfLines={4} value={imp} onChangeText={setImp} style={{ minHeight: 70, textAlignVertical: 'top' }} />
            <Row><Btn title="Paste" onPress={async () => setImp(await Clipboard.getStringAsync())} /><Btn title="Import" kind="primary" disabled={!imp.trim()} onPress={() => { const e = p.onImport(imp); setImpMsg(e || 'Imported.'); if (!e) setImp(''); }} /></Row>
            {impMsg ? <Dim>{impMsg}</Dim> : null}
          </Section>
          <Dim>Stellarock Industries {p.version}. Key presses are sent to your PC over your own network only; nothing goes through a third party.</Dim>
        </ScrollView>
        <Toast text={p.toast} />
        {scan ? <Scanner onCode={scanned} onClose={() => setScan(false)} /> : null}
      </View>
    </Modal>
  );
}
const st = StyleSheet.create({ title: { color: C.text, fontSize: 22, fontWeight: '700' }, sub: { color: C.dim, marginTop: 10, marginBottom: 4 } });
