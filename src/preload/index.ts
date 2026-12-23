import { contextBridge, ipcRenderer } from 'electron';
import type { DetailsState, DiscordState, GameState, LauncherApi, LibraryPayload, RetroReport, RetroRun } from '../shared/types';

// A mesma ponte atende as duas janelas. O main confere a origem por canal.
function subscribe<T>(channel: string, cb: (value: T) => void) {
  const listener = (_: Electron.IpcRendererEvent, value: T) => cb(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}
const api: LauncherApi = {
  // A configuração vem da janela criada pelo main e vale apenas para esta execução.
  safeMode: process.argv.includes('--launcher-safe-session'),
  diagnosticSummary: () => ipcRenderer.invoke('diagnostic:summary'),
  diagnosticExport: () => ipcRenderer.invoke('diagnostic:export'),
  defaultsPrepare: area => ipcRenderer.invoke('defaults:prepare', area),
  defaultsCancel: () => ipcRenderer.invoke('defaults:cancel'),
  defaultsConfirm: token => ipcRenderer.invoke('defaults:confirm', token),
  pause: (action, token) => ipcRenderer.invoke('pause:command', action, token),
  quick: command => ipcRenderer.invoke('quick:command',command),
  wireless:(action,value,secret)=>ipcRenderer.invoke('wireless:command',action,value,secret),
  system:(action,value)=>ipcRenderer.invoke('system:command',action,value),
  onSystemNotice:cb=>subscribe('system:notice',cb),
  controllers:()=>ipcRenderer.invoke('controllers:get'),
  saveControllers:value=>ipcRenderer.invoke('controllers:save',value),
  onControllers:cb=>subscribe('controllers:changed',cb),
  controllerStatus:()=>ipcRenderer.invoke('controllers:status'),
  vibrate:kind=>ipcRenderer.invoke('controllers:vibrate',kind),
  onQuickToggle: cb => subscribe('quick:toggle',cb),
  onQuickSettings: cb => subscribe('quick:settings',cb),
  hudState: () => ipcRenderer.invoke('quick:hudState'),
  onHud: cb => subscribe('quick:hud',cb),
  onInputMode: cb => subscribe('pause:mode',cb),
  onInputBlock: cb => subscribe('pause:block',cb),
  onGuide: cb => subscribe('input:guide',cb),
  onPauseAction: cb => subscribe('pause:action', cb),
  onPauseFamily(cb) {
    const listener = (_: unknown, _action: unknown, family: unknown, xinput: unknown) => {
      if (family === 'xbox' || family === 'playstation' || family === 'nintendo' || family === 'generic') cb(family, xinput !== false);
    };
    ipcRenderer.on('pause:action', listener);
    return () => ipcRenderer.removeListener('pause:action', listener);
  },
  onPauseRoute: cb => subscribe('pause:route', cb),
  // Retrô (v0.5): a interface só manda ids; caminhos vêm do diálogo nativo no main.
  raUsername: () => ipcRenderer.invoke('ra:username'),
  raCredentials: input => ipcRenderer.invoke('ra:credentials', input),
  onRaChanged: cb => {
    const listener = () => cb();
    ipcRenderer.on('ra:changed', listener);
    return () => ipcRenderer.removeListener('ra:changed', listener);
  },
  retroAchievements: (id, refresh) => ipcRenderer.invoke('ra:progress', id, refresh),
  screenStatus: () => ipcRenderer.invoke('screen:status'),
  screenCredentials: values => ipcRenderer.invoke('screen:credentials', values),
  screenInfo: id => ipcRenderer.invoke('screen:info', id),
  screenSearch: (id, query) => ipcRenderer.invoke('screen:search', id, query),
  screenReview: (id, choice) => ipcRenderer.invoke('screen:review', id, choice),
  screenBatch: system => ipcRenderer.invoke('screen:batch', system),
  screenCancel: () => ipcRenderer.invoke('screen:cancel'),
  retroVersions: (id, operation, target) => ipcRenderer.invoke('retro:versions', id, operation, target),
  retroRegions: order => ipcRenderer.invoke('retro:regions', order),
  retroState: () => ipcRenderer.invoke('retro:state'),
  retroAddDir: system => ipcRenderer.invoke('retro:addDir', system),
  retroRemoveDir: (system, index) => ipcRenderer.invoke('retro:removeDir', system, index),
  retroSetSystem: (system, patch) => ipcRenderer.invoke('retro:setSystem', system, patch),
  retroAddEmulator: (preset, system) => ipcRenderer.invoke('retro:addEmulator', preset, system),
  retroUpdateEmulator: (id, patch) => ipcRenderer.invoke('retro:updateEmulator', id, patch),
  retroEmulatorWorkdir: (id, reset) => ipcRenderer.invoke('retro:emulatorWorkdir', id, reset),
  retroRemoveEmulator: id => ipcRenderer.invoke('retro:removeEmulator', id),
  retroConfigureEmulator: id => ipcRenderer.invoke('retro:configureEmulator', id),
  onEmulatorConfig: cb => subscribe('retro:configuring', cb),
  retroTestEmulator: id => ipcRenderer.invoke('retro:testEmulator', id),
  retroCheevosReview: (id, hardcore) => ipcRenderer.invoke('retro:cheevosReview', id, hardcore),
  retroCheevosApply: token => ipcRenderer.invoke('retro:cheevosApply', token),
  saveHome: () => ipcRenderer.invoke('retro:saveHome'),
  saveHomeChoose: () => ipcRenderer.invoke('retro:saveHomeChoose'),
  saveHomeReview: (id, undo) => ipcRenderer.invoke('retro:saveHomeReview', id, undo),
  saveHomeApply: token => ipcRenderer.invoke('retro:saveHomeApply', token),
  saveHomeLink: (id, on) => ipcRenderer.invoke('retro:saveHomeLink', id, on),
  saveHomeCancel: () => ipcRenderer.invoke('retro:saveHomeCancel'),
  saveHomeOpen: id => ipcRenderer.invoke('retro:saveHomeOpen', id),
  cloudView: (id, check) => ipcRenderer.invoke('cloud:view', id, check),
  cloudBadges: () => ipcRenderer.invoke('cloud:badges'),
  cloudOverview: () => ipcRenderer.invoke('cloud:overview'),
  cloudFolders: check => ipcRenderer.invoke('cloud:folders', check),
  cloudAsk: only => ipcRenderer.invoke('cloud:ask', only),
  audioOutputs: () => ipcRenderer.invoke('audio:list'),
  chooseAudio: id => ipcRenderer.invoke('audio:choose', id),
  cloudKey: () => ipcRenderer.invoke('cloud:key'),
  cloudEnter: () => ipcRenderer.invoke('cloud:enter'),
  cloudCancelEnter: () => ipcRenderer.invoke('cloud:cancelEnter'),
  cloudLeave: () => ipcRenderer.invoke('cloud:leave'),
  cloudOptions: (id, key) => ipcRenderer.invoke('cloud:options', id, key),
  cloudPick: (id, key) => ipcRenderer.invoke('cloud:pick', id, key),
  cloudConnect: (token, cloudId) => ipcRenderer.invoke('cloud:connect', token, cloudId),
  cloudDisconnect: key => ipcRenderer.invoke('cloud:disconnect', key),
  cloudSync: (key, choice) => ipcRenderer.invoke('cloud:sync', key, choice),
  cloudAdopt: () => ipcRenderer.invoke('cloud:adopt'),
  cloudSyncAll: () => ipcRenderer.invoke('cloud:syncAll'),
  cloudVersions: key => ipcRenderer.invoke('cloud:versions', key),
  cloudRestore: (key, version) => ipcRenderer.invoke('cloud:restore', key, version),
  cloudForever: (key, version, on) => ipcRenderer.invoke('cloud:forever', key, version, on),
  cloudFolder: (key, copies) => ipcRenderer.invoke('cloud:folder', key, copies),
  gameplayOptions: id => ipcRenderer.invoke('gameplay:options', id),
  setGameplay: (id, key, choice) => ipcRenderer.invoke('gameplay:set', id, key, choice),
  modeOnOpen: () => ipcRenderer.invoke('gameplay:modeOn'),
  onGameplayNotice: cb => subscribe('gameplay:notice', cb),
  screenList: () => ipcRenderer.invoke('screens:list'),
  secondScreen: () => ipcRenderer.invoke('screens:state'),
  chooseSecond: id => ipcRenderer.invoke('screens:second', id),
  lightSecond: on => ipcRenderer.invoke('screens:light', on),
  copySecondCode: () => ipcRenderer.invoke('screens:code'),
  secondLink: id => ipcRenderer.invoke('screens:link', id),
  screenWalls: () => ipcRenderer.invoke('screens:walls'),
  chooseWall: kind => ipcRenderer.invoke('screens:wall', kind),
  clearWall: kind => ipcRenderer.invoke('screens:wallClear', kind),
  answerScreens: (token, reply) => ipcRenderer.invoke('screens:answer', token, reply),
  onScreenAsk: cb => subscribe('screens:ask', cb),
  playMode: brief => ipcRenderer.invoke('mode:state', brief === true),
  togglePlayMode: () => ipcRenderer.invoke('mode:toggle'),
  changePlayMode: change => ipcRenderer.invoke('mode:change', change),
  extraButtons: () => ipcRenderer.invoke('extras:state'),
  setExtraButton: (pad, button, target) => ipcRenderer.invoke('extras:set', pad, button, target),
  prepareExtraPad: pad => ipcRenderer.invoke('extras:prepare', pad),
  cloudSkip: key => ipcRenderer.invoke('cloud:skip', key),
  cloudLauncher: on => ipcRenderer.invoke('cloud:launcher', on),
  onCloudApplied: cb => subscribe('cloud:applied', cb),
  onCloudChanged: cb => subscribe('cloud:changed', cb),
  onCloudNotice: cb => subscribe('cloud:notice', cb),
  onCloudConflict: cb => subscribe('cloud:conflict', cb),
  onSaveHomeProgress: cb => subscribe('retro:saveHomeProgress', cb),
  retroDetect: () => ipcRenderer.invoke('retro:detect'),
  retroAddDetected: tokens => ipcRenderer.invoke('retro:addDetected', tokens),
  retroScan: system => ipcRenderer.invoke('retro:scan', system),
  retroFavorite: (gameId, on) => ipcRenderer.invoke('retro:favorite', gameId, on),
  retroHide: (gameId, on) => ipcRenderer.invoke('retro:hide', gameId, on),
  retroManualInfo: id => ipcRenderer.invoke('retro:manualInfo', id),
  retroManualChoose: (id, folder) => ipcRenderer.invoke('retro:manualChoose', id, folder),
  retroManualPdf: id => ipcRenderer.invoke('retro:manualPdf', id),
  retroFolder: (system, kind, action) => ipcRenderer.invoke('retro:folder', system, kind, action),
  retroFolderHints: system => ipcRenderer.invoke('retro:folderHints', system),
  retroShaderOptions: (system, game) => ipcRenderer.invoke('retro:shaderOptions', system, game),
  retroShader: (system, game, token) => ipcRenderer.invoke('retro:shader', system, game, token),
  retroSaveOptions: (system, auto, keep) => ipcRenderer.invoke('retro:saveOptions', system, auto, keep),
  retroSaveView: id => ipcRenderer.invoke('retro:saveView', id),
  retroSaveBackup: id => ipcRenderer.invoke('retro:saveBackup', id),
  retroSaveReview: (id, copy) => ipcRenderer.invoke('retro:saveReview', id, copy),
  retroSaveRestore: (id, token) => ipcRenderer.invoke('retro:saveRestore', id, token),
  retroSaveDelete: (id, copy) => ipcRenderer.invoke('retro:saveDelete', id, copy),
  retroSaveFolder: (id, kind) => ipcRenderer.invoke('retro:saveFolder', id, kind),
  onRetroSaveError: cb => {
    const listener = () => cb();
    ipcRenderer.on('retro:saveError', listener);
    return () => ipcRenderer.removeListener('retro:saveError', listener);
  },
  retroBios: system => ipcRenderer.invoke('retro:bios', system),
  retroArtDirectory: (system, clear) => ipcRenderer.invoke('retro:artDir', system, clear),
  retroArtChoose: (id, kind) => ipcRenderer.invoke('retro:artChoose', id, kind),
  retroArtEdit: (id, kind, restore) => ipcRenderer.invoke('retro:artEdit', id, kind, restore),
  retroGameMeta: (id, field, value) => ipcRenderer.invoke('retro:gameMeta', id, field, value),
  retroGameArgs: (id, value) => ipcRenderer.invoke('retro:gameArgs', id, value),
  retroGameEmulator: (gameId, emulatorId) => ipcRenderer.invoke('retro:gameEmulator', gameId, emulatorId),
  retroReveal: gameId => ipcRenderer.invoke('retro:reveal', gameId),
  retroPortCandidates: system => ipcRenderer.invoke('retro:portCandidates', system),
  retroPortManual: system => ipcRenderer.invoke('retro:portManual', system),
  retroPortPlace: (gameId, atOrigin) => ipcRenderer.invoke('retro:portPlace', gameId, atOrigin),
  retroPortConfirm: (token, review) => ipcRenderer.invoke('retro:portConfirm', token, review),
  retroPortIgnore: token => ipcRenderer.invoke('retro:portIgnore', token),
  retroPortRemove: gameId => ipcRenderer.invoke('retro:portRemove', gameId),
  retroPortClearIgnored: () => ipcRenderer.invoke('retro:portClearIgnored'),
  retroModelImport: (system, part) => ipcRenderer.invoke('retro:modelImport', system, part),
  retroModelRemove: (system, part) => ipcRenderer.invoke('retro:modelRemove', system, part),
  retroModelOptions: (system, options) => ipcRenderer.invoke('retro:modelOptions', system, options),
  retroLaunch: (gameId, emulatorId, resume) => ipcRenderer.invoke('retro:launch', gameId, emulatorId ?? null, resume === true),
  retroResume: gameId => ipcRenderer.invoke('retro:resume', gameId),
  onRetroRun(cb) {
    const h = (_: unknown, r: RetroRun) => cb(r);
    ipcRenderer.on('retro:run', h);
    return () => ipcRenderer.removeListener('retro:run', h);
  },
  guideTest: () => ipcRenderer.invoke('controller:guideTest'),
  showSteamAttention: () => ipcRenderer.invoke('steam:showAttention'),
  steamControllerConfig: appId => ipcRenderer.invoke('steam:controllerConfig', appId),
  onSteamAttention(cb) {
    const h = (_: unknown, title: string) => cb(typeof title === 'string' ? title : '');
    ipcRenderer.on('steam:attention', h);
    return () => ipcRenderer.removeListener('steam:attention', h);
  },
  onRetroReport(cb) {
    const h = (_: unknown, r: RetroReport) => cb(r);
    ipcRenderer.on('retro:report', h);
    return () => ipcRenderer.removeListener('retro:report', h);
  },
  onRetroChanged(cb) {
    const h = () => cb();
    ipcRenderer.on('retro:changed', h);
    return () => ipcRenderer.removeListener('retro:changed', h);
  },
  showDetails: rect => ipcRenderer.invoke('details:show', rect),
  hideDetails: () => ipcRenderer.invoke('details:hide'),
  achievementShelf: () => ipcRenderer.invoke('achievements:shelf'),
  hidStatus: () => ipcRenderer.invoke('hid:status'),
  hidCalibrate: key => ipcRenderer.invoke('hid:calibrate', key),
  hidForget: key => ipcRenderer.invoke('hid:forget', key),
  achievementShelfGame: (source, key) => ipcRenderer.invoke('achievements:shelfGame', source, key),
  discordShow: rect => ipcRenderer.invoke('discord:show', rect),
  discordHide: () => ipcRenderer.invoke('discord:hide'),
  discordCover: () => ipcRenderer.invoke('discord:cover'),
  discordEngage: () => ipcRenderer.invoke('discord:engage'),
  discordRelease: () => ipcRenderer.invoke('discord:release'),
  discordEnd: () => ipcRenderer.invoke('discord:end'),
  discordState: () => ipcRenderer.invoke('discord:state'),
  discordCommand: (cmd, amount) => ipcRenderer.invoke('discord:command', cmd, amount),
  onDiscordState(cb) {
    const h = (_: unknown, s: DiscordState) => cb(s);
    ipcRenderer.on('discord:state', h);
    return () => ipcRenderer.removeListener('discord:state', h);
  },
  detailsCommand: (cmd, amount) => ipcRenderer.invoke('details:command', cmd, amount),
  onDetailsState(cb) {
    const h = (_: unknown, s: DetailsState) => cb(s);
    ipcRenderer.on('details:state', h);
    return () => ipcRenderer.removeListener('details:state', h);
  },
  onDetailsExit(cb) {
    const h = () => cb();
    ipcRenderer.on('details:exit', h);
    return () => ipcRenderer.removeListener('details:exit', h);
  },
  discordKey: token => ipcRenderer.invoke('discord:key', token),
  retroFacts: id => ipcRenderer.invoke('retro:facts', id),
  boxArtComplete: id => ipcRenderer.invoke('boxart:complete', id),
  readingList: () => ipcRenderer.invoke('reading:list'),
  readingStatus: () => ipcRenderer.invoke('reading:status'),
  readingSearch: (kind, query, page, portuguese) => ipcRenderer.invoke('reading:search', kind, query, page, portuguese),
  readingManuals: (id, query) => ipcRenderer.invoke('reading:manuals', id, query),
  readingStart: token => ipcRenderer.invoke('reading:start', token),
  readingCancel: () => ipcRenderer.invoke('reading:cancel'),
  readingPage: (id, page) => ipcRenderer.invoke('reading:page', id, page),
  readingRemove: id => ipcRenderer.invoke('reading:remove', id),
  boxArtStatus: () => ipcRenderer.invoke('boxart:status'),
  boxArtStart: mode => ipcRenderer.invoke('boxart:start', mode),
  boxArtCancel: () => ipcRenderer.invoke('boxart:cancel'),
  boxArtOptions: (id, kind, query) => ipcRenderer.invoke('boxart:options', id, kind, query),
  boxArtPick: (id, kind, token) => ipcRenderer.invoke('boxart:pick', id, kind, token),
  music: () => ipcRenderer.invoke('music:get'),
  importMusic: () => ipcRenderer.invoke('music:import'),
  removeMusic: () => ipcRenderer.invoke('music:remove'),
  profiles: () => ipcRenderer.invoke('profiles:state'),
  createProfile: (input, retro) => ipcRenderer.invoke('profiles:create', input, retro),
  editProfile: (id, input) => ipcRenderer.invoke('profiles:edit', id, input),
  removeProfile: id => ipcRenderer.invoke('profiles:remove', id),
  switchProfile: id => ipcRenderer.invoke('profiles:switch', id),
  pasteKey: () => ipcRenderer.invoke('keys:paste'),
  openKeyPage: provider => ipcRenderer.invoke('keys:page', provider),
  importSoundPack: () => ipcRenderer.invoke('sounds:import'),
  importConsoleSound: id => ipcRenderer.invoke('consoleSound:import', id),
  removeConsoleSound: id => ipcRenderer.invoke('consoleSound:remove', id),
  removeSoundPack: id => ipcRenderer.invoke('sounds:remove', id),
  onCapture(cb) {
    const h = () => cb();
    ipcRenderer.on('capture:done', h);
    return () => ipcRenderer.removeListener('capture:done', h);
  },
  importAvatar: () => ipcRenderer.invoke('avatar:import'),
  createAvatar: bytes => ipcRenderer.invoke('avatar:create', bytes),
  saveAvatar: avatar => ipcRenderer.invoke('avatar:save', avatar),
  steamFriends: () => ipcRenderer.invoke('profile:friends'),
  steamNews: () => ipcRenderer.invoke('news:list'),
  openSteamNews: id => ipcRenderer.invoke('news:open',id),
  backupExport: include => ipcRenderer.invoke('backup:export',include),
  updateState: () => ipcRenderer.invoke('updates:state'),
  updateCommand: action => ipcRenderer.invoke('updates:command', action),
  backupReview: (fromHub?: boolean) => ipcRenderer.invoke('backup:review', fromHub === true),
  backupHubSuggested: () => ipcRenderer.invoke('backup:hubSuggested'),
  backupConfirm: token => ipcRenderer.invoke('backup:confirm',token),
  backupCancel: () => ipcRenderer.invoke('backup:cancel'),
  modStatus: () => ipcRenderer.invoke('mods:status'),
  chooseMod: id => ipcRenderer.invoke('mods:choose',id),
  forgetMod: id => ipcRenderer.invoke('mods:forget',id),
  openMod: id => ipcRenderer.invoke('mods:open',id),
  statistics: () => ipcRenderer.invoke('statistics:read'),
  recentGames: () => ipcRenderer.invoke('profile:recent'),
  captures: id => ipcRenderer.invoke('captures:list', id),
  openCaptures: id => ipcRenderer.invoke('captures:open', id),
  removeCapture: (id, file) => ipcRenderer.invoke('captures:remove', id, file),
  chooseCapturesDir: () => ipcRenderer.invoke('captures:chooseDir'),
  resetCapturesDir: () => ipcRenderer.invoke('captures:resetDir'),
  capturesBase: () => ipcRenderer.invoke('captures:base'),
  saveSettings: (patch, migrate) => ipcRenderer.invoke('settings:save', patch, migrate),
  backlog: id => ipcRenderer.invoke('backlog:get', id),
  saveJournal: (id, data) => ipcRenderer.invoke('backlog:save', id, data),
  openGuide: (id, index) => ipcRenderer.invoke('backlog:open', id, index),
  achievements: (id, refresh) => ipcRenderer.invoke('game:achievements', id, refresh),
  trailer: (id) => ipcRenderer.invoke('game:trailer', id),
  getCatalog: () => ipcRenderer.invoke('catalog:get'),
  saveUser: (data, migrate) => ipcRenderer.invoke('catalog:saveUser', data, migrate),
  refreshLibrary: () => ipcRenderer.invoke('library:refresh'),
  launch: (appId) => ipcRenderer.invoke('game:launch', appId),
  ownedGames: force => ipcRenderer.invoke('steam:owned', force === true),
  installGame: appId => ipcRenderer.invoke('steam:install', appId),
  ownedStoreGames: () => ipcRenderer.invoke('stores:owned'),
  installStoreGame: id => ipcRenderer.invoke('stores:install', id),
  localCandidates: () => ipcRenderer.invoke('local:candidates'),
  localPick: () => ipcRenderer.invoke('local:pick'),
  localAdd: (token, name) => ipcRenderer.invoke('local:add', token, name),
  localDetails: id => ipcRenderer.invoke('local:details', id),
  localSave: (id, name, args) => ipcRenderer.invoke('local:save', id, name, args),
  localRelocate: id => ipcRenderer.invoke('local:relocate', id),
  localCover: (id, clear) => ipcRenderer.invoke('local:cover', id, clear === true),
  localRemove: id => ipcRenderer.invoke('local:remove', id),
  openInSteam: (appId) => ipcRenderer.invoke('steam:open', appId),
  openSteamSettings: () => ipcRenderer.invoke('steam:openSettings'),
  quit: () => ipcRenderer.invoke('app:quit'),
  hubDone: () => ipcRenderer.invoke('hub:done'),
  completeOnboarding: (avatar) => ipcRenderer.invoke('catalog:completeOnboarding', avatar),
  gridKeySuffix: () => ipcRenderer.invoke('grid:keySuffix'),
  saveGridKey: key => ipcRenderer.invoke('grid:saveKey', key),
  artOptions: (appId, kind) => ipcRenderer.invoke('grid:options', appId, kind),
  chooseArt: (appId, kind, token) => ipcRenderer.invoke('grid:choose', appId, kind, token),
  steamKeySuffix: () => ipcRenderer.invoke('steam:keySuffix'),
  saveSteamKey: (key) => ipcRenderer.invoke('steam:saveKey', key),
  isFullscreen: () => ipcRenderer.invoke('app:isFullscreen'),
  toggleFullscreen: (persist) => ipcRenderer.invoke('app:toggleFullscreen', persist),
  saveOrganization: data => ipcRenderer.invoke('catalog:organization', data),
  saveCollections: data => ipcRenderer.invoke('catalog:collections', data),
  saveHomeMotion: (enabled, migrate) => ipcRenderer.invoke('catalog:motion', enabled, migrate),
  saveSections: (sections) => ipcRenderer.invoke('catalog:sections', sections),
  imageCacheSize: () => ipcRenderer.invoke('images:size'),
  storageDisks: () => ipcRenderer.invoke('storage:disks'),
  storageRead: () => ipcRenderer.invoke('storage:read'),
  storageReview: ids => ipcRenderer.invoke('storage:review',ids),
  storageRelease: () => ipcRenderer.invoke('storage:release'),
  storageCancel: () => ipcRenderer.invoke('storage:cancel'),
  storageConfirm: token => ipcRenderer.invoke('storage:confirm',token),
  onGameState(cb) {
    const h = (_: unknown, s: GameState) => cb(s);
    ipcRenderer.on('game:state', h);
    return () => ipcRenderer.removeListener('game:state', h);
  },
  onLibraryUpdated(cb) {
    const h = (_: unknown, p: LibraryPayload) => cb(p);
    ipcRenderer.on('library:updated', h);
    return () => ipcRenderer.removeListener('library:updated', h);
  },
};

contextBridge.exposeInMainWorld('api', api);
