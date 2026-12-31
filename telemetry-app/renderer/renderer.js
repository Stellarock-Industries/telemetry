'use strict';
// All DOM is built with textContent / createElement - data from the game is never parsed as HTML.
const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };
const num = (v, d = 1) => (typeof v === 'number' ? (Math.round(v * 10 ** d) / 10 ** d).toLocaleString() : String(v));
const label = (k) => String(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const PREF_LABELS = { share_online: 'Show me online', share_ship: 'Ship I am flying', share_crew: 'Seat / crew role', share_vitals: 'Vitals & environment', share_flight: 'Flight data & weapons', share_uec: 'aUEC balance', share_location: 'Location (system, planet, station)', auto_med_alert: 'Auto medical alert (off by default)' };
let prefs = null, prefsDirty = false, lastPrefsJson = '', onlineOnlyMode = false, lastGame = { game: 'waiting' };

let orgTimer = null, hasOrgAccess = true, activeMainTab = 'live', activeOrgSub = 'roster', lastPlayerObj = null, lastDashPayload = null, currentSettings = null, authManualOpen = false;
const VIEW_TITLES = { live: 'LIVE TELEMETRY', dash: 'DASHBOARD', starmap: 'FLEET ATLAS', org: 'ORG OPERATIONS', controls: 'CONTROLS', raw: 'RAW TELEMETRY', events: 'EVENTS', setup: 'SETUP' };

function startOrgPolling() {
  clearInterval(orgTimer);
  orgTimer = null;
  if (!hasOrgAccess) return;
  loadOrg();
  orgTimer = setInterval(() => { if (!document.hidden) loadOrg(); }, 5000);
}

function switchMainTab(tabId) {
  activeMainTab = tabId;
  document.querySelectorAll('.rail .tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tabId));
  ['live', 'dash', 'starmap', 'controls', 'org', 'raw', 'events', 'setup'].forEach((id) => { if ($(id)) $(id).hidden = tabId !== id; });
  if ($('view-title')) $('view-title').textContent = VIEW_TITLES[tabId] || tabId.toUpperCase();
  if ($('dash-custom')) $('dash-custom').hidden = tabId !== 'dash';
  rawOpenTab(tabId === 'raw');
  if (window.StarmapUI) {
    try { window.StarmapUI.setOpen(tabId === 'starmap'); } catch { /* */ }
  }
  if (tabId === 'controls') ctlOpen();
  if (tabId === 'org') {
    activateOrgSub(activeOrgSub);
  } else {
    chatOpen = false;
    if (window.VoiceTab && window.VoiceTab.setOpen) window.VoiceTab.setOpen(false);
    if (tabId === 'dash' || tabId === 'live' || tabId === 'starmap') {
      if (tabId === 'live' && lastDashPayload && window.FlightUI) {
        try { window.FlightUI.render($('flight-root'), { ...lastDashPayload, orgRoster: orgLast }); } catch { /* */ }
      }
      if (tabId === 'dash' && window.DashUI && window.DashUI.render) {
        try {
          if (lastDashPayload) window.DashUI.render({ ...lastDashPayload, orgRoster: orgLast, hasOrgAccess });
          else window.DashUI.render();
        } catch { /* */ }
      }
      if (tabId === 'starmap' && lastDashPayload && window.StarmapUI) {
        try { window.StarmapUI.update({ player: lastDashPayload.player, connected: lastDashPayload.connected, orgRoster: orgLast, hasOrgAccess }); } catch { /* */ }
      }
      startOrgPolling();
    } else {
      clearInterval(orgTimer); orgTimer = null;
    }
  }
}

function activateOrgSub(subId) {
  activeOrgSub = subId;
  document.querySelectorAll('.org-subtabs .subtab').forEach((x) => x.classList.toggle('active', x.dataset.subtab === subId));
  ['roster', 'teams', 'chat', 'voice', 'med'].forEach((id) => {
    const sec = $('sub-' + id);
    if (sec) sec.hidden = id !== subId;
  });
  clearInterval(orgTimer); orgTimer = null;
  chatOpen = (activeMainTab === 'org' && subId === 'chat' && hasOrgAccess);
  if (chatOpen) { chatSeen = {}; chatLast = 0; $('chat-log').textContent = ''; chatLoad(true); }
  if (activeMainTab === 'org' && subId === 'med') medLoad();
  if (activeMainTab === 'org' && subId === 'roster' && hasOrgAccess) startOrgPolling();
  if (activeMainTab === 'org' && subId === 'teams' && hasOrgAccess) { loadOrg().then(renderTeams); loadTeams(); }
  if (window.VoiceTab && window.VoiceTab.setOpen) window.VoiceTab.setOpen(activeMainTab === 'org' && subId === 'voice' && hasOrgAccess);
}

document.querySelectorAll('.rail .tab').forEach((b) => b.addEventListener('click', () => switchMainTab(b.dataset.tab)));
document.querySelectorAll('.org-subtabs .subtab').forEach((b) => b.addEventListener('click', () => activateOrgSub(b.dataset.subtab)));
window.OrgNav = {
  openVoice: () => { switchMainTab('org'); activateOrgSub('voice'); },
  getRosterMembers: () => (orgLast && orgLast.members) || [],
};

const DIV_PALETTE = ['#00e5a8', '#4da6ff', '#e2a43b', '#a78bfa', '#f472b6', '#34d399', '#fb923c', '#38bdf8'];
function colorForDiv(name, explicit) {
  if (/^#[0-9a-f]{6}$/i.test(String(explicit || ''))) return explicit;
  let h = 0; const s = String(name || 'div');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return DIV_PALETTE[h % DIV_PALETTE.length];
}
function colorizeChips(ch) {
  if (!ch) return;
  const teamDiv = {};
  ((orgLast && orgLast.teams) || []).forEach((pt) => { if (pt && pt.name && pt.division) teamDiv[pt.name] = pt.division; });
  ch.querySelectorAll('.tel-chip').forEach((chip) => {
    const name = chip.textContent || '';
    const divName = chip.classList.contains('div') ? name : (teamDiv[name] || '');
    if (divName) { chip.classList.add('colored'); chip.style.setProperty('--div-c', colorForDiv(divName)); }
  });
}

// ---- Org tab: who is online, as each member allows (locked out without org.access) ----
const T = window.TelUI;
const initials = (n) => String(n || '?').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
function orgPinIcon() {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico org-pin'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', 'M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10zM12 8.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z');
  s.appendChild(p); return s;
}
function memberLocation(v) {
  const loc = (v && (v.location || (v.crew && v.crew.location))) || '';
  const jur = (v && (v.jurisdiction || (v.crew && v.crew.jurisdiction))) || '';
  const arm = v && typeof v.armistice === 'boolean' ? v.armistice : (v && v.crew && typeof v.crew.armistice === 'boolean' ? v.crew.armistice : null);
  const raw = typeof loc === 'string' ? loc.trim() : '';
  const parts = raw ? raw.split(/\s*[›>\/]\s*/).filter(Boolean) : [];
  const system = (v && v.system) || parts[0] || '';
  const planet = (v && v.planet) || parts[1] || '';
  const sublocation = (v && v.sublocation) || (parts.length > 2 ? parts.slice(2).join(' › ') : (parts.length === 1 ? parts[0] : ''));
  return { loc: raw, system, planet, sublocation, jur: typeof jur === 'string' ? jur.trim() : '', arm };
}
function memberCard(m, mine, onlineOnly) {
  const v = m.view || {}, c = el('div', 'card member org-mcard' + (m.key && m.key === mine ? ' with-me' : ''));
  const head = el('div', 'mhead'); head.appendChild(el('span', 'avatar org-avatar live', initials(m.name)));
  const t = el('div', 'mtitle'), n = el('div', 'mname'); n.appendChild(el('span', 'dot')); n.appendChild(document.createTextNode(m.name + (m.me ? ' (you)' : '')));
  t.appendChild(n);
  const meta = el('div', 'org-mmeta');
  if (m.rank) meta.appendChild(T.rank(m.rank, m.rank_color));
  const ch = T.chips(m); if (ch) { colorizeChips(ch); meta.appendChild(ch); }
  if (meta.childNodes.length) t.appendChild(meta);
  head.appendChild(t);
  if (m.me) head.appendChild(el('span', 'org-you', 'YOU'));
  c.appendChild(head);
  if (onlineOnly || onlineOnlyMode) return c;
  if (!v.ship && !v.crew && !v.vitals && !v.location && !(v.crew && v.crew.location) && v.uec == null) return c;

  const hp = v.vitals && T.hpBar(v.vitals.health); if (hp) c.appendChild(hp);

  // Location block (compact single-line summary, full path in tooltip)
  const li = memberLocation(v);
  const lbox = el('div', 'org-loc' + (li.loc ? '' : ' org-loc-empty'));
  const lrow = el('div', 'org-loc-row');
  lrow.appendChild(orgPinIcon());
  const locText = li.loc ? [li.system, li.planet, li.sublocation].filter(Boolean).join(' · ') || li.jur || 'Location' : 'Location not shared';
  const locSpan = el('span', 'org-loc-t', locText);
  if (li.loc) locSpan.title = [li.jur, locText].filter(Boolean).join(' — ');
  lrow.appendChild(locSpan);
  if (li.arm !== null) lrow.appendChild(el('span', 'org-arm ' + (li.arm ? 'ok' : 'bad'), li.arm ? 'Armistice' : 'Open'));
  lbox.appendChild(lrow);
  c.appendChild(lbox);

  // Pills (stance, role, ship, uec)
  const crew = v.crew || {}, ship = v.ship ? T.shipInfo(v.ship) : null;
  const sp = ship ? T.pill('ship', 'ship', ship.name, [ship.maker, ship.name, ship.serial ? '#' + ship.serial : '', ship.type].filter(Boolean).join(' · ')) : null;
  const row = T.pillRow([T.stancePill(crew.loco), T.rolePill(crew.seat_role), sp, T.uecPill(v.uec)]);
  if (row) c.appendChild(row);
  else if (!v.ship && !v.crew) c.appendChild(el('div', 'muted-s', 'Ship and seat not shared'));

  if (v.vitals) {
    const vv = v.vitals, fl = v.flight && v.flight.flight;
    const vitRow = el('div', 'org-vit-grid');
    const makeIcon = window.DashUI && window.DashUI.makeVitalIcon;
    const vitCol = (type, n) => {
      if (n == null || !isFinite(n)) return '#56657a';
      if (type === 'health') return n < 30 ? '#ff4d5e' : n < 60 ? '#e2a43b' : '#00e5a8';
      if (type === 'hunger') return n < 30 ? '#ff4d5e' : n < 55 ? '#f59e0b' : '#e2a43b';
      return n < 30 ? '#ff4d5e' : n < 55 ? '#e2a43b' : '#38bdf8';
    };
    const addVit = (type, label, val) => {
      if (typeof val !== 'number' || !isFinite(val)) return;
      const pct = Math.round(val) + '%';
      const box = el('div', 'org-vit-item');
      box.title = label + ': ' + pct;
      if (makeIcon) box.appendChild(makeIcon(type, val, 100, vitCol(type, val)));
      box.appendChild(el('span', 'org-vit-pct', pct));
      vitRow.appendChild(box);
    };
    addVit('health', 'Health', vv.health);
    addVit('oxygen', 'Oxygen', vv.oxygen);
    addVit('hunger', 'Hunger', vv.hunger);
    addVit('thirst', 'Thirst', vv.thirst);
    if (vitRow.children.length) c.appendChild(vitRow);

    const sub = el('div', 'org-subvitals');
    if (typeof vv.heart_rate === 'number' && isFinite(vv.heart_rate)) sub.appendChild(el('span', '', '♥ ' + Math.round(vv.heart_rate) + ' bpm'));
    if (typeof vv.body_temp === 'number' && isFinite(vv.body_temp)) sub.appendChild(el('span', '', T.num(vv.body_temp, 1) + ' °C'));
    if (fl && typeof fl.speed === 'number' && isFinite(fl.speed)) sub.appendChild(el('span', '', T.num(fl.speed, 0) + ' m/s'));
    if (sub.children.length) c.appendChild(sub);
  }
  return c;
}
let orgLast = null;
function fillSel(sel, label, vals) { const cur = sel.value; sel.textContent = ''; const o = el('option', '', label); o.value = ''; sel.appendChild(o); vals.forEach((v) => { const x = el('option', '', v); x.value = v; sel.appendChild(x); }); sel.value = vals.includes(cur) ? cur : ''; }
const orgKeep = (m) => {
  const divOk = !$('orgDiv').value || (m.divisions || [m.division]).includes($('orgDiv').value);
  const teamOk = !$('orgTeam').value || (m.teams || []).includes($('orgTeam').value);
  const q = ($('orgSearch').value || '').trim().toLowerCase();
  if (!divOk || !teamOk) return false;
  if (!q) return true;
  const v = m.view || {}, li = memberLocation(v), sName = v.ship ? (v.ship.name || v.ship.class || '') : '';
  return [m.name, sName, li.loc, li.jur].some((s) => String(s || '').toLowerCase().includes(q));
};
function webCard(m) {
  const c = el('div', 'card member web org-wcard' + (m.me ? ' with-me' : '')), head = el('div', 'mhead'); head.appendChild(el('span', 'avatar org-avatar web', initials(m.name)));
  const t = el('div', 'mtitle'), n = el('div', 'mname'); n.appendChild(el('span', 'pdot site')); n.appendChild(document.createTextNode(m.name + (m.me ? ' (you)' : ''))); t.appendChild(n);
  const meta = el('div', 'org-mmeta');
  if (m.rank) meta.appendChild(T.rank(m.rank, m.rank_color));
  const ch = T.chips(m); if (ch) { colorizeChips(ch); meta.appendChild(ch); }
  if (meta.childNodes.length) t.appendChild(meta);
  head.appendChild(t); c.appendChild(head); return c;
}
function renderOrg(r) {
  const all = r.members || [], webAll = r.web || [], ships = r.ships || [], onlineOnly = !!r.online_only;
  const members = all.filter(orgKeep), web = webAll.filter(orgKeep);
  const myShip = ships.find((s) => s.with_me);
  $('org-kpi-game').textContent = String(all.length);
  $('org-kpi-web').textContent = String(webAll.length);
  $('org-kpi-ships').textContent = String(ships.length);
  $('org-kpi-crew').textContent = myShip ? String(myShip.ids.length) : '–';
  const shipsKpi = $('org-kpi-ships') && $('org-kpi-ships').closest('.org-kpi');
  const crewKpi = $('org-kpi-crew') && $('org-kpi-crew').closest('.org-kpi');
  if (shipsKpi) shipsKpi.hidden = onlineOnly;
  if (crewKpi) crewKpi.hidden = onlineOnly;
  const foot = document.querySelector('#org-body .org-foot');
  if (foot) foot.textContent = onlineOnly ? 'Org telemetry sharing is currently set to In-Game / Online status only.' : 'Members choose what to share in Setup. Location appears when shared and supported by your org website.';
  $('org-updated').textContent = 'Updated ' + new Date().toLocaleTimeString();

  const grid = $('org-grid'); grid.textContent = '';
  members.forEach((m) => grid.appendChild(memberCard(m, r.myKey, onlineOnly)));
  if (!members.length) grid.appendChild(el('div', 'muted', all.length ? 'Nobody matches this filter.' : 'Nobody is in game and sharing right now.'));
  const wg = $('org-web-grid'); wg.textContent = ''; web.forEach((m) => wg.appendChild(webCard(m))); $('org-web').hidden = !web.length;
  const oc = $('orgCount'), total = all.length + webAll.length; oc.hidden = !total; oc.textContent = total;
  const sg = $('org-ship-grid'); sg.textContent = ''; $('org-ships').hidden = !ships.length;
  const byId = {}; all.forEach((m) => { byId[m.id] = m; });
  const autoMin = Number(r.voice_auto_min) || 0;
  ships.forEach((s) => {
    const c = el('div', 'card ship-card org-scard' + (s.with_me ? ' with-me' : '')); const h = el('div', 'mhead');
    h.appendChild(T.shipHead(s.ship));
    const right = el('div', 'org-scard-r');
    right.appendChild(el('span', 'org-crew-cnt', s.ids.length + ' crew'));
    if (s.with_me) right.appendChild(el('span', 'badge', 'Your ship'));
    h.appendChild(right); c.appendChild(h);
    const crew = el('div', 'crew'), crewTip = [];
    s.ids.forEach((id) => {
      const m = byId[id]; if (!m) return;
      const cr = m.view.crew || {}, label = m.name + (m.me ? ' (you)' : '');
      crew.appendChild(T.crewRow(label, cr.seat_role));
      crewTip.push(label + (cr.seat_role ? ' — ' + cr.seat_role : ''));
    });
    if (crewTip.length) c.title = 'Crew inside:\n' + crewTip.join('\n');
    if (crew.children.length) c.appendChild(crew);
    if (s.with_me && autoMin > 0 && s.ids.length >= autoMin && window.VoiceTab) {
      const btn = el('button', 'btn small-btn ship-voice-btn', 'Join ship voice'); btn.type = 'button';
      btn.addEventListener('click', async () => {
        btn.disabled = true; btn.textContent = 'Opening…';
        const name = (s.ship && (s.ship.name || s.ship.class)) || 'Ship crew';
        const resp = await window.sct.voiceAuto(s.key, name);
        if (resp && resp.ok) await window.VoiceTab.openRoom(resp.room);
        else { btn.disabled = false; btn.textContent = 'Join ship voice'; }
      });
      c.appendChild(btn);
    }
    sg.appendChild(c);
  });
}
async function loadOrg() {
  if (!hasOrgAccess) { clearInterval(orgTimer); orgTimer = null; return; }
  const r = await window.sct.roster(), msg = $('org-msg');
  if (!r.ok) { msg.hidden = false; msg.textContent = 'Could not load the org list: ' + r.error + (/https|token/i.test(r.error) ? '. Check Setup.' : ''); return; }
  msg.hidden = true; orgLast = r;
  if (window.DashUI && window.DashUI.setOrgRoster) window.DashUI.setOrgRoster(r, hasOrgAccess);
  if (window.StarmapUI) window.StarmapUI.update({ orgRoster: r, hasOrgAccess });
  fillSel($('orgDiv'), 'All divisions', (r.divisions || []).map((d) => (typeof d === 'string' ? d : d.name))); fillSel($('orgTeam'), 'All teams', (r.teams || []).map((t) => (typeof t === 'string' ? t : t.name)));
  $('org-filters').hidden = !(r.divisions || []).length && !(r.teams || []).length;
  renderOrg(r);
}
$('orgDiv').addEventListener('change', () => orgLast && renderOrg(orgLast));
$('orgTeam').addEventListener('change', () => orgLast && renderOrg(orgLast));
$('orgSearch').addEventListener('input', () => orgLast && renderOrg(orgLast));
$('orgRefresh').addEventListener('click', () => loadOrg());

function say(id, text, ok) { const m = $(id); m.textContent = text || ''; m.className = 'msg ' + (ok ? 'ok' : 'bad'); }

function renderMe(me) {
  const c = $('me-chip'); c.textContent = ''; if (!me || !me.name) { c.hidden = true; return; }
  c.hidden = false; c.appendChild(el('b', '', me.name)); if (me.rank) c.appendChild(T.rank(me.rank.name, me.rank.color));
  const extra = (me.divisions || [me.division]).concat(me.teams || []).filter(Boolean).join(' · '); if (extra) c.appendChild(el('span', '', extra));
  c.title = 'Rank, division and teams are set by the site, not by this app.' + (me.perms && me.perms.length ? ' Permissions: ' + me.perms.length : '');
  const orgMember = !me.perms || me.perms.includes('org.access');
  hasOrgAccess = orgMember;
  if (window.DashUI && window.DashUI.setOrgRoster) window.DashUI.setOrgRoster(orgLast, hasOrgAccess);
  if ($('org-locked')) $('org-locked').hidden = orgMember;
  if ($('org-body')) $('org-body').hidden = !orgMember;
  if ($('teams-locked')) $('teams-locked').hidden = orgMember;
  if ($('teams-body')) $('teams-body').hidden = !orgMember;
  if ($('chat-locked')) $('chat-locked').hidden = orgMember;
  if ($('chat-body')) $('chat-body').hidden = !orgMember;
  if ($('voice-locked')) $('voice-locked').hidden = orgMember;
  if ($('voice-body')) $('voice-body').hidden = !orgMember;
  if (!orgMember) {
    clearInterval(orgTimer); orgTimer = null; orgLast = null;
    if ($('orgCount')) $('orgCount').hidden = true;
    chatOpen = false;
    if (window.VoiceTab && window.VoiceTab.setOpen) window.VoiceTab.setOpen(false);
  } else if ((activeMainTab === 'dash' || (activeMainTab === 'org' && activeOrgSub === 'roster')) && !orgTimer) {
    startOrgPolling();
  }
}
function renderStatus(s) {
  const st = $('pill-status'), linked = !!(s.site && s.site.ok), inGame = linked && s.game.game === 'connected';
  const label = inGame ? 'In-Game' : linked ? 'Online' : 'Offline';
  st.textContent = 'Status: ' + label; st.className = 'pill status-pill ' + (inGame ? 'ingame' : linked ? 'online' : '');
  st.title = inGame ? 'Star Citizen is running and telemetry is being shared.' : linked ? 'The app is open and linked to the website. Start Star Citizen to go In-Game.' : (s.site && s.site.text) || 'Not linked to the website. Check Setup.';
  const g = $('pill-game'); g.textContent = s.game.game === 'connected' ? '• 127.0.0.1:2942' : ('Game: ' + (s.game.game === 'schema' ? 'schema missing' : s.game.game === 'auth' ? 'passphrase needed' : 'waiting')); g.className = 'pill ' + (s.game.game === 'connected' ? 'ok' : s.game.game === 'schema' || s.game.game === 'auth' ? 'bad' : '');
  g.title = s.game.text || '';
  const w = $('pill-site'); w.textContent = 'Site: ' + (s.site.text || ''); w.className = 'pill ' + (s.site.ok ? 'ok' : s.site.fatal ? 'bad' : ''); w.title = s.site.text || '';
  const nextSeasonal = s.seasonal_themes !== false;
  if (nextSeasonal !== seasonalAllowedByOrg) {
    seasonalAllowedByOrg = nextSeasonal;
    applySeasonalTheme();
  }
  const nextOnlineOnly = !!s.online_only;
  const onlineOnlyChanged = nextOnlineOnly !== onlineOnlyMode;
  onlineOnlyMode = nextOnlineOnly;
  if (s.prefs) {
    prefs = s.prefs;
    const nextJson = JSON.stringify(s.prefs);
    if (!prefsDirty && (nextJson !== lastPrefsJson || onlineOnlyChanged || !$('prefs').children.length)) {
      renderPrefs();
    }
    updateMedLocationHint();
  }
  renderMe(s.me); lastGame = s.game;
  if (window.StarmapUI) window.StarmapUI.update({ prefs, onlineOnlyMode });
  const msg = s.game.game === 'schema'
    ? 'The game schema files are missing. Open Setup → “Download schema” (or put api.proto and types.proto in the schema folder).'
    : s.game.game === 'auth'
      ? (s.game.text || 'The game needs its telemetry passphrase. Enter it in Setup → step 2.')
      : '';
  ['dash-empty', 'live-empty'].forEach((id) => {
    const n = $(id);
    if (n) { n.hidden = !msg; n.textContent = msg; }
  });
}
function renderPrefs() {
  const box = $('prefs'); box.textContent = '';
  lastPrefsJson = JSON.stringify(prefs || null);
  const keys = onlineOnlyMode ? ['share_online'] : Object.keys(PREF_LABELS);
  keys.forEach((k) => {
    const l = el('label', 'check'); const c = el('input'); c.type = 'checkbox'; c.dataset.key = k; c.checked = !!(prefs && prefs[k]);
    c.addEventListener('change', () => { prefsDirty = true; });
    l.appendChild(c); l.appendChild(document.createTextNode(PREF_LABELS[k])); box.appendChild(l);
  });
}

// ---- dashboard & live telemetry ----
function renderDash(payload) {
  const p = payload || {};
  lastDashPayload = p;
  lastPlayerObj = p.player || null;
  updateMedLocationHint();
  if ($('flightDot')) $('flightDot').hidden = !(p.flight && p.flight.isPilot);
  if (activeMainTab === 'live' && window.FlightUI) {
    try { window.FlightUI.render($('flight-root'), { state: p.state, events: p.events, player: p.player, flight: p.flight, connected: p.connected, orgRoster: orgLast }); } catch { /* */ }
  }
  if (activeMainTab === 'dash' && window.DashUI) {
    try { window.DashUI.render({ state: p.state, events: p.events, player: p.player, flight: p.flight, orgRoster: orgLast, hasOrgAccess }); } catch { /* */ }
  }
  if (activeMainTab === 'starmap' && window.StarmapUI) {
    try { window.StarmapUI.update({ player: p.player, connected: p.connected, orgRoster: orgLast, hasOrgAccess }); } catch { /* */ }
  }
  // events tab
  const list = (p.events || []).map((e) => ({ time: new Date(e.t).toLocaleTimeString(), kind: e.kind, detail: e.detail }));
  const box = $('events-list'); box.textContent = ''; if (list.length) box.appendChild(T.eventList(list)); $('events-empty').hidden = list.length > 0;
}

// ---- setup actions ----
async function refreshCfg() {
  const r = await window.sct.cfgStatus(); const sel = $('dirSel'); sel.textContent = '';
  (r.found || []).forEach((d) => { const o = el('option', '', d.split('\\').slice(-1)[0] + ': ' + d); o.value = d; o.selected = d === r.dir; sel.appendChild(o); });
  sel.hidden = (r.found || []).length < 1;
  $('cfgState').textContent = !r.dir ? 'Game folder not found. Click “Choose game folder” and pick your LIVE or PTU folder.' : r.dir + ': ' + (r.status && r.status.enabled ? 'telemetry is ENABLED in user.cfg' : 'telemetry is not enabled');
}
$('dirSel').addEventListener('change', async () => { await window.sct.useGameDir($('dirSel').value); refreshCfg(); });
$('guideBtn').addEventListener('click', async () => { const r = await window.sct.openGuide(); if (!r.ok) { document.querySelector('[data-tab=setup]').click(); say('linkMsg', 'Enter your website address first, then the guide will open.', false); } });
const sctDisplay = window.sctDisplay = {
  etaUnit: 'auto',
  distUnit: 'auto',
  fmtEta(sec) {
    if (typeof sec !== 'number' || !isFinite(sec) || sec < 0) return '–';
    if (sctDisplay.etaUnit === 'sec') return Math.ceil(sec).toLocaleString() + ' s';
    if (sctDisplay.etaUnit === 'min') return (sec / 60).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' min';
    const s = Math.ceil(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h > 0 ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  },
  fmtDist(m) {
    if (typeof m !== 'number' || !isFinite(m)) return '–';
    const fmt = (v, d) => v.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
    const u = sctDisplay.distUnit;
    if (u === 'm') return fmt(m, 0) + ' m';
    if (u === 'km') return fmt(m / 1000, m >= 100000 ? 0 : 1) + ' km';
    if (u === 'gm') return fmt(m / 1e9, 2) + ' Gm';
    if (u === 'mkm') return fmt(m / 1e9, 2) + ' Mkm';
    if (m >= 1e9) return fmt(m / 1e9, 2) + ' Mkm';
    if (m >= 1000) return fmt(m / 1000, m >= 100000 ? 0 : 1) + ' km';
    return fmt(m, 0) + ' m';
  },
};
function activeSeason(now = new Date()) {
  const m = now.getMonth() + 1, d = now.getDate();
  if ((m === 12 && d >= 1) || (m === 1 && d <= 5)) return { id: 'luminalia', label: 'Luminalia' };
  if (m === 5 && d >= 15 && d <= 31) return { id: 'invictus', label: 'Invictus' };
  if (m === 7 && d >= 1 && d <= 21) return { id: 'foundation', label: 'Foundation' };
  if ((m === 10 && d >= 20) || (m === 11 && d <= 2)) return { id: 'vara', label: 'Day of the Vara' };
  return null;
}
let seasonalAllowedByOrg = true, seasonalUserPref = true;
function applySeasonalTheme(enabled) {
  if (typeof enabled === 'boolean') seasonalUserPref = enabled;
  const season = activeSeason();
  const on = seasonalAllowedByOrg && seasonalUserPref;
  if (season && on) document.documentElement.setAttribute('data-season', season.id);
  else document.documentElement.removeAttribute('data-season');
  if ($('seasonalThemeToggle')) {
    $('seasonalThemeToggle').checked = seasonalUserPref;
    $('seasonalThemeToggle').disabled = !seasonalAllowedByOrg;
  }
  if ($('seasonalThemeName')) {
    $('seasonalThemeName').textContent = !seasonalAllowedByOrg
      ? '(disabled by org admin)'
      : (season ? '(' + season.label + ' active)' : '(none active right now)');
  }
}
function applyUiScale(scale) {
  const pct = Math.round(Math.min(150, Math.max(75, Number(scale || 1) * 100)));
  if ($('uiScale')) $('uiScale').value = String(pct);
  if ($('uiScaleVal')) $('uiScaleVal').textContent = pct + '%';
}
async function setUiScale(factor) {
  const r = await window.sct.setScale(factor);
  if (r && r.ok) applyUiScale(r.uiScale);
}
function resetAccountSessionUI() {
  orgLast = null;
  chatCur = 0; chatLast = 0; chatSeen = {};
  if ($('chat-log')) $('chat-log').textContent = '';
  if ($('org-grid')) $('org-grid').textContent = '';
  if ($('org-web-grid')) $('org-web-grid').textContent = '';
  if ($('org-ship-grid')) $('org-ship-grid').textContent = '';
  if (window.DashUI && window.DashUI.setOrgRoster) window.DashUI.setOrgRoster(null, true);
  if (window.StarmapUI) window.StarmapUI.update({ orgRoster: null, hasOrgAccess: true });
}
function renderAuthAccounts(s) {
  const wrap = $('authSavedWrap'), list = $('authSavedList');
  if (!wrap || !list) return;
  const accounts = (s && Array.isArray(s.accounts)) ? s.accounts : [];
  list.textContent = '';
  wrap.hidden = !accounts.length;
  accounts.forEach((a) => {
    const row = el('div', 'auth-acc-row');
    const info = el('div', 'auth-acc-info');
    info.appendChild(el('span', 'auth-acc-name', a.name + (a.active ? ' (current)' : '')));
    if (a.rank) info.appendChild(el('span', 'auth-acc-rank', a.rank));
    row.appendChild(info);
    const acts = el('div', 'auth-acc-acts');
    const swBtn = el('button', 'btn small-btn' + (a.active ? '' : ' primary'), a.active ? 'Use' : 'Switch');
    swBtn.type = 'button';
    swBtn.addEventListener('click', async () => {
      say('authMsg', 'Checking account permissions…', true);
      swBtn.disabled = true;
      const r = await window.sct.authSwitch(a.id);
      swBtn.disabled = false;
      if (!r || !r.ok) {
        if (r && r.settings) applySettings(r.settings);
        say('authMsg', (r && r.error) || 'Could not switch account.', false);
        return;
      }
      authManualOpen = false;
      say('authMsg', '', true);
      resetAccountSessionUI();
      if (r.settings) applySettings(r.settings);
      if (activeMainTab === 'org' && hasOrgAccess) loadOrg();
    });
    const rmBtn = el('button', 'btn small-btn danger', 'Remove');
    rmBtn.type = 'button';
    rmBtn.addEventListener('click', async () => {
      const r = await window.sct.authRemove(a.id);
      if (r && r.settings) applySettings(r.settings);
    });
    acts.appendChild(swBtn);
    acts.appendChild(rmBtn);
    row.appendChild(acts);
    list.appendChild(row);
  });
}
function syncAuthGate(s) {
  const gate = $('authGate');
  if (!gate) return;
  const serialOk = !!(s && s.hasSerialKey);
  const hasTok = !!(s && s.hasToken);
  gate.hidden = !serialOk || (hasTok && !authManualOpen);
  if ($('authCloseBtn')) $('authCloseBtn').hidden = !hasTok;
  if ($('authSiteUrl') && document.activeElement !== $('authSiteUrl')) $('authSiteUrl').value = (s && s.siteUrl) || $('siteUrl').value || 'https://stellarock.org';
  if ($('switchAccountBtn')) $('switchAccountBtn').textContent = hasTok ? 'Switch account' : 'Sign in';
  if ($('setupLogoutBtn')) $('setupLogoutBtn').hidden = !hasTok;
  renderAuthAccounts(s);
}
function applySettings(s) {
  currentSettings = s;
  $('siteUrl').value = s.siteUrl; document.querySelectorAll('input[name=mode]').forEach((r) => { r.checked = r.value === s.mode; });
  applyUiScale(s.uiScale);
  applySeasonalTheme(s.seasonalTheme);
  sctDisplay.etaUnit = s.quantumEtaUnit || 'auto';
  sctDisplay.distUnit = s.quantumDistUnit || 'auto';
  if ($('quantumEtaUnit')) $('quantumEtaUnit').value = sctDisplay.etaUnit;
  if ($('quantumDistUnit')) $('quantumDistUnit').value = sctDisplay.distUnit;
  if ($('agreeOrg')) $('agreeOrg').checked = !!s.shareConsent;
  if ($('agreePooled')) $('agreePooled').checked = !!s.shareConsent;
  if ($('serialSiteUrl')) $('serialSiteUrl').value = s.siteUrl || $('siteUrl').value || 'https://stellarock.org';
  if ($('serialGate')) $('serialGate').hidden = !!s.hasSerialKey;
  syncAuthGate(s);
  $('passState').textContent = s.hasPassphrase ? 'A passphrase is saved on this PC.' : 'No passphrase saved yet. The game will not send telemetry without it.';
  $('tokenState').textContent = s.hasToken ? 'A token is saved on this PC.' : 'No token saved yet.'; if (!s.encryptionAvailable) $('tokenState').textContent += ' Secure storage is unavailable here, so the token is kept only in memory.';
}
async function startWebsiteAuth(siteUrlInput) {
  const url = (siteUrlInput || ($('authSiteUrl') ? $('authSiteUrl').value : $('siteUrl').value) || '').trim();
  say('authMsg', 'Opening website login…', true);
  if ($('authLoginBtn')) $('authLoginBtn').disabled = true;
  if ($('authCancelBtn')) $('authCancelBtn').hidden = false;
  const r = await window.sct.authStart(url);
  if (!r || !r.ok) {
    if ($('authLoginBtn')) $('authLoginBtn').disabled = false;
    if ($('authCancelBtn')) $('authCancelBtn').hidden = true;
    say('authMsg', (r && r.error) || 'Could not start website sign-in.', false);
    return;
  }
  say('authMsg', 'Complete sign-in in your browser…', true);
}
if ($('authLoginBtn')) $('authLoginBtn').addEventListener('click', () => startWebsiteAuth());
if ($('authCancelBtn')) $('authCancelBtn').addEventListener('click', async () => {
  await window.sct.authCancel();
  if ($('authLoginBtn')) $('authLoginBtn').disabled = false;
  if ($('authCancelBtn')) $('authCancelBtn').hidden = true;
  say('authMsg', 'Sign-in cancelled.', false);
});
if ($('authCloseBtn')) $('authCloseBtn').addEventListener('click', () => {
  authManualOpen = false;
  window.sct.authCancel().catch(() => {});
  if (currentSettings) syncAuthGate(currentSettings);
});
if ($('authManualBtn')) $('authManualBtn').addEventListener('click', async () => {
  const url = ($('authSiteUrl') ? $('authSiteUrl').value : $('siteUrl').value).trim();
  const tok = ($('authManualToken') ? $('authManualToken').value : '').trim();
  if (!tok) return say('authMsg', 'Paste a device token first.', false);
  say('authMsg', 'Checking token…', true);
  let r = await window.sct.saveSettings({ siteUrl: url });
  if (!r.ok) return say('authMsg', r.error, false);
  r = await window.sct.setToken(tok);
  if (!r.ok && !r.kept) return say('authMsg', r.error, false);
  const t = await window.sct.testSite();
  if (!t.ok) return say('authMsg', t.error || 'Token check failed.', false);
  if ($('authManualToken')) $('authManualToken').value = '';
  authManualOpen = false;
  say('authMsg', '', true);
  resetAccountSessionUI();
  prefsDirty = false; prefs = t.prefs; if (typeof t.online_only === 'boolean') onlineOnlyMode = t.online_only; renderPrefs();
  const inf = await window.sct.info();
  applySettings(inf.settings);
  if (!inf.settings.hasPassphrase) document.querySelector('[data-tab=setup]').click();
});
if ($('switchAccountBtn')) $('switchAccountBtn').addEventListener('click', () => {
  authManualOpen = true;
  say('authMsg', '', true);
  if (currentSettings) syncAuthGate(currentSettings);
});
if ($('setupAuthBtn')) $('setupAuthBtn').addEventListener('click', () => {
  authManualOpen = true;
  if (currentSettings) syncAuthGate(currentSettings);
  startWebsiteAuth($('siteUrl').value);
});
if ($('setupLogoutBtn')) $('setupLogoutBtn').addEventListener('click', async () => {
  const r = await window.sct.authLogout();
  resetAccountSessionUI();
  authManualOpen = true;
  say('authMsg', 'Signed out.', true);
  if (r && r.settings) applySettings(r.settings);
});
if (window.sct.onAuthState) window.sct.onAuthState((st) => {
  if (!st) return;
  if (st.state === 'waiting') {
    if ($('authLoginBtn')) $('authLoginBtn').disabled = true;
    if ($('authCancelBtn')) $('authCancelBtn').hidden = false;
    say('authMsg', 'Complete sign-in in your browser…', true);
  } else if (st.state === 'approved') {
    if ($('authLoginBtn')) $('authLoginBtn').disabled = false;
    if ($('authCancelBtn')) $('authCancelBtn').hidden = true;
    authManualOpen = false;
    say('authMsg', '', true);
    resetAccountSessionUI();
    if (st.settings) {
      applySettings(st.settings);
      if (!st.settings.hasPassphrase) document.querySelector('[data-tab=setup]').click();
    }
    if (activeMainTab === 'org' && hasOrgAccess) loadOrg();
  } else if (st.state === 'denied' || st.state === 'error') {
    if ($('authLoginBtn')) $('authLoginBtn').disabled = false;
    if ($('authCancelBtn')) $('authCancelBtn').hidden = true;
    say('authMsg', st.error || 'Sign-in failed.', false);
  } else if (st.state === 'idle') {
    if ($('authLoginBtn')) $('authLoginBtn').disabled = false;
    if ($('authCancelBtn')) $('authCancelBtn').hidden = true;
  }
});
if (window.sct.onPermissionDenied) window.sct.onPermissionDenied((d) => {
  authManualOpen = true;
  if (currentSettings) syncAuthGate(currentSettings);
  say('authMsg', (d && d.error) || 'Your rank does not have permission to use Telemetry.', false);
});
if (window.sct.onSettings) window.sct.onSettings((s) => { if (s) applySettings(s); });
async function activateSerial() {
  const url = ($('serialSiteUrl') ? $('serialSiteUrl').value : $('siteUrl').value).trim();
  const key = ($('serialKeyInput') ? $('serialKeyInput').value : '').trim();
  say('serialMsg', 'Verifying…', true);
  const r = await window.sct.verifySerial(url, key);
  if (!r.ok) return say('serialMsg', r.error || 'Invalid serial key.', false);
  if ($('serialKeyInput')) $('serialKeyInput').value = '';
  say('serialMsg', '', true);
  if (r.settings) applySettings(r.settings);
}
if ($('serialActivate')) $('serialActivate').addEventListener('click', activateSerial);
if ($('serialKeyInput')) $('serialKeyInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') activateSerial(); });
if (window.sct.onSerialRequired) window.sct.onSerialRequired((d) => {
  if ($('serialGate')) $('serialGate').hidden = false;
  if ($('serialSiteUrl')) $('serialSiteUrl').value = $('siteUrl').value || 'https://stellarock.org';
  say('serialMsg', (d && d.error) || 'Serial key required. Please enter the new key.', false);
});
$('saveLink').addEventListener('click', async () => {
  const url = $('siteUrl').value.trim(), tok = $('token').value.trim(); const mode = (document.querySelector('input[name=mode]:checked') || {}).value;
  let r = await window.sct.saveSettings({ siteUrl: url, mode }); if (!r.ok) return say('linkMsg', r.error, false);
  if (tok) { r = await window.sct.setToken(tok); if (!r.ok && !r.kept) return say('linkMsg', r.error, false); $('token').value = ''; if (r.settings) applySettings(r.settings); }
  r = await window.sct.testSite(); if (!r.ok) return say('linkMsg', r.error, false);
  prefsDirty = false; prefs = r.prefs; if (typeof r.online_only === 'boolean') onlineOnlyMode = r.online_only; renderPrefs(); say('linkMsg', 'Linked as ' + r.user, true); applySettings((await window.sct.info()).settings);
});
document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => {
  const consent = !!($('agreeOrg') && $('agreeOrg').checked && $('agreePooled') && $('agreePooled').checked);
  if (r.value === 'full' && !consent) {
    const shared = document.querySelector('input[name=mode][value=shared]');
    if (shared) shared.checked = true;
    say('prefMsg', 'Please agree to both sharing statements before enabling full upload.', false);
    return;
  }
  window.sct.saveSettings({ mode: r.value });
}));
$('savePrefs').addEventListener('click', async () => {
  const p = {}; document.querySelectorAll('#prefs input').forEach((c) => { p[c.dataset.key] = c.checked; });
  const anyOn = Object.values(p).some(Boolean);
  const consent = !!($('agreeOrg') && $('agreeOrg').checked && $('agreePooled') && $('agreePooled').checked);
  if (anyOn && !consent) return say('prefMsg', 'Please agree to both sharing statements before enabling sharing.', false);
  const r = await window.sct.savePrefs(p, consent); if (r.ok) { prefsDirty = false; prefs = r.prefs; if (typeof r.online_only === 'boolean') onlineOnlyMode = r.online_only; renderPrefs(); updateMedLocationHint(); say('prefMsg', 'Saved', true); } else say('prefMsg', r.error, false);
});
$('dlSchema').addEventListener('click', async () => { say('schemaMsg', 'Downloading…', true); const r = await window.sct.downloadSchema(); say('schemaMsg', r.ok ? 'Schema installed (' + r.files + ' files).' : 'Download failed: ' + r.error + '. Copy the .proto files into the schema folder instead.', r.ok); });
$('openGuide').addEventListener('click', async () => { const x = await window.sct.openGuide(); say('guideMsg', x.ok ? '' : x.error, false); });
$('openSchema').addEventListener('click', () => window.sct.openSchemaFolder());
$('reloadSchema').addEventListener('click', async () => { await window.sct.reloadSchema(); say('schemaMsg', 'Reloaded', true); });
$('pickDir').addEventListener('click', async () => { await window.sct.pickGameDir(); refreshCfg(); });
$('cfgOn').addEventListener('click', async () => { const r = await window.sct.cfgSet(true); $('cfgState').textContent = r.ok ? 'Enabled. Restart Star Citizen for it to take effect.' : r.error; });
$('cfgOff').addEventListener('click', async () => { const r = await window.sct.cfgSet(false); $('cfgState').textContent = r.ok ? 'Disabled.' : r.error; });
$('uiScale').addEventListener('input', () => { $('uiScaleVal').textContent = $('uiScale').value + '%'; });
$('uiScale').addEventListener('change', () => setUiScale(Number($('uiScale').value) / 100));
$('uiScaleDown').addEventListener('click', () => setUiScale((Number($('uiScale').value) - 5) / 100));
$('uiScaleUp').addEventListener('click', () => setUiScale((Number($('uiScale').value) + 5) / 100));
$('uiScaleReset').addEventListener('click', () => setUiScale(1));
$('quantumEtaUnit').addEventListener('change', async () => {
  sctDisplay.etaUnit = $('quantumEtaUnit').value;
  await window.sct.setDisplay({ quantumEtaUnit: sctDisplay.etaUnit });
});
$('quantumDistUnit').addEventListener('change', async () => {
  sctDisplay.distUnit = $('quantumDistUnit').value;
  await window.sct.setDisplay({ quantumDistUnit: sctDisplay.distUnit });
});
if ($('seasonalThemeToggle')) $('seasonalThemeToggle').addEventListener('change', async () => {
  const on = $('seasonalThemeToggle').checked;
  applySeasonalTheme(on);
  await window.sct.setDisplay({ seasonalTheme: on });
});
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); setUiScale((Number($('uiScale').value) + 5) / 100); }
  else if (e.key === '-' || e.key === '_') { e.preventDefault(); setUiScale((Number($('uiScale').value) - 5) / 100); }
  else if (e.key === '0') { e.preventDefault(); setUiScale(1); }
});

