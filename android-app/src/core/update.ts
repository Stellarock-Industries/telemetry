// App update logic with no React/Expo imports so it can be unit tested. Android releases are GitHub releases tagged
// android-<version> (e.g. android-1.1.0.57) that carry an .apk and a <name>.apk.sha256 file next to it.

export interface UpdateInfo { version: string; apkUrl: string; apkName: string; size: number; sha256: string; shaUrl: string; pageUrl: string; notes: string; published: string }
export type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any>; text(): Promise<string> }>;

const VERSION_RE = /^\d{1,4}(\.\d{1,5}){0,3}$/;
export const repoOk = (r: string) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,38}\/(?![.]{1,2}$)[A-Za-z0-9_.-]{1,100}$/.test(r);

/** "1.1.0.12" -> [1,1,0,12]; null when it is not a plain dotted number. */
export function parseVersion(v: string): number[] | null { const s = String(v).trim().replace(/^v/i, ''); return VERSION_RE.test(s) ? s.split('.').map(Number) : null; }
/** <0 when a is older than b, 0 when equal, >0 when newer. Missing parts count as 0. Unparseable versions compare as "unknown" (NaN). */
export function compareVersions(a: string, b: string): number {
  const x = parseVersion(a), y = parseVersion(b); if (!x || !y) return NaN;
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d < 0 ? -1 : 1; }
  return 0;
}

/** First meaningful line of auto-generated release notes. */
export function notesLine(body: string): string {
  for (const raw of String(body || '').split(/\r?\n/)) {
    const l = raw.trim(); if (!l || l.startsWith('#') || /full changelog|new contributors/i.test(l)) continue;
    const t = l.replace(/^[*-]\s*/, '').replace(/\s+by @\S+ in \S+$/, '').trim(); if (t) return t.slice(0, 200);
  }
  return '';
}

/** Newest published Android release in a GitHub release list. Drafts, pre-releases, PC releases, releases without an .apk and
 *  APKs hosted anywhere but this repository's own release downloads are ignored. */
export function pickRelease(list: unknown, repo: string): UpdateInfo | null {
  if (!Array.isArray(list)) return null;
  let best: UpdateInfo | null = null; const prefix = 'https://github.com/' + repo + '/releases/download/';
  for (const r of list) {
    if (!r || typeof r !== 'object' || r.draft || r.prerelease) continue;
    const m = /^android-v?(\d{1,4}(?:\.\d{1,5}){0,3})$/i.exec(String(r.tag_name || '')); if (!m) continue;
    const assets: any[] = Array.isArray(r.assets) ? r.assets : [];
    const apk = assets.find((a) => /\.apk$/i.test(String(a?.name || '')) && String(a?.browser_download_url || '').startsWith(prefix));
    if (!apk) continue;
    const dig = /^sha256:([a-f0-9]{64})$/i.exec(String(apk.digest || ''));
    const sumAsset = assets.find((a) => /\.sha256$/i.test(String(a?.name || '')) && String(a?.browser_download_url || '').startsWith(prefix));
    const info: UpdateInfo = { version: m[1], apkUrl: String(apk.browser_download_url), apkName: String(apk.name), size: Number(apk.size) || 0, sha256: dig ? dig[1].toLowerCase() : '',
      shaUrl: sumAsset ? String(sumAsset.browser_download_url) : '', pageUrl: String(r.html_url || '').startsWith('https://github.com/') ? String(r.html_url) : 'https://github.com/' + repo + '/releases',
      notes: notesLine(String(r.body || '')), published: String(r.published_at || '').slice(0, 10) };
    if (!best || compareVersions(info.version, best.version) > 0) best = info;
  }
  return best;
}

/** The first 64-hex-digit value in a "<hash>  <file>" checksum file. */
export function parseSha(text: string): string { const m = /\b([a-f0-9]{64})\b/i.exec(String(text || '').slice(0, 2000)); return m ? m[1].toLowerCase() : ''; }

export type CheckResult = { kind: 'current'; latest: string } | { kind: 'available'; info: UpdateInfo } | { kind: 'error'; message: string };

/** Asks GitHub for the newest Android release and compares it with the installed version. */
export async function checkForUpdate(repo: string, installed: string, f: FetchLike): Promise<CheckResult> {
  if (!repoOk(repo)) return { kind: 'error', message: 'Updates are not set up in this build.' };
  let list: unknown;
  try {
    const r = await f('https://api.github.com/repos/' + repo + '/releases?per_page=30', { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' } });
    if (!r.ok) return { kind: 'error', message: r.status === 403 ? 'GitHub is limiting requests right now. Try again in a few minutes.' : 'GitHub answered ' + r.status + '.' };
    list = await r.json();
  } catch { return { kind: 'error', message: 'Could not reach GitHub. Check your connection.' }; }
  const info = pickRelease(list, repo);
  if (!info) return { kind: 'error', message: 'No Android release has been published yet.' };
  if (!info.sha256 && info.shaUrl) { try { const r = await f(info.shaUrl); if (r.ok) info.sha256 = parseSha(await r.text()); } catch { /* handled below */ } }
  const c = compareVersions(info.version, installed);
  if (Number.isNaN(c)) return { kind: 'error', message: 'Could not compare versions (installed ' + installed + ', latest ' + info.version + ').' };
  return c > 0 ? { kind: 'available', info } : { kind: 'current', latest: info.version };
}

/** Accept the downloaded file only if its SHA-256 matches the one published with the release. */
export function checksumMatches(expected: string, actual: string): boolean { return /^[a-f0-9]{64}$/.test(expected) && expected === actual.toLowerCase(); }

/** Check at most every `hours` hours. */
export function dueForCheck(lastMs: number, nowMs: number, hours = 6): boolean { return !lastMs || nowMs - lastMs > hours * 3600_000 || nowMs < lastMs; }
