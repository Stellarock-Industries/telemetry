'use strict';
// Voice tab: LiveKit rooms the site lets this member join, push-to-talk / open mic, a text chat per room, and leader tools.
// All DOM is built with textContent / createElement. The site decides who may join; this page only ever gets a short-lived token.
(() => {
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; };
  const LK = () => window.LivekitClient;
  const store = {
    get(k, d) { try { const v = localStorage.getItem('voice.' + k); return v === null ? d : v; } catch { return d; } },
    set(k, v) { try { localStorage.setItem('voice.' + k, v); } catch { /* storage unavailable */ } },
  };
  const KEY_NAMES = { Backquote: '`', Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt', Mouse4: 'Mouse 4 (back)', Mouse5: 'Mouse 5 (forward)', CapsLock: 'Caps Lock', Tab: 'Tab' };
  const keyName = (c) => KEY_NAMES[c] || String(c).replace(/^Key/, '').replace(/^Digit/, '');

  let open = false, rooms = [], canManage = false, cur = 0, ready = true;
  let conn = null;                       // { room: LiveKit Room, id, name }
  let mode = store.get('mode', 'ptt') === 'open' ? 'open' : 'ptt', pttKey = store.get('key', 'KeyV'), micId = store.get('mic', ''), muted = false, binding = false;
  let globalPtt = false, pttWhy = '', talking = false, lastMsg = 0, seen = {}, busy = false;
  let members = [], listTimer = null, msgTimer = null, findTimer = null, confirmDelete = false;

  const note = (text) => { const n = $('voice-msg'); n.hidden = !text; n.textContent = text || ''; };
  const chatErr = (t) => { const e = $('voice-err'); e.hidden = !t; e.textContent = t || ''; };
  const roomById = (id) => rooms.find((r) => r.id === id);

  // ---------- rooms list ----------
  function drawRooms() {
    const box = $('voice-rooms'); box.textContent = '';
    rooms.forEach((r) => {
      const b = el('button', 'chat-ch' + (r.id === cur ? ' active' : ''), '🔊 ' + r.name); b.type = 'button';
      const right = el('span', 'voice-live', r.live ? String(r.live) + (r.max ? '/' + r.max : '') : (r.max ? '0/' + r.max : ''));
      b.appendChild(right); b.addEventListener('click', () => selectRoom(r.id)); box.appendChild(b);
    });
    if (!rooms.length) box.appendChild(el('p', 'muted small voice-empty', canManage ? 'No rooms yet. Create one below.' : 'You have not been added to any voice rooms yet. Ask a leader.'));
    $('voice-new').hidden = !canManage;
    const live = conn ? 1 : 0, vc = $('voiceCount'); vc.hidden = !live; vc.textContent = live ? '●' : '';
  }
  async function loadRooms() {
    const r = await window.sct.voiceRooms();
    if (!r.ok) { note(r.error); return; }
    note(r.ready ? '' : (r.can_manage ? 'Voice is not set up yet. Add the LiveKit address, key and secret in the website under Admin → Configuration → Voice rooms.' : 'Voice rooms are not set up on the website yet. Ask a leader.'));
    rooms = r.rooms || []; canManage = !!r.can_manage; ready = !!r.ready;
    if (cur && !roomById(cur)) { cur = 0; if (!conn) $('voice-main').hidden = true; }
    drawRooms(); if (cur) drawHeader();
  }

  // ---------- one room ----------
  function selectRoom(id) {
    if (conn && conn.id !== id) { note('Leave the voice channel you are in before switching rooms.'); return; }
    cur = id; lastMsg = 0; seen = {}; $('voice-log').textContent = ''; chatErr(''); confirmDelete = false; $('voice-main').hidden = false;
    drawRooms(); drawHeader(); drawPeople(); loadMsgs(true); if (canManage) loadMembers();
  }
  function drawHeader() {
    const r = roomById(cur); if (!r) return;
    const inCall = !!conn && conn.id === cur;
    $('voice-title').textContent = r.name; $('voice-sub').textContent = (r.max ? 'Limit ' + r.max + ' · ' : '') + r.members + ' member' + (r.members === 1 ? '' : 's') + (r.live ? ' · ' + r.live + ' in voice' : '');
    $('voice-join').hidden = inCall; $('voice-leave').hidden = !inCall; $('voice-join').disabled = !ready;
    $('voice-controls').hidden = !inCall; $('voice-mute').hidden = !inCall || mode !== 'open';
    $('voice-key').hidden = mode !== 'ptt'; $('voice-key').textContent = binding ? 'Press a key…' : 'Key: ' + keyName(pttKey);
    $('voice-mode').value = mode;
    $('voice-admin').hidden = !r.can_manage;
    if (r.can_manage && document.activeElement !== $('voice-rename')) $('voice-rename').value = r.name;
    if (r.can_manage && document.activeElement !== $('voice-limit')) $('voice-limit').value = r.max;
    $('voice-delete').textContent = confirmDelete ? 'Click again to delete' : 'Delete room';
    hint();
  }
  function hint() {
    const h = $('voice-hint'); if (!conn || conn.id !== cur) { h.textContent = ''; return; }
    if (mode === 'open') { h.textContent = muted ? 'Open mic. You are muted.' : 'Open mic. Everyone in the room can hear you.'; return; }
    h.textContent = globalPtt ? 'Hold ' + keyName(pttKey) + ' to talk. It works in any window. If it stops working in the game, the game is running as administrator: run this app as administrator too.' : 'Hold ' + keyName(pttKey) + ' to talk. This only works while this window has focus, because the global key hook could not start' + (pttWhy ? ' (' + pttWhy + ')' : '') + '. Open mic works everywhere.';
  }

  // ---------- participants ----------
  function uidOf(identity) { const m = /^u(\d+)$/.exec(identity || ''); return m ? Number(m[1]) : 0; }
  function drawPeople() {
    const box = $('voice-people'); box.textContent = '';
    if (!conn || conn.id !== cur) { const r = roomById(cur); if (r && r.live) box.appendChild(el('p', 'muted small', r.live + ' in voice right now. Join to hear them.')); return; }
    const room = conn.room, list = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    list.forEach((p) => {
      const local = p === room.localParticipant, row = el('div', 'voice-person' + (p.isSpeaking ? ' speaking' : '') + (!p.isMicrophoneEnabled ? ' muted' : ''));
      row.appendChild(el('span', 'voice-dot')); row.appendChild(el('span', 'voice-name', (p.name || p.identity) + (local ? ' (you)' : '')));
      row.appendChild(el('span', 'voice-state muted small', p.isMicrophoneEnabled ? '' : 'muted'));
      if (canManage && !local) {
        const m = el('button', 'btn small-btn', 'Mute'); m.type = 'button'; m.addEventListener('click', () => modAct('mute', p));
        const k = el('button', 'btn small-btn danger', 'Remove'); k.type = 'button'; k.addEventListener('click', () => modAct('kick', p));
        row.appendChild(m); row.appendChild(k);
      }
      box.appendChild(row);
    });
  }
  async function modAct(action, p) {
    const r = await window.sct.voiceManage(action, { room: conn.id, user: uidOf(p.identity) });
    if (!r.ok) note(r.error); else if (action === 'mute' && !r.muted) note((p.name || 'They') + ' has no microphone on right now.');
  }

  // ---------- joining, leaving, microphone ----------
  async function micDevices() {
    const sel = $('voice-mic'); sel.textContent = '';
    let devs = []; try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications'); } catch { /* no access yet */ }
    if (!devs.length) { sel.appendChild(new Option('Default microphone', '')); return; }
    devs.forEach((d, i) => sel.appendChild(new Option(d.label || 'Microphone ' + (i + 1), d.deviceId)));
    if (devs.some((d) => d.deviceId === micId)) sel.value = micId;
  }
  function micSet(on) {
    if (!conn) return Promise.resolve();
    const lp = conn.room.localParticipant, pub = lp.getTrackPublication(LK().Track.Source.Microphone);
    if (on) { if (!pub || !pub.track) return lp.setMicrophoneEnabled(true, micId ? { deviceId: micId } : undefined).catch(micFail); if (pub.isMuted) return pub.track.unmute(); }
    else if (pub && pub.track && !pub.isMuted) return pub.track.mute();
    return Promise.resolve();
  }
  function micFail(e) { note('Could not use the microphone: ' + ((e && e.message) || 'permission denied') + '. Check Windows Settings → Privacy → Microphone.'); }
  const wantMic = () => (mode === 'open' ? !muted : talking);
  const syncMic = () => micSet(wantMic()).then(() => { drawPeople(); drawHeader(); });

  async function join() {
    if (conn || busy) return; busy = true; $('voice-join').disabled = true; note('');
    try {
      if (!LK()) { note('The voice library did not load. Reinstall the app.'); return; }
      const j = await window.sct.voiceJoin(cur); if (!j.ok) { note(j.error); return; }
      const { Room, RoomEvent, Track } = LK();
      const room = new Room({ adaptiveStream: false, dynacast: false, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const redraw = () => { drawPeople(); drawRooms(); };
      room.on(RoomEvent.ParticipantConnected, redraw).on(RoomEvent.ParticipantDisconnected, redraw).on(RoomEvent.ActiveSpeakersChanged, drawPeople)
        .on(RoomEvent.TrackMuted, drawPeople).on(RoomEvent.TrackUnmuted, drawPeople).on(RoomEvent.LocalTrackPublished, drawPeople)
        .on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) { const a = track.attach(); a.hidden = true; $('voice-audio').parentNode.appendChild(a); a.dataset.voiceTrack = '1'; } })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((a) => a.remove()))
        .on(RoomEvent.Disconnected, (reason) => { const mine = conn && conn.room === room; cleanup(); if (mine) note(reason === LK().DisconnectReason.PARTICIPANT_REMOVED ? 'A leader removed you from the room.' : (reason === LK().DisconnectReason.ROOM_DELETED ? 'This room was deleted.' : 'Disconnected from voice.')); });
      await room.connect(j.url, j.token);
      conn = { room, id: cur, name: j.name }; talking = false; muted = false;
      await micDevices();
      await startPtt();
      if (mode === 'open') await micSet(true);
      else { await micSet(true).catch(() => {}); await micSet(false); }      // publish once, then keep it muted until the key is held
      drawHeader(); drawPeople(); drawRooms();
    } catch (e) { note('Could not join: ' + ((e && e.message) || e)); cleanup(); }
    finally { busy = false; $('voice-join').disabled = !ready; }
  }
  async function startPtt() {
    if (mode !== 'ptt') { await window.sct.pttSet(false); globalPtt = false; return; }
    const r = await window.sct.pttSet(true, pttKey); globalPtt = !!(r.ok && r.global); pttWhy = (r.ok && !r.global && r.why) || '';
    if (!r.ok) note(r.error);
  }
  function cleanup() {
    const c = conn; conn = null; talking = false; globalPtt = false;
    window.sct.voiceLeave().catch(() => {});
    document.querySelectorAll('audio[data-voice-track]').forEach((a) => a.remove());
    if (c) { try { c.room.disconnect(); } catch { /* already gone */ } }
    drawHeader(); drawPeople(); drawRooms();
  }
  $('voice-join').addEventListener('click', join);
  $('voice-leave').addEventListener('click', cleanup);
  $('voice-mute').addEventListener('click', () => { muted = !muted; $('voice-mute').textContent = muted ? 'Unmute' : 'Mute'; syncMic(); });
  $('voice-mic').addEventListener('change', async (e) => {
    micId = e.target.value; store.set('mic', micId);
    if (conn) { try { await conn.room.switchActiveDevice('audioinput', micId || 'default'); } catch (err) { micFail(err); } }
  });
  $('voice-mode').addEventListener('change', async (e) => {
    mode = e.target.value === 'open' ? 'open' : 'ptt'; store.set('mode', mode); muted = false; talking = false; $('voice-mute').textContent = 'Mute';
    if (conn) { await startPtt(); await syncMic(); } drawHeader();
  });

  // ---------- push-to-talk key ----------
  $('voice-key').addEventListener('click', () => { binding = true; drawHeader(); $('voice-key').focus(); });
  const finishBind = (code) => {
    binding = false; if (code && code !== 'Escape') { pttKey = code; store.set('key', code); }
    if (conn && mode === 'ptt') startPtt().then(drawHeader); else drawHeader();
  };
  // Only a box you type in blocks the key. A dropdown (microphone, mode) keeps focus after you pick from it and must not.
  const typing = () => { const a = document.activeElement; if (!a) return false; if (a.isContentEditable || a.tagName === 'TEXTAREA') return true;
    return a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image)$/i.test(a.type || 'text'); };
  const localPtt = () => conn && mode === 'ptt' && !globalPtt;          // the global hook handles the key when it is available
  const pttDown = () => { if (!talking) { talking = true; syncMic(); } };
  const pttUp = () => { if (talking) { talking = false; syncMic(); } };
  const mouseName = (b) => (b === 3 ? 'Mouse4' : (b === 4 ? 'Mouse5' : ''));
  window.addEventListener('keydown', (e) => {
    if (binding) { e.preventDefault(); finishBind(e.code); return; }
    if (!localPtt() || e.repeat || e.code !== pttKey || typing()) return;
    if (e.target && e.target.tagName === 'SELECT') e.preventDefault();  // don't let the key change the dropdown's choice
    pttDown();
  }, true);
  window.addEventListener('keyup', (e) => { if (!binding && localPtt() && e.code === pttKey) pttUp(); }, true);
  window.addEventListener('mousedown', (e) => {
    const name = mouseName(e.button); if (!name) return;
    if (binding) { e.preventDefault(); finishBind(name); return; }
    if (localPtt() && name === pttKey) { e.preventDefault(); pttDown(); }
  }, true);
  window.addEventListener('mouseup', (e) => { if (!binding && localPtt() && mouseName(e.button) === pttKey) { e.preventDefault(); pttUp(); } }, true);
  window.addEventListener('auxclick', (e) => { if (mouseName(e.button) && (binding || pttKey === mouseName(e.button))) e.preventDefault(); }, true);  // side buttons mean back/forward otherwise
  window.addEventListener('blur', () => { if (talking && !globalPtt) { talking = false; syncMic(); } });
  window.sct.onPtt((p) => { if (!conn || mode !== 'ptt') return; talking = p === 'down'; syncMic(); });

  // ---------- text chat ----------
  function addMsg(m) {
    if (seen[m.id]) return; seen[m.id] = 1; lastMsg = Math.max(lastMsg, m.id);
    const row = el('div', 'chat-msg'), head = el('div', 'chat-meta');
    head.appendChild(el('strong', 'chat-name', m.name)); head.appendChild(el('span', 'chat-time', new Date(m.at * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })));
    row.appendChild(head); row.appendChild(el('div', 'chat-body', m.body)); $('voice-log').appendChild(row);
  }
  async function loadMsgs(first) {
    if (!cur || !open) return; const id = cur;
    const r = await window.sct.voiceMessages(id, lastMsg); if (id !== cur) return;
    if (!r.ok) { chatErr(r.error); return; } chatErr('');
    const log = $('voice-log'), stick = first || log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    (r.messages || []).forEach(addMsg); if (stick) log.scrollTop = log.scrollHeight;
  }
  $('voice-form').addEventListener('submit', async (e) => {
    e.preventDefault(); const inp = $('voice-input'), body = inp.value.trim(); if (!body || !cur) return; $('voice-send').disabled = true; chatErr('');
    const r = await window.sct.voiceSend(cur, body); $('voice-send').disabled = false;
    if (!r.ok) { chatErr(r.error); return; } inp.value = ''; addMsg(r.message); $('voice-log').scrollTop = $('voice-log').scrollHeight;
  });
  $('voice-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('voice-form').requestSubmit(); } });

  // ---------- leader tools ----------
  const chip = (text, label, fn, cls) => { const c = el('span', 'voice-chip' + (cls ? ' ' + cls : '')); c.appendChild(el('span', '', text)); const b = el('button', 'voice-chip-btn', label); b.type = 'button'; b.addEventListener('click', fn); c.appendChild(b); return c; };
  async function manage(action, params) { const r = await window.sct.voiceManage(action, params); if (!r.ok) note(r.error); return r; }
  async function loadMembers() {
    const r = await manage('members', { room: cur }); if (!r.ok) return; members = r.members || [];
    const box = $('voice-members'); box.textContent = '';
    if (!members.length) box.appendChild(el('span', 'muted small', 'Nobody has been added yet. Leaders can always join.'));
    members.forEach((m) => box.appendChild(chip(m.name, '×', async () => { await manage('remove', { room: cur, user: m.id }); loadMembers(); loadRooms(); })));
    findMembers();
  }
  async function findMembers() {
    const q = $('voice-find').value.trim(), box = $('voice-cands'); box.textContent = ''; if (!q) return;
    const r = await manage('candidates', { room: cur, q }); if (!r.ok) return;
    const inRoom = new Set(members.map((m) => m.id));
    (r.members || []).filter((m) => !inRoom.has(m.id)).forEach((m) => box.appendChild(chip(m.name, '+ Add', async () => { await manage('add', { room: cur, users: [m.id] }); $('voice-find').value = ''; loadMembers(); loadRooms(); }, 'add')));
    if (!box.firstChild) box.appendChild(el('span', 'muted small', 'No matching members to add.'));
  }
  $('voice-find').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(findMembers, 250); });
  $('voice-rename-go').addEventListener('click', async () => { const r = await manage('rename', { room: cur, name: $('voice-rename').value }); if (r.ok) loadRooms(); });
  $('voice-limit-go').addEventListener('click', async () => { const r = await manage('limit', { room: cur, max: Number($('voice-limit').value) || 0 }); if (r.ok) loadRooms(); });
  $('voice-delete').addEventListener('click', async () => {
    if (!confirmDelete) { confirmDelete = true; drawHeader(); setTimeout(() => { confirmDelete = false; if (cur) drawHeader(); }, 4000); return; }
    const id = cur; confirmDelete = false; const r = await manage('delete', { room: id });
    if (r.ok) { if (conn && conn.id === id) cleanup(); cur = 0; $('voice-main').hidden = true; loadRooms(); }
  });
  $('voice-new').addEventListener('submit', async (e) => {
    e.preventDefault(); const name = $('voice-new-name').value.trim(); if (!name) return;
    const r = await manage('create', { name, max: Number($('voice-new-max').value) || 0 });
    if (r.ok) { $('voice-new-name').value = ''; $('voice-new-max').value = ''; await loadRooms(); selectRoom(r.room); }
  });

  // ---------- only talk to the site while the tab is open (or while in a call) ----------
  function poll() {
    clearInterval(listTimer); clearInterval(msgTimer);
    if (!open) return;
    listTimer = setInterval(() => loadRooms().catch(() => {}), 6000); msgTimer = setInterval(() => loadMsgs(false).catch(() => {}), 3000);
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
    open = b.dataset.tab === 'voice'; poll();
    if (open) { loadRooms().then(() => { if (!cur && rooms.length) selectRoom(rooms[0].id); else if (cur) loadMsgs(false); }).catch(() => {}); }
  }));
  window.addEventListener('beforeunload', () => { try { if (conn) conn.room.disconnect(); } catch { /* closing */ } });
  $('voice-key').textContent = 'Key: ' + keyName(pttKey); $('voice-mode').value = mode;
})();
