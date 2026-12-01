'use strict';
const https = require('https');
const { valid } = require('./version');

const REPO_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}\/(?![.]{1,2}$)[A-Za-z0-9_.-]{1,100}$/;   // GitHub names: no leading dot/dash, never "." or ".."
/** "owner/name" from a repository setting or URL ("https://github.com/owner/name(.git)"), or '' when it is not one. */
function parseRepo(v) {
  if (!v) return '';
  if (typeof v === 'object') v = v.url || '';
  const m = String(v).trim().match(/^(?:git\+)?(?:https:\/\/github\.com\/)?([A-Za-z0-9_.-]{1,39})\/([A-Za-z0-9_.-]{1,100}?)(?:\.git)?\/?$/);
  const r = m ? m[1] + '/' + m[2] : '';
  return REPO_RE.test(r) ? r : '';
}

/**
 * Asks the GitHub API for the newest published release of a public repository.
 * Resolves { version, url, notes, sha256: { installer, portable } } or { notModified: true } (ETag hit). Rejects on any failure.
 * Only api.github.com is ever contacted, over HTTPS.
 */
function latestRelease(repo, { etag = '', timeout = 10000, get = https.get } = {}) {
  return new Promise((resolve, reject) => {
    if (!REPO_RE.test(repo || '')) return reject(new Error('No GitHub repository set'));
    const headers = { 'User-Agent': 'StellarockTelemetry', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
    if (etag) headers['If-None-Match'] = etag;
    const req = get({ protocol: 'https:', hostname: 'api.github.com', path: `/repos/${repo}/releases/latest`, headers, timeout }, (res) => {
      if (res.statusCode === 304) { res.resume(); return resolve({ notModified: true, etag }); }
      if (res.statusCode === 404) { res.resume(); return reject(new Error('No release published yet')); }
      if (res.statusCode === 403 || res.statusCode === 429) { res.resume(); return reject(new Error('GitHub rate limit reached, will retry')); }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error(`GitHub answered HTTP ${res.statusCode}`)); }
      let body = ''; res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(new Error('GitHub reply too large')); });
      res.on('end', () => {
        try {
          const j = JSON.parse(body); const version = String(j.tag_name || '').replace(/^v/i, '');
          if (!valid(version)) return reject(new Error('Latest release tag is not a version number'));
          const sha256 = {};
          for (const a of Array.isArray(j.assets) ? j.assets : []) {
            const m = /^sha256:([a-f0-9]{64})$/i.exec(String(a.digest || '')); if (!m) continue;
            if (/setup.*\.exe$/i.test(a.name)) sha256.installer = m[1].toLowerCase(); else if (/portable.*\.exe$/i.test(a.name)) sha256.portable = m[1].toLowerCase();
          }
          const url = /^https:\/\/github\.com\//.test(String(j.html_url || '')) ? j.html_url : `https://github.com/${repo}/releases/latest`;
          resolve({ version, url, notes: String(j.body || '').split('\n')[0].slice(0, 200), sha256, etag: res.headers.etag || '' });
        } catch (e) { reject(new Error('Unreadable reply from GitHub')); }
      });
    });
    req.on('timeout', () => req.destroy(new Error('GitHub did not answer in time')));
    req.on('error', reject);
  });
}
module.exports = { latestRelease, parseRepo };
