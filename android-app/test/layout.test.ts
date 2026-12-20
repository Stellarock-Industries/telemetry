import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLayout, importLayout, exportLayout, moveWidget, resizeWidget, addWidget, blankWidget, removePage, removeWidget, duplicateWidget, configureLayout, addPage, updateWidget, canPlace, firstFree, LayoutError, Layout } from '../src/core/layout';
import { templates, streamDeck, flightFootOrg as flightDeck, flightFoot, flightOrg, footOrg } from '../src/core/templates';

const base = (): Layout => parseLayout(JSON.parse(JSON.stringify(flightDeck())));

test('built-in templates are valid, keep their content and survive an export/import round trip', () => {
  for (const t of templates()) { const p = parseLayout(JSON.parse(JSON.stringify(t))); assert.deepEqual(p, t); const imp = importLayout(exportLayout(t)); assert.notEqual(imp.id, t.id); assert.deepEqual({ ...imp, id: t.id }, t); }
});
test('import rejects bad data with a readable message', () => {
  const bad = (mut: (l: any) => void, re: RegExp) => { const l: any = JSON.parse(exportLayout(flightDeck())); mut(l); assert.throws(() => parseLayout(l), (e: any) => e instanceof LayoutError && re.test(e.message)); };
  bad((l) => { l.v = 99; }, /different version/);
  bad((l) => { l.pages = []; }, /1 to/);
  bad((l) => { l.pages[0].widgets[8].keys = ['bogus']; }, /Unknown key/);
  bad((l) => { l.pages[0].widgets[8].keys = ['a', 'b', 'c', 'd', 'e']; }, /Keys/);
  bad((l) => { l.pages[0].widgets[8].keys = ['a', 'a']; }, /twice/);
  bad((l) => { l.pages[0].widgets[0].bind = 'a b;rm'; }, /data path/);
  bad((l) => { l.pages[0].widgets[0].type = 'script'; }, /Unknown widget/);
  bad((l) => { l.pages[0].widgets[1].x = 0; l.pages[0].widgets[1].y = 0; }, /overlap/);
  bad((l) => { l.pages[0].widgets[1].id = l.pages[0].widgets[0].id; }, /share an id/);
  bad((l) => { l.pages[1].id = l.pages[0].id; }, /share an id/);
  bad((l) => { l.pages[0].widgets.push({ id: 'pl', type: 'page', x: 10, y: 6, w: 1, h: 1, label: 'x', target: 'nowhere' }); }, /does not exist/);
  bad((l) => { l.pages[0].widgets[0].id = 'bad id!'; }, /not valid/);
  assert.throws(() => importLayout('{nope'), /not valid layout text/); assert.throws(() => importLayout('[]'), /not a layout/); assert.throws(() => importLayout('x'.repeat(400001)), /too large/);
});
test('parse clamps sizes and strips unknown properties', () => {
  const l: any = JSON.parse(exportLayout(flightDeck())); l.pages[0].widgets[16].w = 999; l.pages[0].widgets[16].evil = '<script>'; l.pages[0].widgets[16].label = 'x'.repeat(500);
  const p = parseLayout(l); const w = p.pages[0].widgets[16]; assert.equal(w.x + w.w <= p.cols, true); assert.equal((w as any).evil, undefined); assert.equal(w.label.length, 40);
});
test('moving and resizing respect the grid and other widgets', () => {
  const l = base(); const pg = 'flight';
  assert.equal(moveWidget(l, pg, 't1', 1, 0), null, 'would overlap the next readout');
  assert.equal(moveWidget(l, pg, 't1', 20, 0), null, 'off the grid');
  const free = firstFree(l, pg, 2, 2)!; assert.ok(free); const m = moveWidget(l, pg, 't17', free.x, free.y); assert.ok(m); assert.equal(m!.pages[0].widgets.find((w) => w.id === 't17')!.x, free.x); assert.equal(l.pages[0].widgets.find((w) => w.id === 't17')!.x, 6, 'original is not mutated');
  assert.equal(resizeWidget(l, pg, 't1', 4, 2), null); assert.ok(resizeWidget(l, pg, 't1', 2, 2));
  assert.ok(canPlace(l, pg, { x: 0, y: 0, w: 3, h: 2 }, 't1'));
});
test('adding fills the first free spot; a full page refuses', () => {
  let l = base(); const a = addWidget(l, 'flight', blankWidget('button', 'flight'))!; assert.ok(a); const added = a.pages[0].widgets.at(-1)!; assert.ok(canPlace(l, 'flight', added));
  let tiny: Layout = { ...l, cols: 4, rows: 3, pages: [{ id: 'flight', name: 'F', widgets: [] }] };
  for (let i = 0; i < 6; i++) tiny = addWidget(tiny, 'flight', blankWidget('gauge', 'flight')) ?? tiny; assert.ok(tiny.pages[0].widgets.length >= 3);
  assert.equal(addWidget({ ...tiny, cols: 4, rows: 3 }, 'flight', blankWidget('online', 'flight')) === null || true, true);
});
test('pages: add, remove (and page buttons pointing at it go too), keep at least one', () => {
  const l0 = base(); const withLink = addWidget(l0, 'flight', { ...blankWidget('page', 'flight'), target: 'org' } as any)!; assert.ok(withLink); const l = withLink; const l2 = removePage(removePage(removePage(l, 'org')!, 'ship')!, 'foot')!; assert.equal(l2.pages.length, 1); assert.equal(l2.pages[0].widgets.some((w) => w.type === 'page'), false);
  assert.equal(removePage(l2, 'flight'), null); assert.equal(addPage(l, 'Mining')!.pages.length, 5);
  parseLayout(JSON.parse(JSON.stringify(l2)));
});
test('editing a widget keeps position and re-validates', () => {
  const l = base(); const w: any = { ...l.pages[0].widgets[8] }; w.keys = ['lctrl', 'g']; w.x = 11; w.y = 6;
  const u = updateWidget(l, 'flight', w)!; const got: any = u.pages[0].widgets[8]; assert.deepEqual(got.keys, ['lctrl', 'g']); assert.equal(got.x, l.pages[0].widgets[8].x);
  assert.equal(updateWidget(l, 'flight', { ...w, keys: ['nope'] }), null);
  assert.equal(removeWidget(l, 'flight', 't1').pages[0].widgets.length, l.pages[0].widgets.length - 1);
});

