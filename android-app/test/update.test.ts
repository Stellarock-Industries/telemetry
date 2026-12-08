import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, parseVersion, pickRelease, parseSha, checkForUpdate, checksumMatches, dueForCheck, notesLine, repoOk } from '../src/core/update';

const R = 'org/repo', dl = (tag: string, n: string) => `https://github.com/${R}/releases/download/${tag}/${n}`;
const rel = (tag: string, extra: any = {}) => ({ tag_name: tag, html_url: `https://github.com/${R}/releases/tag/${tag}`, published_at: '2026-12-01T10:00:00Z', body: "## What's Changed\n* New hologram by @bob in https://github.com/org/repo/pull/3\n**Full Changelog**: x",
  assets: [{ name: `A-${tag}.apk`, size: 63_000_000, browser_download_url: dl(tag, `A-${tag}.apk`), digest: 'sha256:' + 'ab'.repeat(32) }], ...extra });

test('versions compare numerically, not as text', () => {
  assert.equal(compareVersions('1.1.0.12', '1.1.0.9'), 1); assert.equal(compareVersions('1.1.0.9', '1.1.0.12'), -1);
  assert.equal(compareVersions('v1.2', '1.2.0.0'), 0); assert.ok(Number.isNaN(compareVersions('abc', '1.0')));
  assert.equal(parseVersion('1.2.3.4.5'), null); assert.equal(parseVersion('1; rm'), null);
});
test('picks the newest published android release and ignores everything else', () => {
  const list = [rel('v1.0.9', { assets: [] }), rel('android-1.1.0.9'), rel('android-1.1.0.12'), rel('android-1.1.0.99', { draft: true }), rel('android-1.1.0.98', { prerelease: true }),
    rel('android-1.1.0.50', { assets: [{ name: 'x.apk', browser_download_url: 'https://evil.example/x.apk' }] }), rel('android-1.1.0.60', { assets: [] })];
  const p = pickRelease(list, R)!; assert.equal(p.version, '1.1.0.12'); assert.equal(p.sha256, 'ab'.repeat(32)); assert.equal(p.notes, 'New hologram'); assert.equal(p.published, '2026-12-01');
  assert.equal(pickRelease([], R), null); assert.equal(pickRelease('nope' as any, R), null);
});
test('checksum file parsing and matching', () => {
  const h = 'cd'.repeat(32); assert.equal(parseSha(`${h}  A.apk\n`), h); assert.equal(parseSha('nothing here'), '');
  assert.ok(checksumMatches(h, h.toUpperCase())); assert.ok(!checksumMatches(h, 'ef'.repeat(32))); assert.ok(!checksumMatches('', ''));
});
test('check: update available / current / errors', async () => {
  const mk = (status: number, body: any): any => async () => ({ ok: status < 400, status, json: async () => body, text: async () => '' });
  let r = await checkForUpdate(R, '1.1.0.5', mk(200, [rel('android-1.1.0.12')])); assert.equal(r.kind, 'available');
  r = await checkForUpdate(R, '1.1.0.12', mk(200, [rel('android-1.1.0.12')])); assert.equal(r.kind, 'current');
  r = await checkForUpdate(R, '1.1.0.13', mk(200, [rel('android-1.1.0.12')])); assert.equal(r.kind, 'current');
  r = await checkForUpdate(R, '1.1.0', mk(403, {})); assert.equal(r.kind, 'error'); assert.match((r as any).message, /limiting/);
  r = await checkForUpdate(R, '1.1.0', mk(200, [rel('v2.0.0')])); assert.equal(r.kind, 'error');
  r = await checkForUpdate('', '1.1.0', mk(200, [])); assert.equal(r.kind, 'error');
  r = await checkForUpdate(R, '1.1.0', (async () => { throw new Error('offline'); }) as any); assert.equal(r.kind, 'error');
});
test('falls back to the .sha256 file when GitHub gives no digest', async () => {
  const a = rel('android-1.1.0.12'); delete (a.assets[0] as any).digest; a.assets.push({ name: 'A.apk.sha256', browser_download_url: dl('android-1.1.0.12', 'A.apk.sha256') } as any);
  const f: any = async (u: string) => u.endsWith('.sha256') ? { ok: true, status: 200, json: async () => null, text: async () => 'ee'.repeat(32) + '  A.apk\n' } : { ok: true, status: 200, json: async () => [a], text: async () => '' };
  const r: any = await checkForUpdate(R, '1.0.0', f); assert.equal(r.info.sha256, 'ee'.repeat(32));
});
test('misc helpers', () => {
  assert.ok(dueForCheck(0, 1000)); assert.ok(!dueForCheck(1000, 2000)); assert.ok(dueForCheck(1000, 1000 + 7 * 3600_000)); assert.ok(dueForCheck(5000, 1000));
  assert.equal(notesLine('# x\n\n- Fix a thing by @a in https://x/y'), 'Fix a thing'); assert.ok(repoOk('a/b')); assert.ok(!repoOk('a/../b')); assert.ok(!repoOk(''));
});
