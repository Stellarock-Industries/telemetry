'use strict';
// Voice tab: LiveKit voice channels the site lets this member join, with a text chat per channel and leader tools.
//  - Ship channels: any member makes one and anyone can join. You are in at most one at a time (joining another switches).
//  - The command channel (chain-of-command ranks) is separate: you can be in it and a ship channel at once.
//  - Two push-to-talk keys: one talks in the ship channel, the other in command. Holding the command key mutes you in the ship channel.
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
  const SLOTS = ['ship', 'cmd'];
  const slotOf = (r) => (r && r.kind === 'command' ? 'cmd' : 'ship');

  let open = false, rooms = [], canManage = false, canCommand = false, cur = 0, ready = true;
  const conns = { ship: null, cmd: null };          // { room: LiveKit Room, id, name } per slot
  const keys = { ship: store.get('key', 'KeyV'), cmd: store.get('cmdkey', 'KeyB') };
  const held = { ship: false, cmd: false };
  let mode = store.get('mode', 'ptt') === 'open' ? 'open' : 'ptt', micId = store.get('mic', ''), muted = false, binding = '';
  let globalPtt = false, pttWhy = '', lastMsg = 0, seen = {}, busy = false;
  let listTimer = null, msgTimer = null, confirmDelete = false;

  // ---------- sounds ----------
  const SFX = { 'blip-low': 'sfx/blip-low.wav', 'blip-mid': 'sfx/blip-mid.wav', 'blip-high': 'sfx/blip-high.wav', 'blip-double': 'sfx/blip-double.wav', 'chime-up': 'sfx/chime-up.wav', 'chime-down': 'sfx/chime-down.wav', 'alert-cmd': 'sfx/alert-cmd.wav' };
  const SND_LABELS = { off: 'Off', 'blip-low': 'Low blip', 'blip-mid': 'Mid blip', 'blip-high': 'High blip', 'blip-double': 'Double blip', 'chime-up': 'Chime up', 'chime-down': 'Chime down', 'alert-cmd': 'Alert' };
  const SND_DEFAULTS = { 'ptt.ship': 'blip-low', 'ptt.cmd': 'blip-high', 'cmd-tx': 'alert-cmd', join: 'chime-up', leave: 'chime-down' };
  const sndPool = {};
  const sndVol = () => Math.max(0, Math.min(100, Number(store.get('snd.vol', '70')))) / 100;
  const sndOn = () => store.get('snd.on', '1') === '1';
  function playSound(key) {
    if (!sndOn()) return;
    const id = store.get('snd.' + key, SND_DEFAULTS[key]);
    if (!id || id === 'off' || !SFX[id]) return;
    try {
      let a = sndPool[id]; if (!a) { a = new Audio(SFX[id]); sndPool[id] = a; }
      const p = a.cloneNode(); p.volume = sndVol(); p.play().catch(() => {});
    } catch { /* audio unavailable in this window */ }
  }

  const note = (text) => { const n = $('voice-msg'); n.hidden = !text; n.textContent = text || ''; };
  const chatErr = (t) => { const e = $('voice-err'); e.hidden = !t; e.textContent = t || ''; };
  const roomById = (id) => rooms.find((r) => r.id === id);
  const connFor = (id) => SLOTS.map((s) => conns[s]).find((c) => c && c.id === id) || null;
  const anyConn = () => !!(conns.ship || conns.cmd);

  // ---------- channel list ----------
  function drawRooms() {
    const box = $('voice-rooms'); box.textContent = '';
    const groups = [['command', 'Command'], ['ship', 'Ship channels']];
    groups.forEach(([kind, title]) => {
      const list = rooms.filter((r) => r.kind === kind);
      if (!list.length && kind !== 'ship') return;
      box.appendChild(el('div', 'voice-group', title));
      list.forEach((r) => {
        const b = el('button', 'chat-ch' + (r.id === cur ? ' active' : ''), (kind === 'command' ? '⭐ ' : '🔊 ') + r.name); b.type = 'button';
        if (connFor(r.id)) b.appendChild(el('span', 'voice-in', '● in'));
        b.appendChild(el('span', 'voice-live', r.live ? String(r.live) + (r.max ? '/' + r.max : '') : (r.max ? '0/' + r.max : '')));
        b.addEventListener('click', () => selectRoom(r.id)); box.appendChild(b);
      });
      if (!list.length) box.appendChild(el('p', 'muted small voice-empty', 'No ship channels yet. Make one below.'));
    });
    $('voice-new').hidden = !ready;
    const n = (conns.ship ? 1 : 0) + (conns.cmd ? 1 : 0), vc = $('voiceCount'); vc.hidden = !n; vc.textContent = n ? '●' : '';
    drawNow();
  }
  /** "You're in" box: each channel you're connected to, its key, and a Leave button. */
  function drawNow() {
    const box = $('voice-now'); box.textContent = ''; box.hidden = !anyConn();
    SLOTS.forEach((slot) => {
      const c = conns[slot]; if (!c) return;
      const talking = slot === 'cmd' ? held.cmd : (mode === 'open' ? !muted && !held.cmd : held.ship && !held.cmd);
      const row = el('div', 'voice-now-row' + (talking ? ' talking' : ''));
      row.appendChild(el('span', '', (slot === 'cmd' ? '⭐ ' : '🔊 ') + c.name));
      row.appendChild(el('kbd', '', slot === 'ship' && mode === 'open' ? (muted ? 'muted' : 'open mic') : keyName(keys[slot])));
      const b = el('button', 'btn small-btn', 'Leave'); b.type = 'button'; b.addEventListener('click', () => leave(slot)); row.appendChild(b);
      box.appendChild(row);
    });
  }
  async function loadRooms() {
    const r = await window.sct.voiceRooms();
    if (!r.ok) { note(r.error); return; }
    note(r.ready ? '' : (r.can_manage ? 'Voice is not set up yet. Add the LiveKit address, key and secret in the website under Admin → Configuration → Voice rooms.' : 'Voice rooms are not set up on the website yet. Ask a leader.'));
    rooms = (r.rooms || []).map((x) => Object.assign({}, x, { kind: ['ship', 'command'].includes(x.kind) ? x.kind : 'ship', can_edit: x.can_edit === undefined ? !!x.can_manage : !!x.can_edit })); canManage = !!r.can_manage; canCommand = !!r.can_command; ready = !!r.ready;
    if (cur && !roomById(cur)) { cur = 0; $('voice-main').hidden = true; }
    drawRooms(); if (cur) drawHeader();
  }

  // ---------- one channel ----------
  function selectRoom(id) {
    cur = id; lastMsg = 0; seen = {}; $('voice-log').textContent = ''; chatErr(''); confirmDelete = false; $('voice-main').hidden = false;
    drawRooms(); drawHeader(); drawPeople(); loadMsgs(true);
  }
  function drawHeader() {
    const r = roomById(cur); if (!r) return;
    const inThis = !!connFor(cur), slot = slotOf(r), other = conns[slot] && !inThis;
    $('voice-title').textContent = r.name;
    $('voice-sub').textContent = (r.kind === 'command' ? 'Command channel · ' : 'Ship channel · ') + (r.max ? 'Limit ' + r.max + ' · ' : '')
      + (r.live ? r.live + ' in voice' : 'nobody in voice');
    $('voice-join').hidden = inThis; $('voice-leave').hidden = !inThis; $('voice-join').disabled = !ready || busy;
    $('voice-join').textContent = r.kind === 'command' ? 'Join command' : (other ? 'Switch to this channel' : 'Join voice');
    $('voice-controls').hidden = !anyConn(); $('voice-mute').hidden = !conns.ship || mode !== 'open';
    $('voice-key').hidden = mode !== 'ptt'; $('voice-key').textContent = binding === 'ship' ? 'Press a key…' : 'Ship key: ' + keyName(keys.ship);
    $('voice-cmd-key').hidden = !canCommand; $('voice-cmd-key').textContent = binding === 'cmd' ? 'Press a key…' : 'Command key: ' + keyName(keys.cmd);
    $('voice-mode').value = mode;
    $('voice-admin').hidden = !r.can_edit;
    $('voice-admin-title').textContent = r.can_manage ? 'Leader tools' : 'Your channel';
    $('voice-delete').hidden = r.kind === 'command';
    if ($('voice-lock-btn')) { $('voice-lock-btn').hidden = r.kind === 'command'; $('voice-lock-btn').textContent = r.locked ? 'Unlock' : 'Lock'; }
    if ($('voice-invite-only-btn')) { $('voice-invite-only-btn').hidden = r.kind === 'command'; $('voice-invite-only-btn').textContent = r.invite_only ? 'Set Public' : 'Set Invite-Only'; }
    if ($('voice-invite-box')) $('voice-invite-box').hidden = r.kind === 'command';
    if (document.activeElement !== $('voice-rename')) $('voice-rename').value = r.name;
    if (document.activeElement !== $('voice-limit')) $('voice-limit').value = r.max;
    $('voice-delete').textContent = confirmDelete ? 'Click again to delete' : 'Delete channel';
    hint();
  }
  function hint() {
    const h = $('voice-hint'); if (!anyConn()) { h.textContent = ''; return; }
    const parts = [];
    if (conns.ship) parts.push(mode === 'open' ? (muted ? 'Open mic in ' + conns.ship.name + ': you are muted.' : 'Open mic in ' + conns.ship.name + '.') : 'Hold ' + keyName(keys.ship) + ' to talk in ' + conns.ship.name + '.');
    if (conns.cmd) parts.push('Hold ' + keyName(keys.cmd) + ' to talk to command' + (conns.ship ? ' (your ship channel can\'t hear you while you do).' : '.'));
    const needsKey = conns.cmd || (conns.ship && mode === 'ptt');
    if (needsKey) parts.push(globalPtt ? 'Keys work in any window. If they stop working in the game, the game is running as administrator: run this app as administrator too.'
      : 'Keys only work while this window has focus, because the global key hook could not start' + (pttWhy ? ' (' + pttWhy + ')' : '') + '.');
    h.textContent = parts.join(' ');
  }

  // ---------- participants ----------
  function uidOf(identity) { const m = /^u(\d+)$/.exec(identity || ''); return m ? Number(m[1]) : 0; }
  function drawPeople() {
    const box = $('voice-people'); box.textContent = ''; const c = connFor(cur);
    if (!c) { const r = roomById(cur); if (r && r.live) box.appendChild(el('p', 'muted small', r.live + ' in voice right now. Join to hear them.')); return; }
    const room = c.room, list = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    list.forEach((p) => {
      const local = p === room.localParticipant, row = el('div', 'voice-person' + (p.isSpeaking ? ' speaking' : '') + (!p.isMicrophoneEnabled ? ' muted' : ''));
      row.appendChild(el('span', 'voice-dot')); row.appendChild(el('span', 'voice-name', (p.name || p.identity) + (local ? ' (you)' : '')));
      row.appendChild(el('span', 'voice-state muted small', p.isMicrophoneEnabled ? '' : 'muted'));
      if (canManage && !local) {
        const m = el('button', 'btn small-btn', 'Mute'); m.type = 'button'; m.addEventListener('click', () => modAct(c.id, 'mute', p));
        const k = el('button', 'btn small-btn danger', 'Remove'); k.type = 'button'; k.addEventListener('click', () => modAct(c.id, 'kick', p));
        row.appendChild(m); row.appendChild(k);
      }
      box.appendChild(row);
    });
  }
  async function modAct(roomId, action, p) {
    const r = await window.sct.voiceManage(action, { room: roomId, user: uidOf(p.identity) });
    if (!r.ok) note(r.error); else if (action === 'mute' && !r.muted) note((p.name || 'They') + ' has no microphone on right now.');
  }

  // ---------- microphone ----------
  async function micDevices() {
    const sel = $('voice-mic'); sel.textContent = '';
    let devs = []; try { devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications'); } catch { /* no access yet */ }
    if (!devs.length) { sel.appendChild(new Option('Default microphone', '')); return; }
    devs.forEach((d, i) => sel.appendChild(new Option(d.label || 'Microphone ' + (i + 1), d.deviceId)));
    if (devs.some((d) => d.deviceId === micId)) sel.value = micId;
  }
  function micSet(c, on) {
    if (!c) return Promise.resolve();
    const lp = c.room.localParticipant, pub = lp.getTrackPublication(LK().Track.Source.Microphone);
    if (on) { if (!pub || !pub.track) return lp.setMicrophoneEnabled(true, micId ? { deviceId: micId } : undefined).catch(micFail); if (pub.isMuted) return pub.track.unmute(); }
    else if (pub && pub.track && !pub.isMuted) return pub.track.mute();
    return Promise.resolve();
  }
  function micFail(e) { note('Could not use the microphone: ' + ((e && e.message) || 'permission denied') + '. Check Windows Settings → Privacy → Microphone.'); }
  /** Who should hear you right now. The command key takes priority: while it is held the ship channel doesn't hear you. */
  const wants = () => ({ cmd: held.cmd, ship: !held.cmd && (mode === 'open' ? !muted : held.ship) });
  const syncMic = () => { const w = wants(); return Promise.all([micSet(conns.ship, w.ship), micSet(conns.cmd, w.cmd)]).then(() => { drawPeople(); drawHeader(); drawNow(); }); };

  // ---------- joining and leaving ----------
  async function join() {
    const r = roomById(cur); if (!r || connFor(r.id) || busy) return;
    const slot = slotOf(r); busy = true; $('voice-join').disabled = true; note('');
    try {
      if (!LK()) { note('The voice library did not load. Reinstall the app.'); return; }
      const j = await window.sct.voiceJoin(r.id); if (!j.ok) { note(j.error); return; }
      if (conns[slot]) await leave(slot, true);           // one ship channel at a time: joining another switches
      const { Room, RoomEvent, Track } = LK();
      const room = new Room({ adaptiveStream: false, dynacast: false, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      const redraw = () => { drawPeople(); drawRooms(); };
      let cmdTalking = false;
      room.on(RoomEvent.ParticipantConnected, () => { playSound('join'); redraw(); }).on(RoomEvent.ParticipantDisconnected, () => { playSound('leave'); redraw(); })
        .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
          drawPeople();
          if (slot !== 'cmd') return;
          const remoteTalking = speakers.some((p) => !p.isLocal);
          if (remoteTalking && !cmdTalking) playSound('cmd-tx');
          cmdTalking = remoteTalking;
        })
        .on(RoomEvent.TrackMuted, drawPeople).on(RoomEvent.TrackUnmuted, drawPeople).on(RoomEvent.LocalTrackPublished, drawPeople)
        .on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) { const a = track.attach(); a.hidden = true; $('voice-audio').parentNode.appendChild(a); a.dataset.voiceTrack = slot; } })
        .on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((a) => a.remove()))
        .on(RoomEvent.Disconnected, (reason) => {
          if (!conns[slot] || conns[slot].room !== room) return;
          const name = conns[slot].name; leave(slot);
          note(reason === LK().DisconnectReason.PARTICIPANT_REMOVED ? 'A leader removed you from ' + name + '.' : (reason === LK().DisconnectReason.ROOM_DELETED ? name + ' was closed.' : 'Disconnected from ' + name + '.'));
        });
      await room.connect(j.url, j.token);
      conns[slot] = { room, id: r.id, name: j.name || r.name }; held[slot] = false; if (slot === 'ship') muted = false;
      playSound('join');
      await micDevices();
      await startPtt();
      await micSet(conns[slot], true).catch(() => {});      // publish once so the first key press is instant...
      await syncMic();                                     // ...then back to what the keys / mode say
      drawHeader(); drawPeople(); drawRooms();
    } catch (e) { note('Could not join: ' + ((e && e.message) || e)); }
    finally { busy = false; drawHeader(); }
  }
  /** Leave one slot. switching: we're about to join another channel in the same slot, so keep the voice server allowed and let join() reset the keys. */
  async function leave(slot, switching) {
    const c = conns[slot]; conns[slot] = null; held[slot] = false;
    if (c) playSound('leave');
    document.querySelectorAll('audio[data-voice-track="' + slot + '"]').forEach((a) => a.remove());
    if (c) { try { c.room.disconnect(); } catch { /* already gone */ } }
    if (!switching) { if (!anyConn()) { globalPtt = false; window.sct.voiceLeave().catch(() => {}); } else await startPtt(); }
    drawHeader(); drawPeople(); drawRooms();
  }
  /** Tell the key hook which keys matter right now: the ship key (push-to-talk mode) and the command key, for the slots you're in. */
  async function startPtt() {
    const want = {}; if (conns.ship && mode === 'ptt') want.ship = keys.ship; if (conns.cmd) want.cmd = keys.cmd;
    if (!want.ship && !want.cmd) { await window.sct.pttSet(false); globalPtt = false; return; }
    const r = await window.sct.pttSet(true, want); globalPtt = !!(r.ok && r.global); pttWhy = (r.ok && !r.global && r.why) || '';
    if (!r.ok) note(r.error);
  }
  $('voice-join').addEventListener('click', join);
  $('voice-leave').addEventListener('click', () => { const r = roomById(cur); const c = connFor(cur); if (c) leave(conns.cmd === c ? 'cmd' : 'ship'); else if (r) leave(slotOf(r)); });
  $('voice-mute').addEventListener('click', () => { muted = !muted; $('voice-mute').textContent = muted ? 'Unmute' : 'Mute'; syncMic(); });
  $('voice-mic').addEventListener('change', async (e) => {
    micId = e.target.value; store.set('mic', micId);
    for (const slot of SLOTS) if (conns[slot]) { try { await conns[slot].room.switchActiveDevice('audioinput', micId || 'default'); } catch (err) { micFail(err); } }
  });
  $('voice-mode').addEventListener('change', async (e) => {
    mode = e.target.value === 'open' ? 'open' : 'ptt'; store.set('mode', mode); muted = false; held.ship = false; $('voice-mute').textContent = 'Mute';
    if (anyConn()) { await startPtt(); await syncMic(); } drawHeader(); drawNow();
  });

  // ---------- push-to-talk keys ----------
  $('voice-key').addEventListener('click', () => { binding = 'ship'; drawHeader(); $('voice-key').focus(); });
  $('voice-cmd-key').addEventListener('click', () => { binding = 'cmd'; drawHeader(); $('voice-cmd-key').focus(); });
  const finishBind = (code) => {
    const slot = binding; binding = '';
    if (code && code !== 'Escape') {
      const other = slot === 'ship' ? 'cmd' : 'ship';
      if (code === keys[other]) note('That key is already your ' + (other === 'cmd' ? 'command' : 'ship') + ' key. Pick a different one.');
      else { keys[slot] = code; store.set(slot === 'cmd' ? 'cmdkey' : 'key', code); note(''); }
    }
    if (anyConn()) startPtt().then(() => { drawHeader(); drawNow(); }); else drawHeader();
  };
  // Only a box you type in blocks the keys. A dropdown (microphone, mode) keeps focus after you pick from it and must not.
  const typing = () => { const a = document.activeElement; if (!a) return false; if (a.isContentEditable || a.tagName === 'TEXTAREA') return true;
    return a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|color|file|submit|reset|image)$/i.test(a.type || 'text'); };
  /** Which slot a key belongs to, when this window handles keys itself (the global hook does it when it is running). */
  const slotForKey = (code) => { if (globalPtt) return ''; if (conns.cmd && code === keys.cmd) return 'cmd'; if (conns.ship && mode === 'ptt' && code === keys.ship) return 'ship'; return ''; };
  const press = (slot, down) => { if (!slot || held[slot] === down) return; held[slot] = down; syncMic(); if (down) playSound(slot === 'cmd' ? 'ptt.cmd' : 'ptt.ship'); };
  const mouseName = (b) => (b === 3 ? 'Mouse4' : (b === 4 ? 'Mouse5' : ''));
  window.addEventListener('keydown', (e) => {
    if (binding) { e.preventDefault(); finishBind(e.code); return; }
    const slot = slotForKey(e.code); if (!slot || e.repeat || typing()) return;
    if (e.target && e.target.tagName === 'SELECT') e.preventDefault();  // don't let the key change the dropdown's choice
    press(slot, true);
  }, true);
  window.addEventListener('keyup', (e) => { if (!binding) press(slotForKey(e.code), false); }, true);
  window.addEventListener('mousedown', (e) => {
    const name = mouseName(e.button); if (!name) return;
    if (binding) { e.preventDefault(); finishBind(name); return; }
    const slot = slotForKey(name); if (slot) { e.preventDefault(); press(slot, true); }
  }, true);
  window.addEventListener('mouseup', (e) => { const slot = slotForKey(mouseName(e.button)); if (slot) { e.preventDefault(); press(slot, false); } }, true);
  window.addEventListener('auxclick', (e) => { const n = mouseName(e.button); if (n && (binding || n === keys.ship || n === keys.cmd)) e.preventDefault(); }, true);  // side buttons mean back/forward otherwise
  window.addEventListener('blur', () => { if (!globalPtt && (held.ship || held.cmd)) { held.ship = false; held.cmd = false; syncMic(); } });
  window.sct.onPtt((p) => {
    if (!p || !SLOTS.includes(p.slot) || !conns[p.slot]) return;
    if (p.slot === 'ship' && mode !== 'ptt') return;
    press(p.slot, !!p.down);
  });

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

  // ---------- channel settings (owner of a ship channel, or leaders) ----------
  async function manage(action, params) { const r = await window.sct.voiceManage(action, params); if (!r.ok) note(r.error); return r; }
  $('voice-rename-go').addEventListener('click', async () => { const r = await manage('rename', { room: cur, name: $('voice-rename').value }); if (r.ok) loadRooms(); });
  $('voice-limit-go').addEventListener('click', async () => { const r = await manage('limit', { room: cur, max: Number($('voice-limit').value) || 0 }); if (r.ok) loadRooms(); });
  $('voice-delete').addEventListener('click', async () => {
    if (!confirmDelete) { confirmDelete = true; drawHeader(); setTimeout(() => { confirmDelete = false; if (cur) drawHeader(); }, 4000); return; }
    const id = cur; confirmDelete = false; const r = await manage('delete', { room: id });
    if (r.ok) { const c = connFor(id); if (c) await leave(conns.cmd === c ? 'cmd' : 'ship'); cur = 0; $('voice-main').hidden = true; loadRooms(); }
  });
  $('voice-new').addEventListener('submit', async (e) => {
    e.preventDefault(); const name = $('voice-new-name').value.trim(); if (!name) return;
    const inviteOnly = $('voice-new-invite') ? $('voice-new-invite').checked : false;
    const locked = $('voice-new-lock') ? $('voice-new-lock').checked : false;
    const r = await manage('create', { name, max: Number($('voice-new-max').value) || 0, kind: 'ship', invite_only: inviteOnly, locked });
    if (r.ok) { $('voice-new-name').value = ''; $('voice-new-max').value = ''; if ($('voice-new-invite')) $('voice-new-invite').checked = false; if ($('voice-new-lock')) $('voice-new-lock').checked = false; await loadRooms(); selectRoom(r.room); }
  });
  if ($('voice-lock-btn')) {
    $('voice-lock-btn').addEventListener('click', async () => {
      const r = roomById(cur); if (!r) return;
      const res = await manage('lock', { room: cur, locked: !r.locked });
      if (res.ok) loadRooms();
    });
  }
  if ($('voice-invite-only-btn')) {
    $('voice-invite-only-btn').addEventListener('click', async () => {
      const r = roomById(cur); if (!r) return;
      const res = await manage('invite_only', { room: cur, invite_only: !r.invite_only });
      if (res.ok) loadRooms();
    });
  }
  if ($('voice-invite-go')) {
    $('voice-invite-go').addEventListener('click', async () => {
      const q = $('voice-invite-search').value.trim();
      if (!q || !cur) return;
      const members = (window.OrgNav && window.OrgNav.getRosterMembers()) || [];
      const match = members.find((m) => String(m.name || '').toLowerCase() === q.toLowerCase()) || members.find((m) => String(m.name || '').toLowerCase().includes(q.toLowerCase()));
      const res = await manage('invite', { room: cur, user: match ? match.id : 0, q });
      if (res.ok) { $('voice-invite-search').value = ''; note('Invited ' + (match ? match.name : q) + '.'); loadRooms(); }
    });
  }
  if ($('voice-invite-search')) {
    $('voice-invite-search').addEventListener('input', () => {
      const sug = $('voice-invite-suggestions'); if (!sug) return;
      sug.textContent = '';
      const q = $('voice-invite-search').value.trim().toLowerCase();
      if (!q) return;
      const members = (window.OrgNav && window.OrgNav.getRosterMembers()) || [];
      members.filter((m) => String(m.name || '').toLowerCase().includes(q)).slice(0, 6).forEach((m) => {
        const b = el('button', 'btn small-btn', '+ ' + m.name); b.type = 'button';
        b.addEventListener('click', async () => {
          const res = await manage('invite', { room: cur, user: m.id, q: m.name });
          if (res.ok) { $('voice-invite-search').value = ''; sug.textContent = ''; note('Invited ' + m.name + '.'); loadRooms(); }
        });
        sug.appendChild(b);
      });
    });
  }

  // ---------- only talk to the site while the tab is open ----------
  function poll() {
    clearInterval(listTimer); clearInterval(msgTimer);
    if (!open) return;
    listTimer = setInterval(() => loadRooms().catch(() => {}), 6000); msgTimer = setInterval(() => loadMsgs(false).catch(() => {}), 3000);
  }
  function setOpen(isOpen) {
    open = !!isOpen; poll();
    if (open) { loadRooms().then(() => { if (!cur && rooms.length) selectRoom((rooms.find((r) => r.kind === 'ship') || rooms[0]).id); else if (cur) loadMsgs(false); }).catch(() => {}); }
  }
  window.addEventListener('beforeunload', () => { for (const slot of SLOTS) { try { if (conns[slot]) conns[slot].room.disconnect(); } catch { /* closing */ } } });

  // ---------- sound settings panel ----------
  const SND_CONTROLS = { 'ptt.ship': 'snd-ptt-ship', 'ptt.cmd': 'snd-ptt-cmd', 'cmd-tx': 'snd-cmd-tx', join: 'snd-join', leave: 'snd-leave' };
  Object.entries(SND_CONTROLS).forEach(([key, id]) => {
    const sel = $(id); sel.appendChild(el('option', '', SND_LABELS.off)).value = 'off';
    Object.keys(SFX).forEach((s) => { const o = el('option', '', SND_LABELS[s]); o.value = s; sel.appendChild(o); });
    sel.value = store.get('snd.' + key, SND_DEFAULTS[key]);
    sel.addEventListener('change', () => { store.set('snd.' + key, sel.value); playSound(key); });
  });
  $('snd-on').checked = sndOn(); $('snd-on').addEventListener('change', () => store.set('snd.on', $('snd-on').checked ? '1' : '0'));
  $('snd-vol').value = String(Math.round(sndVol() * 100));
  $('snd-vol').addEventListener('input', () => store.set('snd.vol', $('snd-vol').value));
  $('snd-vol').addEventListener('change', () => playSound('join'));

  // ---------- auto ship-grouping (triggered from the Org tab) ----------
  window.VoiceTab = {
    setOpen,
    async openRoom(roomId) {
      if (window.OrgNav && window.OrgNav.openVoice) window.OrgNav.openVoice();
      setOpen(true);
      await loadRooms();
      if (roomById(roomId)) selectRoom(roomId);
    },
  };
  $('voice-key').textContent = 'Ship key: ' + keyName(keys.ship); $('voice-cmd-key').textContent = 'Command key: ' + keyName(keys.cmd); $('voice-mode').value = mode;
})();
