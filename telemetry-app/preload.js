'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// The page gets a small, fixed set of functions - never ipcRenderer itself or Node.
const invoke = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('sct', {
  info: invoke('app:info'), saveSettings: invoke('settings:save'), verifySerial: invoke('serial:verify'), authStart: invoke('auth:start'), authCancel: invoke('auth:cancel'), authSwitch: invoke('auth:switch'), authRemove: invoke('auth:remove'), authLogout: invoke('auth:logout'), setScale: invoke('ui:scale'), setDisplay: invoke('ui:display'), setToken: invoke('token:set'), testSite: invoke('site:test'), savePrefs: invoke('prefs:save'), roster: invoke('roster:get'), chatChannels: invoke('chat:channels'), chatFetch: invoke('chat:fetch'), chatSend: invoke('chat:send'), medStatus: invoke('med:status'), medRequest: invoke('med:request'), medAct: invoke('med:act'), onMed: (cb) => ipcRenderer.on('med', (_e, p) => cb(p)),
  teamList: invoke('team:list'), teamCreate: invoke('team:create'), teamInvite: invoke('team:invite'), teamAccept: invoke('team:accept'), teamDecline: invoke('team:decline'), teamRequest: invoke('team:request'), teamApprove: invoke('team:approve'), teamDeny: invoke('team:deny'), teamRemove: invoke('team:remove'), teamLeave: invoke('team:leave'), onTeamInvites: (cb) => ipcRenderer.on('team-invites', (_e, p) => cb(p)), onTeamRequests: (cb) => ipcRenderer.on('team-requests', (_e, p) => cb(p)), meRefresh: invoke('me:refresh'),
  downloadSchema: invoke('schema:download'), openSchemaFolder: invoke('schema:open'), reloadSchema: invoke('schema:reload'),
  pickGameDir: invoke('cfg:pick'), useGameDir: invoke('cfg:use'), openGuide: invoke('open:guide'), cfgStatus: invoke('cfg:status'), cfgSet: invoke('cfg:set'), openExternal: invoke('open:external'), openGuide: invoke('guide:open'),
  updateGet: invoke('update:get'), updateCheck: invoke('update:check'), updateInstall: invoke('update:install'), updateDownload: invoke('update:download'),
  sdGet: invoke('sd:get'), sdConfigure: invoke('sd:configure'), sdToken: invoke('sd:token'), sdRevoke: invoke('sd:revoke'), onSd: (cb) => ipcRenderer.on('streamdeck', (_e, p) => cb(p)),
  setPassphrase: invoke('pass:set'), gameRaw: invoke('game:raw'), gameActions: invoke('game:actions'), gameTrigger: invoke('game:trigger'), keyPress: invoke('keys:press'), cfgActions: invoke('cfg:actions'), cfgActionsSet: invoke('cfg:actions:set'),
  envStatus: invoke('env:status'), envSet: invoke('env:set'), envRemove: invoke('env:remove'),
  voiceRooms: invoke('voice:rooms'), voiceJoin: invoke('voice:join'), voiceLeave: invoke('voice:leave'), voiceMessages: invoke('voice:messages'), voiceSend: invoke('voice:send'), voiceManage: invoke('voice:manage'), voiceAuto: invoke('voice:auto'), pttSet: invoke('ptt:set'), onPtt: (cb) => ipcRenderer.on('ptt', (_e, p) => cb(p)),
  onSiteUrl: (cb) => ipcRenderer.on('site-url', (_e, p) => cb(p)),
  onSerialRequired: (cb) => ipcRenderer.on('serial-required', (_e, p) => cb(p)),
  onAuthState: (cb) => ipcRenderer.on('auth:state', (_e, p) => cb(p)),
  onPermissionDenied: (cb) => ipcRenderer.on('permission-denied', (_e, p) => cb(p)),
  onSettings: (cb) => ipcRenderer.on('settings', (_e, p) => cb(p)),
  onUpdate: (cb) => ipcRenderer.on('update', (_e, p) => cb(p)),
  onState: (cb) => ipcRenderer.on('state', (_e, p) => cb(p)), onStatus: (cb) => ipcRenderer.on('status', (_e, p) => cb(p)),
});