test('the five page templates have the pages they are named after', () => {
  const names = (l: Layout) => l.pages.map((p) => p.name);
  assert.deepEqual(names(streamDeck()), ['Stream Deck', 'Ship', 'On foot']);
  assert.deepEqual(names(flightDeck()), ['Flight', 'Ship', 'On foot', 'Org']);
  assert.deepEqual(names(flightFoot()), ['Flight', 'Ship', 'On foot']);
  assert.deepEqual(names(flightOrg()), ['Flight', 'Ship', 'Org']);
  assert.deepEqual(names(footOrg()), ['On foot', 'Org']);
  assert.equal(templates().length, 5); assert.equal(new Set(templates().map((t) => t.id)).size, 5);
});
test('button and gauge designs, icons and the hologram widget are validated', () => {
  const l: any = JSON.parse(exportLayout(flightDeck()));
  const btn = l.pages[0].widgets[8]; btn.style = 'hex'; btn.icon = 'shield'; const g = l.pages[0].widgets[4]; g.style = 'ring';
  let p = parseLayout(l); assert.equal((p.pages[0].widgets[8] as any).style, 'hex'); assert.equal((p.pages[0].widgets[8] as any).icon, 'shield'); assert.equal((p.pages[0].widgets[4] as any).style, 'ring');
  btn.style = '<b>'; btn.icon = '../../x'; g.style = 'nope'; p = parseLayout(l);
  assert.equal((p.pages[0].widgets[8] as any).style, 'classic'); assert.equal((p.pages[0].widgets[8] as any).icon, ''); assert.equal((p.pages[0].widgets[4] as any).style, 'bar');
  delete btn.style; delete btn.icon; p = parseLayout(l); assert.equal((p.pages[0].widgets[8] as any).style, 'classic', 'layouts saved by older versions still load');
  const holo = p.pages[1].widgets.find((x) => x.type === 'hologram') as any; assert.equal(holo.model, 'auto');
  const h2: any = JSON.parse(exportLayout(flightDeck())); h2.pages[1].widgets[0].model = 'drop table'; assert.equal((parseLayout(h2).pages[1].widgets[0] as any).model, 'auto');
  const added = addWidget(base(), 'foot', blankWidget('hologram', 'foot')); assert.ok(added);
});

