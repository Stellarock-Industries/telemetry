import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sign, parseToken, normalizeSiteUrl, newNonce } from '../src/core/signing';

test('signature equals the value the website (PHP tel_sign) produces', () => {
  const secret = '0123456789abcdef0123456789abcdef0123456789abcdef';
  assert.equal(sign(secret, 'post', '/api/telemetry/', '1700000000', 'abcdefghijklmnop12', '{"type":"my_state","app_version":"1.0.0"}'),
    '5230badce31a2e25257c7b1a293444dc400791a1fbe6fd45fc5e83d17d8d6c0e');
});
test('token parsing', () => {
  assert.deepEqual(parseToken('sctd1.12.' + 'a'.repeat(48)), { deviceId: '12', secret: 'a'.repeat(48) });
  for (const bad of ['', 'x', 'sctd1.1.short', 'sctd2.1.' + 'a'.repeat(48), 'sctd1.1.' + 'G'.repeat(48)]) assert.equal(parseToken(bad), null);
});
test('site url must be https (http only for localhost)', () => {
  assert.equal(normalizeSiteUrl('https://example.org/'), 'https://example.org');
  assert.equal(normalizeSiteUrl('https://Example.org:8443/x?y'), 'https://example.org:8443');
  assert.equal(normalizeSiteUrl('http://example.org'), null);
  assert.equal(normalizeSiteUrl('http://127.0.0.1:8300'), 'http://127.0.0.1:8300');
  for (const bad of ['https://user:pw@example.org', 'ftp://x', 'javascript:alert(1)', 'https://', 'https://exa mple.org', '']) assert.equal(normalizeSiteUrl(bad), null, bad);
});
test('nonces fit the server rule', () => {
  const n = newNonce((k) => Uint8Array.from({ length: k }, (_, i) => i * 7));
  assert.match(n, /^[A-Za-z0-9_-]{16,64}$/);
});