// ---- updates ----
function renderUpdate(u) {
  const bar = $('update-bar'), btn = $('update-btn'), t = $('update-text'); btn.hidden = true; btn.onclick = null;
  let text = '', show = true;
  if (u.state === 'ready') { text = 'Update v' + u.latest + ' is ready. Restarting to update…'; btn.textContent = 'Restart & update'; btn.hidden = false; btn.onclick = () => window.sct.updateInstall(); }
  else if (u.state === 'downloading') text = 'Downloading update v' + u.latest + '… ' + u.percent + '%';
  else if (u.state === 'available') { text = 'A new version (v' + u.latest + ') is available.'; btn.textContent = 'Download'; btn.hidden = false; btn.onclick = () => window.sct.updateDownload(); }
  else show = false;
  if (u.required && u.state !== 'ready' && u.state !== 'downloading') { text = (text ? text + ' ' : '') + 'This version is too old for the website. Update to keep sharing.'; show = true; if (btn.hidden) { btn.textContent = u.mode === 'auto' ? 'Check now' : 'Download'; btn.hidden = false; btn.onclick = () => (u.mode === 'auto' ? window.sct.updateCheck() : window.sct.updateDownload()); } }
  bar.hidden = !show; bar.classList.toggle('required', !!u.required); t.textContent = text;
  const s = { idle: 'Not checked yet.', checking: 'Checking for updates…', uptodate: 'You have the latest version (v' + u.current + ').', downloading: 'Downloading v' + u.latest + '… ' + u.percent + '%', ready: 'v' + u.latest + ' is downloaded and will install when you restart.', available: 'v' + u.latest + ' is available. This copy cannot update itself, download it from the website.', error: 'Could not check for updates' + (u.message ? ' (' + u.message + ')' : '') + '.' }[u.state] || '';
  $('updState').textContent = s + (u.checkedAt ? ' Last checked with GitHub at ' + new Date(u.checkedAt).toLocaleTimeString() + ' (it checks every hour).' : ' It checks GitHub every hour.') + (u.mode === 'manual' && u.state !== 'available' ? ' This copy (portable or unpackaged) does not update itself; the website tells it when a newer version exists.' : '');
}
$('updCheck').addEventListener('click', async () => { say('updMsg', 'Checking…', true); const u = await window.sct.updateCheck(); renderUpdate(u); say('updMsg', '', true); });
async function refreshEnv() { const e = await window.sct.envStatus(); $('envState').className = 'msg'; $('envState').textContent = !e.supported ? 'Windows only.' : e.set ? 'Set ✓' + (e.inThisApp ? '' : '. Restart the RSI Launcher and the game so they pick it up') : 'Not set'; $('envOn').disabled = $('envOff').disabled = !e.supported; }
$('envOn').addEventListener('click', async () => { const r = await window.sct.envSet(); if (r.ok) { await refreshEnv(); say('envState', 'Set ✓. Now close the RSI Launcher and the game completely, then open them again.', true); } else say('envState', r.error, false); });
$('envOff').addEventListener('click', async () => { const r = await window.sct.envRemove(); if (r.ok) refreshEnv(); else say('envState', r.error, false); });
window.sct.onUpdate(renderUpdate); window.sct.updateGet().then(renderUpdate); refreshEnv();
window.sct.onStatus(renderStatus); window.sct.onState(renderDash);
window.sct.info().then((i) => { $('ver').textContent = 'v' + i.version + ' beta'; applySettings(i.settings); renderStatus(i.status); refreshCfg(); if (i.settings.hasToken && !i.settings.hasPassphrase) document.querySelector('[data-tab=setup]').click(); });