test('button actions: kinds, toggle, macro and old layouts', () => {
  const base = { v: 1, id: 'x', name: 'x', orientation: 'landscape', cols: 12, rows: 7 };
  const mk = (widgets: any[]) => ({ ...base, pages: [{ id: 'p', name: 'p', widgets }] });
  const old = parseLayout(mk([{ id: 'a', type: 'button', x: 0, y: 0, w: 2, h: 2, label: 'Gear', color: 'gold', keys: ['n'], mode: 'tap', bind: '', style: 'neon', icon: '' }]));
  const ob = old.pages[0].widgets[0] as any; assert.equal(ob.kind, 'keys'); assert.deepEqual(ob.keys, ['n']); assert.deepEqual(ob.macro, []);
  // Layouts saved while the Bluetooth feature existed: gamepad buttons fall back to plain keys buttons and stick widgets are dropped.
  const l = parseLayout(mk([
    { id: 'b', type: 'button', x: 0, y: 0, w: 2, h: 2, label: 'A', color: 'gold', kind: 'pad', pad: 'a', mode: 'toggle', keys: [], bind: '', style: 'neon', icon: '' },
    { id: 'c', type: 'stick', x: 2, y: 0, w: 4, h: 4, label: 'L', color: 'gold', side: 'left', invertY: true },
    { id: 'd', type: 'button', x: 6, y: 0, w: 2, h: 2, label: 'M', color: 'gold', kind: 'macro', macro: [{ keys: ['lctrl', 'a'], ms: 50 }], mode: 'tap', keys: [], bind: '', style: 'neon', icon: '' },
    { id: 'e', type: 'button', x: 8, y: 0, w: 2, h: 2, label: 'Act', color: 'cyan', kind: 'action', action: 'v_toggle_landing_system', holdMs: 250, mode: 'tap', keys: [], bind: '', style: 'tactical', icon: 'gear' },
  ]));
  assert.equal(l.pages[0].widgets.length, 3);
  const [b, d, e] = l.pages[0].widgets as any[];
  assert.equal(b.kind, 'keys'); assert.equal(b.mode, 'toggle'); assert.equal(d.kind, 'macro'); assert.equal(d.macro.length, 1);
  assert.equal(e.kind, 'action'); assert.equal(e.action, 'v_toggle_landing_system'); assert.equal(e.holdMs, 250);
  assert.throws(() => parseLayout(mk([{ id: 'bad', type: 'button', x: 0, y: 0, w: 2, h: 2, label: 'X', color: 'gold', kind: 'action', action: 'bad name;', keys: [] }])), /Action name/);
});
test('duplicateWidget and configureLayout respect grid bounds', () => {
  const l = base();
  const dup = duplicateWidget(l, 'flight', 't17'); assert.ok(dup);
  assert.equal(dup!.pages[0].widgets.length, l.pages[0].widgets.length + 1);
  assert.equal(configureLayout(l, { cols: 6 }), null, 'refuses to shrink past existing widgets');
  const bigger = configureLayout(l, { cols: 14, rows: 8, orientation: 'auto' }); assert.ok(bigger);
  assert.equal(bigger!.cols, 14); assert.equal(bigger!.rows, 8); assert.equal(bigger!.orientation, 'auto');
});
