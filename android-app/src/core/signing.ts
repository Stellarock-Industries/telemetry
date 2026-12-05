// Request signing for the website's device API. Must match tel_sign() in the site's src/telemetry.php
// and sign() in the PC app (checked against a PHP-generated value in test/signing.test.ts).
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

export function sign(secret: string, method: string, path: string, ts: string, nonce: string, body: string): string {
  const bodyHash = bytesToHex(sha256(utf8ToBytes(body)));
  const msg = ['SCT1', method.toUpperCase(), path, ts, nonce, bodyHash].join('\n');
  return bytesToHex(hmac(sha256, utf8ToBytes(secret), utf8ToBytes(msg)));
}

/** Token shown once on the website: sctd1.<deviceId>.<48 hex secret> */
export function parseToken(token: string): { deviceId: string; secret: string } | null {
  const m = /^sctd1\.(\d{1,12})\.([a-f0-9]{48})$/.exec(String(token || '').trim());
  return m ? { deviceId: m[1], secret: m[2] } : null;
}

/** HTTPS only. Plain http is accepted only for a local development site. */
export function normalizeSiteUrl(input: string): string | null {
  const m = /^(https?):\/\/([^\s/?#@]+)(?:[/?#].*)?$/i.exec(String(input || '').trim());
  if (!m) return null;
  const scheme = m[1].toLowerCase(), host = m[2].toLowerCase();
  const hostname = host.replace(/:\d+$/, '');
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  if (scheme !== 'https' && !(scheme === 'http' && local)) return null;
  if (!/^(\[[0-9a-f:]+\]|[a-z0-9.-]+)(:\d{1,5})?$/.test(host)) return null;
  return `${scheme}://${host}`;
}

export type Rand = (bytes: number) => Uint8Array;
export function newNonce(rand: Rand): string {
  const b = rand(18); let s = '';
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  for (let i = 0; i < b.length; i++) s += A[b[i] & 63];
  return s;   // 18 chars, within the server's 16 to 64 [A-Za-z0-9_-]
}