// ---------- Chat (same channels and rules as the website) ----------
let chatOpen = false, chatCur = 0, chatLast = 0, chatSeen = {}, chatBusy = false, chatMod = false;
const chatErr = (t) => { $('chat-err').textContent = t || ''; $('chat-err').hidden = !t; };
const DISCORD_PATH = 'M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.2.5a18 18 0 0 0-6.4 0L8.6 3a19.8 19.8 0 0 0-4.9 1.4C.6 9 -.2 13.5.2 18a20 20 0 0 0 6 3l1.3-2.1c-.7-.3-1.4-.6-2-1l.5-.4a14.2 14.2 0 0 0 12 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a20 20 0 0 0 6-3c.5-5.2-.8-9.700-3.500-13.600ZM8.500 15.200c-1.100 0-2-1-2-2.200s.9-2.200 2-2.200 2 1 2 2.200-.9 2.200-2 2.200Zm7 0c-1.100 0-2-1-2-2.200s.9-2.200 2-2.200 2 1 2 2.200-.9 2.200-2 2.200Z';
function discordIcon() {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'chat-discord'); s.setAttribute('aria-label', 'Linked to Discord');
  const t = document.createElementNS(NS, 'title'); t.textContent = 'Linked to Discord'; s.appendChild(t);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', DISCORD_PATH); p.setAttribute('fill', 'currentColor'); s.appendChild(p);
  return s;
}
function chatDraw(chs) {
  const box = $('chat-channels'); box.textContent = '';
  let unread = 0;
  chs.forEach((c) => {
    const b = el('button', 'chat-ch' + (c.id === chatCur ? ' active' : ''), '# ' + c.name); b.type = 'button';
    if (c.discord) b.appendChild(discordIcon());
    if (c.unread && !(chatOpen && c.id === chatCur)) { b.appendChild(el('span', 'chat-unread')); unread++; }
    b.addEventListener('click', () => { chatCur = c.id; chatLast = 0; chatSeen = {}; $('chat-log').textContent = ''; chatErr(''); chatLoad(true); });
    box.appendChild(b);
  });
  const cc = $('chatCount'); cc.hidden = !unread; cc.textContent = unread;
}
function chatAdd(m) {
  if (chatSeen[m.id]) return; chatSeen[m.id] = 1; chatLast = Math.max(chatLast, m.id);
  const row = el('div', 'chat-msg' + (m.mine ? ' mine' : '')), head = el('div', 'chat-meta');
  head.appendChild(el('strong', 'chat-name', m.name));
  if (m.rank) head.appendChild(window.TelUI ? TelUI.rank(m.rank, m.rank_color) : el('span', 'tel-rank', m.rank));
  if (m.source === 'discord') head.appendChild(el('span', 'chat-src', 'Discord'));
  head.appendChild(el('span', 'chat-time', new Date(m.t * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
  row.appendChild(head); row.appendChild(el('div', 'chat-body', m.body)); $('chat-log').appendChild(row);
}
async function chatLoad(first) {
  if (chatBusy) return; chatBusy = true;
  try {
    const nm = $('chat-msg');
    if (!chatCur || first) {
      const r = await window.sct.chatChannels(); nm.hidden = r.ok; if (!r.ok) { nm.textContent = r.error; return; }
      if (!r.channels.some((c) => c.id === chatCur)) { chatCur = r.channels.length ? r.channels[0].id : 0; chatLast = 0; chatSeen = {}; $('chat-log').textContent = ''; }
      chatDraw(r.channels);
      if (!chatCur) { $('chat-title').textContent = 'No channels'; $('chat-form').hidden = true; return; }
    }
    if (!chatOpen) return;
    const r = await window.sct.chatFetch(chatCur, chatLast); if (!r.ok) { nm.hidden = false; nm.textContent = r.error; return; } nm.hidden = true;
    $('chat-title').textContent = '# ' + r.channel.name; $('chat-desc').textContent = r.channel.description || ''; $('chat-form').hidden = !r.channel.can_write;
    const log = $('chat-log'), stick = first || log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    r.messages.forEach(chatAdd); if (stick) log.scrollTop = log.scrollHeight;
  } finally { chatBusy = false; }
}
$('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault(); const inp = $('chat-input'), body = inp.value.trim(); if (!body || !chatCur) return; $('chat-send').disabled = true; chatErr('');
  const r = await window.sct.chatSend(chatCur, body); $('chat-send').disabled = false;
  if (!r.ok) { chatErr(r.error); return; } inp.value = ''; chatAdd(r.message); $('chat-log').scrollTop = $('chat-log').scrollHeight;
});
$('chat-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('chat-form').requestSubmit(); } });
setInterval(() => { if (chatOpen) chatLoad(false); }, 4000);                            // open: ~15 req/min
setInterval(() => { if (!chatOpen && document.getElementById('chat')) window.sct.chatChannels().then((r) => { if (r.ok) chatDraw(r.channels); }).catch(() => {}); }, 20000);   // closed: unread badge only


// ---------- Medical alerts ----------
let medIsMedic = false, medKnown = new Set(), medFirst = true;
const medLine = (a) => a.name + (!onlineOnlyMode && a.health !== null && a.health !== undefined ? ' · ' + a.health + '% health' : '') + (a.kind === 'auto' ? ' (auto)' : '') + (!onlineOnlyMode && a.ship ? ' · ' + a.ship : '') + (!onlineOnlyMode && a.location ? ' · 📍 ' + a.location : '');
function updateMedLocationHint() {
  const elLoc = $('med-loc-status'); if (!elLoc) return;
  if (onlineOnlyMode) { elLoc.hidden = true; elLoc.textContent = ''; return; }
  elLoc.hidden = false;
  const shareLoc = !!(prefs && prefs.share_location);
  const loc = lastPlayerObj && lastPlayerObj.location ? lastPlayerObj.location + (lastPlayerObj.jurisdiction ? ' (' + lastPlayerObj.jurisdiction + ')' : '') : '';
  if (!shareLoc) elLoc.textContent = 'Location sharing is OFF (enable in Setup → Privacy to attach your exact location to medical beacons).';
  else if (loc) elLoc.textContent = 'Location sharing is ON · Will attach: ' + loc;
  else elLoc.textContent = 'Location sharing is ON · Waiting for in-game location.';
}
function playMedSound(src) {
  try {
    const a = new Audio(src);
    a.volume = 0.6;
    a.play().catch(() => {});
  } catch {}
}
function medDraw(d) {
  if (!d) return;
  const open = (d.alerts || []);
  if (d.medic !== undefined) medIsMedic = !!d.medic; else if (d.alerts) medIsMedic = true;
  const cnt = $('medCount'), waiting = open.filter((a) => a.status === 'open').length; cnt.hidden = !waiting; cnt.textContent = waiting;
  // new alerts -> desktop notification + sound + in-app toast (first batch after start-up is only remembered, not announced)
  open.forEach((a) => {
    if (!medKnown.has(a.id)) {
      medKnown.add(a.id);
      if (!medFirst && a.status === 'open') {
        playMedSound('sfx/alert-cmd.wav');
        try { new Notification('Medical alert', { body: medLine(a) }); } catch (e) { /* notifications unavailable */ }
        pushToast({ key: 'med_' + a.id, title: 'Medical Alert', body: medLine(a) + (a.note ? ': ' + a.note : ''), timeoutMs: 12000 });
      }
    }
  });
  medFirst = false;
  $('med-medic').hidden = !medIsMedic; const list = $('med-list'); list.textContent = ''; $('med-empty').hidden = open.length > 0;
  const myAlertId = d.mine ? d.mine.id : 0;
  open.forEach((a) => {
    const row = el('div', 'med-row'); row.appendChild(el('div', 'med-txt', medLine(a) + (a.note ? ': ' + a.note : '')));
    if (a.status === 'claimed') {
      row.appendChild(el('span', 'tel-rank', (a.claimed_by || 'Someone') + ' responding'));
      if (a.voice_room_id && window.VoiceTab && window.VoiceTab.openRoom) {
        const vb = el('button', 'btn primary', 'Medical Channel'); vb.type = 'button';
        vb.addEventListener('click', () => window.VoiceTab.openRoom(a.voice_room_id));
        row.appendChild(vb);
      }
    }
    else if (a.id !== myAlertId) { const b = el('button', 'btn primary', "I'm responding"); b.type = 'button'; b.addEventListener('click', () => medDo('claim', a.id)); row.appendChild(b); }
    const r = el('button', 'btn', 'Resolved'); r.type = 'button'; r.addEventListener('click', () => medDo('resolve', a.id)); row.appendChild(r); list.appendChild(row);
  });
  if (d.mine !== undefined) {
    if (window.DashUI && window.DashUI.setMedState) window.DashUI.setMedState(d.mine);
    const m = $('med-mine'); m.hidden = !d.mine; m.textContent = d.mine ? (d.mine.status === 'claimed' ? (d.mine.claimed_by || 'A medic') + ' is on the way. ' : 'Waiting for a medic. They have been notified. ') : '';
    if (d.mine && d.mine.status === 'claimed') {
      const ck = 'med_claimed_' + d.mine.id;
      if (!medKnown.has(ck)) {
        medKnown.add(ck);
        playMedSound('sfx/chime-up.wav');
        const body = (d.mine.claimed_by || 'A medic') + ' is responding to your medical alert.';
        try { new Notification('Medic Responding', { body }); } catch {}
        pushToast({ key: ck, title: 'Medic Responding', body, timeoutMs: 12000 });
      }
      if (d.mine.voice_room_id && window.VoiceTab && window.VoiceTab.openRoom) {
        const vb = el('button', 'btn primary', 'Join Medical Channel'); vb.type = 'button';
        vb.addEventListener('click', () => window.VoiceTab.openRoom(d.mine.voice_room_id));
        m.appendChild(vb);
      }
    }
    if (d.mine) { const c = el('button', 'btn', "I'm OK. Cancel"); c.type = 'button'; c.addEventListener('click', () => medDo('resolve', d.mine.id)); m.appendChild(c); }
    $('med-req').disabled = !!d.mine || d.enabled === false;
    $('med-hint').textContent = !onlineOnlyMode && d.threshold ? 'If you enable Auto medical alert and share your vitals, an alert is also sent automatically when your health falls to ' + d.threshold + '%.' : '';
  }
}
async function medLoad() { updateMedLocationHint(); const r = await window.sct.medStatus(); const n = $('med-msg'); n.hidden = r.ok; if (!r.ok) { n.textContent = r.error; return; } medDraw(r); }
async function medDo(action, id) { const r = await window.sct.medAct(action, id); if (!r.ok) { $('med-msg').hidden = false; $('med-msg').textContent = r.error; return; } $('med-msg').hidden = true; medDraw(r); }
$('med-req').addEventListener('click', async () => {
  $('med-req').disabled = true;
  const shareLoc = !onlineOnlyMode && !!(prefs && prefs.share_location);
  const loc = shareLoc && lastPlayerObj && lastPlayerObj.location ? lastPlayerObj.location + (lastPlayerObj.jurisdiction ? ' (' + lastPlayerObj.jurisdiction + ')' : '') : '';
  const r = await window.sct.medRequest($('med-note').value, loc);
  const n = $('med-msg'); n.hidden = r.ok;
  if (!r.ok) { n.textContent = r.error; $('med-req').disabled = false; return; }
  $('med-note').value = ''; medDraw(r);
});
window.sct.onMed((m) => medDraw(m));            // arrives with the normal uploads while in game
window.sct.medStatus().then((r) => { if (r.ok) medDraw(r); }).catch(() => {});
setInterval(() => { if (!document.hidden) window.sct.medStatus().then((r) => { if (r.ok) medDraw(r); }).catch(() => {}); }, 15000);

// ---- In-App Notification System & History Dropdown ----
const activeToasts = new Map();
let notifHistory = [];
let notifUnread = 0;

function renderNotifPanel() {
  const cnt = $('notif-count'), list = $('notif-list');
  if (cnt) { cnt.hidden = !notifUnread; cnt.textContent = String(notifUnread); }
  if (!list) return;
  list.textContent = '';
  if (!notifHistory.length) {
    list.appendChild(el('div', 'muted small', 'No notifications yet.'));
    return;
  }
  notifHistory.forEach((n) => {
    const item = el('div', 'notif-item' + (n.unread ? ' unread' : ''));
    const top = el('div', 'notif-item-top');
    top.appendChild(el('span', 'notif-item-title', n.title));
    top.appendChild(el('span', 'notif-item-time', new Date(n.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
    item.appendChild(top);
    if (n.body) item.appendChild(el('div', 'toast-body', n.body));
    if (n.actions && n.actions.length) {
      const row = el('div', 'toast-actions');
      n.actions.forEach((a) => {
        const b = el('button', 'btn small-btn' + (a.primary ? ' primary' : a.danger ? ' danger' : ''), a.label);
        b.type = 'button';
        b.addEventListener('click', async () => {
          b.disabled = true;
          try { await a.onClick(); } finally {
            n.actions = [];
            if (n.key) dismissToast(n.key);
            renderNotifPanel();
          }
        });
        row.appendChild(b);
      });
      item.appendChild(row);
    }
    list.appendChild(item);
  });
}

if ($('notif-btn')) {
  $('notif-btn').addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = $('notif-panel');
    if (!panel) return;
    panel.hidden = !panel.hidden;
    $('notif-btn').setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) {
      notifUnread = 0;
      notifHistory.forEach((n) => { n.unread = false; });
      renderNotifPanel();
    }
  });
}
if ($('notif-clear')) {
  $('notif-clear').addEventListener('click', () => {
    notifHistory = [];
    notifUnread = 0;
    renderNotifPanel();
  });
}
document.addEventListener('click', (e) => {
  const panel = $('notif-panel'), btn = $('notif-btn');
  if (panel && !panel.hidden && !panel.contains(e.target) && btn && !btn.contains(e.target)) {
    panel.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
  }
});

function dismissToast(key) {
  const t = activeToasts.get(key);
  if (t) { t.remove(); activeToasts.delete(key); }
}
function pushToast({ key, title, body, actions, timeoutMs }) {
  const stack = $('toast-stack'); if (!stack) return;
  if (key && activeToasts.has(key)) return;
  const entry = { key, title: title || 'Notification', body, actions: actions || [], at: Date.now(), unread: true };
  notifHistory.unshift(entry);
  if (notifHistory.length > 30) notifHistory.length = 30;
  notifUnread++;
  renderNotifPanel();

  const card = el('div', 'toast');
  const head = el('div', 'toast-head');
  head.appendChild(el('span', 'toast-title', entry.title));
  const cls = el('button', 'toast-close', '×'); cls.type = 'button';
  cls.addEventListener('click', () => { if (key) activeToasts.delete(key); card.remove(); });
  head.appendChild(cls);
  card.appendChild(head);
  if (body) card.appendChild(el('div', 'toast-body', body));
  if (actions && actions.length) {
    const row = el('div', 'toast-actions');
    actions.forEach((a) => {
      const b = el('button', 'btn small-btn' + (a.primary ? ' primary' : a.danger ? ' danger' : ''), a.label);
      b.type = 'button';
      b.addEventListener('click', async () => {
        b.disabled = true;
        try { await a.onClick(); } finally {
          entry.actions = [];
          renderNotifPanel();
          if (key) dismissToast(key); else card.remove();
        }
      });
      row.appendChild(b);
    });
    card.appendChild(row);
  }
  stack.appendChild(card);
  if (key) activeToasts.set(key, card);
  if (timeoutMs) setTimeout(() => { if (key) dismissToast(key); else card.remove(); }, timeoutMs);
}
window.Notify = { toast: pushToast, medDraw };

// ---- Org Temporary Teams & Divisions ----
let tempTeams = [], teamInvites = [], seenInviteIds = new Set();
try { tempTeams = JSON.parse(localStorage.getItem('sct.tempTeams.v1') || '[]'); if (!Array.isArray(tempTeams)) tempTeams = []; } catch { tempTeams = []; }
function saveTempTeams() { try { localStorage.setItem('sct.tempTeams.v1', JSON.stringify(tempTeams)); } catch {} }

async function acceptTeamInvite(inv, joinVoice) {
  if (!window.sct.teamAccept) return;
  const r = await window.sct.teamAccept(inv.team_id);
  if (r && r.ok) {
    teamInvites = teamInvites.filter((x) => x.team_id !== inv.team_id);
    if (Array.isArray(r.teams)) { tempTeams = r.teams; saveTempTeams(); }
    renderTeams();
    if (joinVoice && (r.room || inv.room_id) && window.VoiceTab) await window.VoiceTab.openRoom(r.room || inv.room_id);
  }
}
async function declineTeamInvite(inv) {
  if (!window.sct.teamDecline) return;
  await window.sct.teamDecline(inv.team_id).catch(() => {});
  teamInvites = teamInvites.filter((x) => x.team_id !== inv.team_id);
  renderTeams();
}

function handleTeamInvites(invites) {
  teamInvites = Array.isArray(invites) ? invites : [];
  updateTeamBadges();
  teamInvites.forEach((inv) => {
    const k = 'team_inv_' + inv.team_id;
    if (seenInviteIds.has(k)) return;
    seenInviteIds.add(k);
    const txt = inv.from_name + ' invited you to temp team "' + inv.name + '"' + (inv.activity ? ' (' + inv.activity + ')' : '') + '.';
    try { new Notification('Team Invite', { body: txt }); } catch {}
    pushToast({
      key: k,
      title: 'Temp Team Invite',
      body: txt,
      actions: [
        { label: 'Accept & Join Voice', primary: true, onClick: () => acceptTeamInvite(inv, true) },
        { label: 'Accept', onClick: () => acceptTeamInvite(inv, false) },
        { label: 'Decline', danger: true, onClick: () => declineTeamInvite(inv) },
      ],
    });
  });
  renderTeams();
}

let teamRequests = [];
function updateTeamBadges() {
  const cnt = teamInvites.length + teamRequests.length;
  if ($('teamsCount')) { $('teamsCount').hidden = !cnt; $('teamsCount').textContent = String(cnt); }
  if ($('orgBadge')) { $('orgBadge').hidden = !cnt; $('orgBadge').textContent = String(cnt); }
}
async function approveTeamRequest(teamId, userId, userName) {
  if (!window.sct.teamApprove) return;
  const r = await window.sct.teamApprove(teamId, userId);
  if (r && r.ok) {
    teamRequests = teamRequests.filter((x) => !(x.team_id === teamId && x.user_id === userId));
    if (Array.isArray(r.teams)) { tempTeams = r.teams; saveTempTeams(); }
    updateTeamBadges();
    pushToast({ title: 'Member Approved', body: (userName || 'Member') + ' joined the team.', timeoutMs: 3500 });
    renderTeams();
  }
}
async function denyTeamRequest(teamId, userId) {
  if (!window.sct.teamDeny) return;
  const r = await window.sct.teamDeny(teamId, userId);
  if (r && r.ok) {
    teamRequests = teamRequests.filter((x) => !(x.team_id === teamId && x.user_id === userId));
    if (Array.isArray(r.teams)) { tempTeams = r.teams; saveTempTeams(); }
    updateTeamBadges();
    renderTeams();
  }
}
function handleTeamRequests(reqs) {
  teamRequests = Array.isArray(reqs) ? reqs : [];
  updateTeamBadges();
  teamRequests.forEach((req) => {
    const k = 'team_req_' + req.team_id + '_' + req.user_id;
    if (seenInviteIds.has(k)) return;
    seenInviteIds.add(k);
    const txt = req.user_name + ' requested to join temp team "' + req.team_name + '".';
    try { new Notification('Team Join Request', { body: txt }); } catch {}
    pushToast({
      key: k,
      title: 'Join Request',
      body: txt,
      actions: [
        { label: 'Approve', primary: true, onClick: () => approveTeamRequest(req.team_id, req.user_id, req.user_name) },
        { label: 'Deny', danger: true, onClick: () => denyTeamRequest(req.team_id, req.user_id) },
      ],
    });
  });
  renderTeams();
}

if (window.sct && window.sct.onTeamInvites) window.sct.onTeamInvites(handleTeamInvites);
if (window.sct && window.sct.onTeamRequests) window.sct.onTeamRequests(handleTeamRequests);
setInterval(() => { if (!document.hidden && hasOrgAccess) loadTeams().catch(() => {}); }, 8000);
setTimeout(() => { if (hasOrgAccess) loadTeams().catch(() => {}); }, 2500);

async function loadTeams() {
  if (!hasOrgAccess || !window.sct.teamList) return renderTeams();
  const r = await window.sct.teamList();
  if (r && r.ok) {
    if (Array.isArray(r.teams)) {
      const localOnly = tempTeams.filter((t) => !t.remote);
      tempTeams = r.teams.concat(localOnly);
      saveTempTeams();
    }
    if (Array.isArray(r.invites)) handleTeamInvites(r.invites);
    if (Array.isArray(r.requests)) handleTeamRequests(r.requests);
  }
  renderTeams();
}

function renderTeams() {
  const list = $('temp-teams-list'), divsList = $('org-divs-list'), invBox = $('team-invites-box');
  if (!list || !divsList) return;
  list.textContent = ''; divsList.textContent = '';
  if (invBox) {
    invBox.textContent = '';
    invBox.hidden = !teamInvites.length;
    teamInvites.forEach((inv) => {
      const card = el('div', 'team-card div-group');
      card.style.setProperty('--div-c', '#e2a43b');
      const head = el('div', 'team-card-head');
      head.appendChild(el('strong', '', 'Invite: ' + inv.name));
      if (inv.activity) head.appendChild(el('span', 'team-tag', inv.activity));
      card.appendChild(head);
      card.appendChild(el('div', 'muted small', 'From: ' + inv.from_name));
      const row = el('div', 'row');
      const a1 = el('button', 'btn primary small-btn', 'Accept & Join Voice'); a1.type = 'button'; a1.addEventListener('click', () => acceptTeamInvite(inv, true));
      const a2 = el('button', 'btn small-btn', 'Accept'); a2.type = 'button'; a2.addEventListener('click', () => acceptTeamInvite(inv, false));
      const d = el('button', 'btn danger small-btn', 'Decline'); d.type = 'button'; d.addEventListener('click', () => declineTeamInvite(inv));
      row.appendChild(a1); row.appendChild(a2); row.appendChild(d);
      card.appendChild(row);
      invBox.appendChild(card);
    });
  }
  const rosterMembers = (orgLast && orgLast.members) || [];
  const webMembers = (orgLast && orgLast.web) || [];
  const allMembers = rosterMembers.concat(webMembers);

  if (!tempTeams.length) {
    list.appendChild(el('div', 'muted small', 'No temporary teams yet. Create one above to group up and open a temp voice channel.'));
  } else {
    tempTeams.forEach((t) => {
      const card = el('div', 'team-card');
      const head = el('div', 'team-card-head');
      head.appendChild(el('strong', '', t.name));
      if (t.activity) head.appendChild(el('span', 'team-tag', t.activity));
      card.appendChild(head);
      if (t.owner_name) card.appendChild(el('div', 'muted small', 'Leader: ' + t.owner_name));

      const memWrap = el('div', 'team-members');
      (t.members || []).forEach((m) => {
        const chip = el('span', 'team-member-chip');
        chip.appendChild(document.createTextNode(m.name || ('User ' + m.id)));
        if (t.is_owner !== false) {
          const kick = el('button', 'team-kick', '×'); kick.type = 'button'; kick.title = 'Remove from team';
          kick.addEventListener('click', async () => {
            if (window.sct.teamRemove && t.remote) await window.sct.teamRemove(t.id, m.id).catch(() => {});
            t.members = (t.members || []).filter((x) => x.id !== m.id);
            saveTempTeams(); renderTeams();
          });
          chip.appendChild(kick);
        }
        memWrap.appendChild(chip);
      });
      card.appendChild(memWrap);

      if (t.is_owner && t.requests && t.requests.length) {
        const reqWrap = el('div', 'team-members');
        reqWrap.appendChild(el('span', 'muted small', 'Requests:'));
        t.requests.forEach((rq) => {
          const chip = el('span', 'team-member-chip');
          chip.appendChild(document.createTextNode(rq.name + ' '));
          const okB = el('button', 'btn small-btn primary', '✓'); okB.type = 'button'; okB.title = 'Approve';
          okB.addEventListener('click', () => approveTeamRequest(t.id, rq.id, rq.name));
          const noB = el('button', 'team-kick', '×'); noB.type = 'button'; noB.title = 'Deny';
          noB.addEventListener('click', () => denyTeamRequest(t.id, rq.id));
          chip.appendChild(okB); chip.appendChild(noB);
          reqWrap.appendChild(chip);
        });
        card.appendChild(reqWrap);
      }

      const actRow = el('div', 'row');
      if (t.is_owner !== false) {
        const sel = el('select', 'btn');
        sel.appendChild(new Option('Invite member…', ''));
        allMembers.forEach((m) => {
          if (!(t.members || []).some((x) => x.id === m.id)) sel.appendChild(new Option(m.name, String(m.id)));
        });
        const invBtn = el('button', 'btn small-btn', 'Invite'); invBtn.type = 'button';
        invBtn.addEventListener('click', async () => {
          if (!sel.value) return;
          const uid = Number(sel.value), uname = sel.options[sel.selectedIndex].text;
          if (window.sct.teamInvite && t.remote) {
            const ir = await window.sct.teamInvite(t.id, uid).catch(() => null);
            if (ir && ir.ok) pushToast({ title: 'Invite Sent', body: 'Invited ' + uname + ' to ' + t.name + '.', timeoutMs: 4000 });
          }
          if (t.room_id && window.sct.voiceManage) await window.sct.voiceManage('invite', { room: t.room_id, user: uid }).catch(() => {});
          t.members = t.members || [];
          if (!t.members.some((x) => x.id === uid)) t.members.push({ id: uid, name: uname });
          saveTempTeams(); renderTeams();
        });
        actRow.appendChild(sel); actRow.appendChild(invBtn);
      } else if (!t.is_member) {
        const reqBtn = el('button', 'btn primary small-btn', t.has_requested ? 'Requested…' : 'Request Join');
        reqBtn.type = 'button'; reqBtn.disabled = !!t.has_requested;
        reqBtn.addEventListener('click', async () => {
          if (!window.sct.teamRequest) return;
          reqBtn.disabled = true;
          const rr = await window.sct.teamRequest(t.id);
          if (rr && rr.ok) {
            t.has_requested = true;
            pushToast({ title: 'Request Sent', body: 'Requested to join ' + t.name + '.', timeoutMs: 3500 });
            renderTeams();
          } else reqBtn.disabled = false;
        });
        actRow.appendChild(reqBtn);
      }
      if (t.room_id && window.VoiceTab && (t.is_member || t.is_owner !== false)) {
        const vBtn = el('button', 'btn primary small-btn', 'Join Voice'); vBtn.type = 'button';
        vBtn.addEventListener('click', () => window.VoiceTab.openRoom(t.room_id));
        actRow.appendChild(vBtn);
      }
      if (t.is_member || t.is_owner !== false) {
        const disBtn = el('button', 'btn danger small-btn', t.is_owner !== false ? 'Disband' : 'Leave'); disBtn.type = 'button';
        disBtn.addEventListener('click', async () => {
          if (window.sct.teamLeave && t.remote) await window.sct.teamLeave(t.id).catch(() => {});
          if (t.room_id && t.is_owner !== false && window.sct.voiceManage) await window.sct.voiceManage('delete', { room: t.room_id }).catch(() => {});
          tempTeams = tempTeams.filter((x) => x.id !== t.id);
          saveTempTeams(); renderTeams();
        });
        actRow.appendChild(disBtn);
      }
      card.appendChild(actRow);
      list.appendChild(card);
    });
  }

  const DIV_PALETTE = ['#00e5a8', '#4da6ff', '#e2a43b', '#a78bfa', '#f472b6', '#34d399', '#fb923c', '#38bdf8'];
  const colorForDiv = (name, explicit) => {
    if (/^#[0-9a-f]{6}$/i.test(String(explicit || ''))) return explicit;
    let h = 0; const s = String(name || 'div');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return DIV_PALETTE[h % DIV_PALETTE.length];
  };

  const rawDivs = (orgLast && orgLast.divisions) || [];
  const rawTeams = (orgLast && orgLast.teams) || [];
  const divs = rawDivs.map((d) => (typeof d === 'string' ? { name: d, color: colorForDiv(d) } : { name: d.name || String(d), color: colorForDiv(d.name || String(d), d.color) }));
  const preTeams = rawTeams.map((pt) => (typeof pt === 'string' ? { name: pt, division: '', color: '' } : pt));

  if (!divs.length && !preTeams.length) {
    divsList.appendChild(el('div', 'muted small', 'No pre-defined divisions or teams loaded from the site yet.'));
  } else {
    const usedTeams = new Set();
    divs.forEach((d) => {
      const card = el('div', 'team-card div-group');
      card.style.setProperty('--div-c', d.color);
      const head = el('div', 'team-card-head');
      head.appendChild(el('strong', '', d.name));
      const badge = el('span', 'div-badge', 'Division');
      head.appendChild(badge);
      card.appendChild(head);

      const childTeams = preTeams.filter((pt) => (pt.division || pt.div || '').toLowerCase() === d.name.toLowerCase());
      if (childTeams.length) {
        const wrap = el('div', 'div-teams-list');
        childTeams.forEach((pt) => {
          usedTeams.add(pt);
          const pill = el('span', 'div-team-pill', pt.name || String(pt));
          pill.style.setProperty('--div-c', /^#[0-9a-f]{6}$/i.test(String(pt.color || '')) ? pt.color : d.color);
          wrap.appendChild(pill);
        });
        card.appendChild(wrap);
      } else {
        card.appendChild(el('div', 'muted small', 'No teams assigned to this division.'));
      }
      divsList.appendChild(card);
    });

    const otherTeams = preTeams.filter((pt) => !usedTeams.has(pt));
    if (otherTeams.length) {
      const card = el('div', 'team-card div-group');
      card.style.setProperty('--div-c', '#8696a8');
      const head = el('div', 'team-card-head');
      head.appendChild(el('strong', '', 'General Teams'));
      head.appendChild(el('span', 'div-badge', 'Org'));
      card.appendChild(head);
      const wrap = el('div', 'div-teams-list');
      otherTeams.forEach((pt) => {
        const c = colorForDiv(pt.name || String(pt), pt.color);
        const pill = el('span', 'div-team-pill', pt.name || String(pt));
        pill.style.setProperty('--div-c', c);
        wrap.appendChild(pill);
      });
      card.appendChild(wrap);
      divsList.appendChild(card);
    }
  }
}

if ($('team-create-form')) {
  $('team-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('team-new-name').value.trim(), activity = $('team-new-act').value.trim();
    if (!name) return;
    const msg = $('teams-msg'); msg.hidden = true;
    let roomId = 0, teamId = 'local_' + Date.now(), remote = false;
    if (window.sct.teamCreate) {
      const tr = await window.sct.teamCreate(name, activity);
      if (tr && !tr.ok && !tr.unsupported) {
        msg.hidden = false; msg.textContent = tr.error || 'Could not create temp team.';
        return;
      }
      if (tr && tr.ok) {
        remote = true;
        teamId = tr.team_id || (tr.team && tr.team.id) || teamId;
        roomId = tr.room || (tr.team && tr.team.room_id) || 0;
        if (Array.isArray(tr.teams)) {
          const localOnly = tempTeams.filter((t) => !t.remote);
          tempTeams = tr.teams.concat(localOnly);
          saveTempTeams();
          $('team-new-name').value = ''; $('team-new-act').value = '';
          pushToast({ title: 'Temp Team Created', body: name + (roomId ? ' · Voice channel ready' : ''), timeoutMs: 4000 });
          renderTeams();
          return;
        }
      }
    }
    if (!roomId && window.sct.voiceManage) {
      const vr = await window.sct.voiceManage('create', { name: name + (activity ? ' (' + activity + ')' : ''), kind: 'ship', max: 0 });
      if (vr && vr.ok && vr.room) roomId = vr.room;
    }
    tempTeams.unshift({ id: teamId, name, activity, room_id: roomId, is_owner: true, remote, members: [] });
    saveTempTeams();
    $('team-new-name').value = ''; $('team-new-act').value = '';
    pushToast({ title: 'Temp Team Created', body: name + (roomId ? ' · Voice channel ready' : ''), timeoutMs: 4000 });
    renderTeams();
  });
}

if (window.sct && window.sct.onSiteUrl) window.sct.onSiteUrl((u) => { const i = $('siteUrl'); if (i && document.activeElement !== i) i.value = u; });

// ---- Stream Deck local server (Setup tab) ----
(function streamDeckInit() {
  if (!window.sct || !window.sct.sdGet) return;
  let cur = null;
  function draw(p) {
    cur = p; $('sdOn').checked = !!p.enabled; $('sdReq').checked = !!p.requireGame;
    $('sdInfo').textContent = p.running ? 'Listening on ' + p.base + (p.keysAvailable ? '' : '. Key sending needs Windows.') : 'Off.';
    const hasDev = Array.isArray(p.devices) && p.devices.length > 0;
    $('sdRevoke').hidden = !hasDev;
    if (!hasDev) $('sdBox').hidden = true;
  }
  async function cfg(patch) {
    const r = await window.sct.sdConfigure(patch);
    if (r.ok) { draw(r.sd); say('sdMsg', '', true); }
    else { say('sdMsg', r.error, false); const g = await window.sct.sdGet(); if (g.ok) draw(g.sd); }
  }
  $('sdOn').addEventListener('change', () => cfg({ enabled: $('sdOn').checked }));
  $('sdReq').addEventListener('change', () => cfg({ requireGame: $('sdReq').checked }));
  $('sdCreate').addEventListener('click', async () => {
    const r = await window.sct.sdToken(); if (!r.ok) return say('sdMsg', r.error, false);
    say('sdMsg', 'New token created. The old one no longer works.', true);
    $('sdToken').value = r.streamdeck.token;
    $('sdBase').textContent = 'Server address: ' + r.streamdeck.base + (r.sd.running ? '' : '  (local server is off: turn it on above)');
    $('sdBox').hidden = false; $('sdToken').select(); draw(r.sd);
  });
  $('sdRevoke').addEventListener('click', async () => {
    const dev = cur && cur.devices && cur.devices[0];
    const r = await window.sct.sdRevoke(dev ? dev.id : '');
    if (r.ok) { $('sdBox').hidden = true; $('sdToken').value = ''; say('sdMsg', 'Token revoked.', true); draw(r.sd); }
  });
  window.sct.onSd((p) => draw(p));
  window.sct.sdGet().then((r) => { if (r.ok) draw(r.sd); });
})();

// ---- game passphrase ----
$('passShow').addEventListener('click', () => { const i = $('passphrase'), show = i.type === 'password'; i.type = show ? 'text' : 'password'; $('passShow').textContent = show ? 'Hide' : 'Show'; $('passShow').setAttribute('aria-pressed', String(show)); });
async function savePassphrase(value) {
  const r = await window.sct.setPassphrase(value); if (!r.ok) return say('passMsg', r.error, false);
  $('passphrase').value = ''; if (r.settings) applySettings(r.settings);
  say('passMsg', value ? (r.warning || 'Saved. Connecting…') : 'Removed.', true);
}
$('savePass').addEventListener('click', () => { const v = $('passphrase').value; if (!v.trim()) return say('passMsg', 'Paste the passphrase from the game first.', false); savePassphrase(v); });
$('clearPass').addEventListener('click', () => savePassphrase(''));
$('passphrase').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('savePass').click(); });

// ---- raw telemetry: every field of the newest frame ----
let rawTimer = null, rawData = null, rawLast = { seq: -1, at: 0 };
const rawOpenPaths = new Set(['frame.header', 'frame.game']);
const RAW_ORDER = ['header', 'game', 'actor', 'vehicle', 'weapons', 'turret', 'events', 'force_feedback'];
function rawOpenTab(open) { clearInterval(rawTimer); rawTimer = null; if (open) { rawPoll(); rawTimer = setInterval(rawPoll, 250); } }
async function rawPoll() { if ($('raw-pause').checked) return; try { rawData = await window.sct.gameRaw(); } catch { return; } rawRender(); }
const isO = (v) => v !== null && typeof v === 'object';
function rawLeaf(k, v) {
  const row = el('div', 'leaf'); row.appendChild(el('span', 'k', k));
  let t, c = 'v';
  if (v === null || v === undefined) { t = 'not set'; c += ' nul'; } else if (typeof v === 'boolean') { t = String(v); c += v ? ' t' : ' f'; }
  else if (typeof v === 'number') t = Math.abs(v) >= 1e30 ? 'n/a' : Number.isInteger(v) ? String(v) : String(Math.round(v * 1e5) / 1e5);
  else { t = String(v); if (/^[A-Z0-9_]+$/.test(t) && t.includes('_')) c += ' e'; }
  row.appendChild(el('span', c, t)); return row;
}
/** Builds the tree. With a filter, only branches whose path contains it (or that have such a child) are kept, and they are opened. */
function rawNode(k, v, path, f) {
  const hit = f && (path.toLowerCase().includes(f));
  if (!isO(v)) return !f || hit ? rawLeaf(k, v) : null;
  const keys = Array.isArray(v) ? v.map((_, i) => String(i)) : Object.keys(v).filter((x) => !x.startsWith('_'));
  const kids = []; for (const kk of keys) { const n = rawNode(kk, v[kk], path + '.' + kk, f); if (n) kids.push(n); }
  if (f && !hit && !kids.length) return null;
  const d = el('details'); d.dataset.path = path; d.open = !!f || rawOpenPaths.has(path);
  const sm = el('summary', null, k); sm.appendChild(el('span', 'cnt', Array.isArray(v) ? '[' + keys.length + ']' : '{' + keys.length + '}')); d.appendChild(sm);
  d.addEventListener('toggle', () => { if (f) return; if (d.open) rawOpenPaths.add(path); else rawOpenPaths.delete(path); });
  kids.forEach((n) => d.appendChild(n)); return d;
}
function rawRender() {
  const d = rawData, empty = $('raw-empty'), tree = $('raw-tree'), ev = $('raw-events');
  const renderRawEvents = (list) => {
    ev.textContent = '';
    if (!list.length) ev.appendChild(el('p', 'muted', 'No events yet. They appear when you spawn, respawn, get downed, die or sit down / stand up.'));
    for (const e of list.slice(0, 50)) ev.appendChild(el('div', 'logrow', new Date(e.t).toLocaleTimeString() + '  ' + e.type + '  (frame ' + e.seq + ')'));
  };
  if (!d || !d.connected || !d.frame) {
    empty.hidden = false; empty.textContent = lastGame.game === 'auth' ? (lastGame.text || 'Enter the game telemetry passphrase in Setup.') : 'No telemetry yet. Start Star Citizen with Game Telemetry turned on and the passphrase saved in Setup.';
    tree.textContent = ''; $('raw-hz').textContent = '– Hz'; $('raw-hz').className = 'pill';
    renderRawEvents((d && d.events) || []);
    return;
  }
  empty.hidden = true; const fr = d.frame, h = fr.header || {};
  const seq = Number(h.sequence) || 0; if (seq !== rawLast.seq) rawLast = { seq, at: Date.now() };
  const stalled = Date.now() - rawLast.at > 1500;      // the game stalls the sequence number when the stream is frozen
  $('raw-hz').textContent = d.hz + ' Hz'; $('raw-hz').className = 'pill ' + (stalled ? 'bad' : 'ok');
  $('raw-seq').textContent = 'seq ' + seq; $('raw-time').textContent = h.game_time_unix_ms ? 'game time ' + new Date(Number(h.game_time_unix_ms)).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : 'game time –';
  const gs = fr.game && fr.game.state ? String(fr.game.state).replace('GAME_STATE_', '') : ''; $('raw-state').textContent = stalled ? 'Stream frozen' : gs; $('raw-state').className = 'pill ' + (stalled ? 'warn' : '');
  const f = $('raw-filter').value.trim().toLowerCase(); const keys = [...RAW_ORDER, ...Object.keys(fr).filter((k) => !RAW_ORDER.includes(k))];
  const frag = document.createDocumentFragment();
  for (const k of keys) {
    const v = fr[k]; if (v === undefined) continue;
    if (v === null) { if (!f) frag.appendChild(el('div', 'absent', k + ' — not present right now')); continue; }
    const n = rawNode(k, v, 'frame.' + k, f); if (n) frag.appendChild(n);
  }
  tree.textContent = ''; tree.appendChild(frag);
  renderRawEvents(d.events || []);
}
$('raw-filter').addEventListener('input', rawRender); $('raw-pause').addEventListener('change', () => { if (!$('raw-pause').checked) rawPoll(); });
$('raw-expand').addEventListener('click', () => { document.querySelectorAll('#raw-tree details').forEach((x) => { x.open = true; if (x.dataset.path) rawOpenPaths.add(x.dataset.path); }); });
$('raw-collapse').addEventListener('click', () => { rawOpenPaths.clear(); document.querySelectorAll('#raw-tree details').forEach((x) => { x.open = false; }); });

// ---- controls: press game actions (one click = one action) ----
let ctlActions = null;
const CTL_STATUS = { ok: ['Sent', 'ok'], rate_limited: ['Too fast', 'warn'], map_inactive: ['Not available now', 'warn'], filtered: ['Blocked by game', 'warn'], unknown_action: ['Not allowed', 'bad'], hold_not_allowed: ['Cannot hold', 'bad'], failed: ['Failed', 'bad'], error: ['Error', 'bad'], unspecified: ['Unknown', 'bad'] };
async function ctlCfgRefresh() {
  const r = await window.sct.cfgActions();
  $('ctl-cfg').textContent = !r.dir ? 'Game folder not found. Choose it in Setup first.' : r.dir + ': actions are ' + (r.status && r.status.enabled ? 'ENABLED in user.cfg' : 'not enabled in user.cfg') + '. You can also switch it on in the game: Options → Comms, FOIP, VR & Head Tracking → Game Telemetry Actions.';
}
async function ctlOpen() { ctlCfgRefresh(); if (!ctlActions) ctlLoad(); }
async function ctlLoad() {
  say('ctl-msg', 'Loading…', true); const r = await window.sct.gameActions();
  if (!r.ok) { ctlActions = null; $('ctl-list').textContent = ''; return say('ctl-msg', r.error, false); }
  ctlActions = r.actions; say('ctl-msg', r.actions.length + ' actions', true); ctlRender();
}
function ctlLog(text, cls) { const row = el('div', 'logrow ' + (cls || ''), ''); row.appendChild(el('span', 't', new Date().toLocaleTimeString())); row.appendChild(document.createTextNode(text)); const log = $('ctl-log'); log.insertBefore(row, log.firstChild); while (log.childNodes.length > 100) log.removeChild(log.lastChild); }
function ctlRender() {
  const box = $('ctl-list'), f = $('ctl-filter').value.trim().toLowerCase(); box.textContent = '';
  if (!ctlActions) return; if (!ctlActions.length) { box.appendChild(el('p', 'muted', 'The game listed no actions. Turn on Game Telemetry Actions and restart the game.')); return; }
  let cat = null;
  for (const a of ctlActions) {
    if (f && !(a.action_name + ' ' + a.category).toLowerCase().includes(f)) continue;
    if (a.category !== cat) { cat = a.category; box.appendChild(el('div', 'act-group', cat || 'Other')); }
    const row = el('div', 'act'), code = el('code', null, a.action_name); row.appendChild(code);
    let hold = null; if (a.holdable) { hold = el('input'); hold.type = 'number'; hold.min = '0'; hold.max = '10000'; hold.step = '100'; hold.placeholder = 'hold ms'; hold.setAttribute('aria-label', 'Hold ' + a.action_name + ' for milliseconds'); row.appendChild(hold); }
    const btn = el('button', 'btn', 'Trigger'); btn.type = 'button'; row.appendChild(btn);
    btn.addEventListener('click', async () => {
      btn.disabled = true; const h = hold && hold.value ? Number(hold.value) : 0;
      const r = await window.sct.gameTrigger(a.action_name, h); const m = CTL_STATUS[r.status] || CTL_STATUS.error;
      btn.textContent = m[0]; btn.className = 'btn ' + m[1]; ctlLog(a.action_name + (h ? ' (hold ' + h + ' ms)' : '') + ' → ' + m[0] + (r.message ? ': ' + r.message : ''), m[1]);
      setTimeout(() => { btn.textContent = 'Trigger'; btn.className = 'btn'; btn.disabled = false; }, 900);
    });
    box.appendChild(row);
  }
}
$('ctl-filter').addEventListener('input', ctlRender); $('ctl-refresh').addEventListener('click', ctlLoad);
$('ctl-cfg-on').addEventListener('click', async () => { const r = await window.sct.cfgActionsSet(true); say('ctl-cfg-msg', r.ok ? 'Enabled. Restart Star Citizen for it to take effect.' : r.error, r.ok); ctlCfgRefresh(); });
$('ctl-cfg-off').addEventListener('click', async () => { const r = await window.sct.cfgActionsSet(false); say('ctl-cfg-msg', r.ok ? 'Disabled.' : r.error, r.ok); ctlCfgRefresh(); });
if (window.StarmapUI && $('starmap')) window.StarmapUI.init($('starmap'));
