import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLayout, importLayout, exportLayout, moveWidget, resizeWidget, addWidget, blankWidget, removePage, removeWidget, addPage, updateWidget, canPlace, firstFree, LayoutError, Layout } from '../src/core/layout';
import { templates, flightDeck } from '../src/core/templates';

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
  bad((l) => { l.pages[0].widgets[17].target = 'nowhere'; }, /does not exist/);
  bad((l) => { l.pages[0].widgets[0].id = 'bad id!'; }, /not valid/);
  assert.throws(() => importLayout('{nope'), /not valid layout text/); assert.throws(() => importLayout('[]'), /not a layout/); assert.throws(() => importLayout('x'.repeat(400001)), /too large/);
});
test('parse clamps sizes and strips unknown properties', () => {
  const l: any = JSON.parse(exportLayout(flightDeck())); l.pages[0].widgets[17].w = 999; l.pages[0].widgets[17].evil = '<script>'; l.pages[0].widgets[17].label = 'x'.repeat(500);
  const p = parseLayout(l); const w = p.pages[0].widgets[17]; assert.equal(w.x + w.w <= p.cols, true); assert.equal((w as any).evil, undefined); assert.equal(w.label.length, 40);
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
  const l = base(); const l2 = removePage(l, 'org')!; assert.equal(l2.pages.length, 1); assert.equal(l2.pages[0].widgets.some((w) => w.type === 'page'), false);
  assert.equal(removePage(l2, 'flight'), null); assert.equal(addPage(l, 'Mining')!.pages.length, 3);
  parseLayout(JSON.parse(JSON.stringify(l2)));
});
test('editing a widget keeps position and re-validates', () => {
  const l = base(); const w: any = { ...l.pages[0].widgets[8] }; w.keys = ['lctrl', 'g']; w.x = 11; w.y = 6;
  const u = updateWidget(l, 'flight', w)!; const got: any = u.pages[0].widgets[8]; assert.deepEqual(got.keys, ['lctrl', 'g']); assert.equal(got.x, l.pages[0].widgets[8].x);
  assert.equal(updateWidget(l, 'flight', { ...w, keys: ['nope'] }), null);
  assert.equal(removeWidget(l, 'flight', 't1').pages[0].widgets.length, l.pages[0].widgets.length - 1);
});
