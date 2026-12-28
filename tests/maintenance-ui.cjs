const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let nativeImports = 0;

require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, catalog, wait }) => {
  const profile = process.env.UI_PROFILE;
  assert.equal(await js('window.api.safeMode'), true);
  assert.equal(await js('document.querySelector(".safe-banner")?.textContent'), 'Modo seguro');
  assert.equal(nativeImports, 0);
  await assert.rejects(js("window.api.pause('state')"), /Origem IPC inválida/);
  await js("window.api.quick('open')");
  assert.match((await js("window.api.quick({meter:{meterLevel:'fps'}})")).error, /modo seguro/);
  assert.match((await js("window.api.quick('mouse')")).error, /modo seguro/);
  await js("window.api.quick('close')");
  assert.equal(require('electron').BrowserWindow.getAllWindows().length, 1);
  assert.equal(await js("fetch('gameimg://sound/user-aabbccdd/select').then(r=>r.status)"), 404);
  assert.equal(await js("fetch('gameimg://model/snes').then(r=>r.status)"), 404);
  assert.equal((await catalog()).settings.sound, true);
  await js("window.__debug.go('retro')");
  for (let attempt = 0; attempt < 60 && !await js('!!document.querySelector(".retro-grid")'); attempt++) await wait(100);
  assert.equal(await js('!!document.querySelector(".retro-grid") && !window.Museum'), true);

  await js("window.__debug.go('settings-sistema')");
  for (let attempt = 0; attempt < 30 && !await js('!!document.querySelector("[data-nav-key=set-maintenance]")'); attempt++) await wait(100);
  assert.equal(await js('!!document.querySelector("[data-nav-key=pack-import]")'), false);
  await click('set-maintenance');
  assert.equal(await key(), 'diagnostic-export');
  for (let attempt = 0; attempt < 30 && !await js('!!document.querySelector(".maintenance dl")'); attempt++) await wait(100);
  assert.match(await js('document.querySelector(".maintenance").innerText'), /GPU de teste/);
  assert.equal(await js('window.api.diagnosticSummary().then(s => Object.values(s.providers).every(v => typeof v === "boolean"))'), true);
  await click('diagnostic-export');
  const report = fs.readFileSync(path.join(profile, 'diagnostico.txt'), 'utf8');
  assert.match(report, /Modo seguro: sim/);
  assert.match(report, /y=\[redigido\]/);
  assert.doesNotMatch(report, /falso-ui|pessoa@exemplo/);

  await click('defaults-appearance');
  assert.equal(await key(), 'defaults-cancel');
  await pad(1);
  assert.equal(await key(), 'defaults-appearance');
  assert.equal((await catalog()).settings.textScale, 115);
  await click('defaults-appearance');
  await click('defaults-confirm');
  for (let attempt = 0; attempt < 30 && (await catalog()).settings.textScale !== 100; attempt++) await wait(100);
  assert.equal((await catalog()).settings.textScale, 100);
  assert.equal((await catalog()).settings.quickInterval, 5);
  assert.equal(fs.readdirSync(path.join(profile, 'restore-points', 'settings')).length, 1);
  await click('maintenance-back');
  assert.equal(await key(), 'set-maintenance');
  assert.equal(nativeImports, 0);
  console.log('Modo seguro, diagnóstico e restauração no Electron OK');
}, dir => {
  process.argv.push('--safe');
  const { app, dialog } = require('electron');
  app.getGPUInfo = async () => ({ gpuDevice: [{ active: true, deviceString: 'GPU de teste' }] });
  dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(dir, 'diagnostico.txt') });
  const Module = require('node:module');
  const load = Module._load;
  // A preparação da suíte já carregou o stub. A aplicação em modo seguro não pode solicitá-lo.
  Module._load = function (id, ...args) {
    if (id === 'koffi') nativeImports++;
    return load.call(this, id, ...args);
  };
  const roms = path.join(dir, 'roms');
  fs.mkdirSync(roms);
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'Jogo de teste');
  fs.mkdirSync(path.join(dir, 'logs'));
  fs.writeFileSync(path.join(dir, 'logs', 'launcher.log.1'), 'y=falso-ui contato=pessoa@exemplo.test\n');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null,
    userData: { favorites: [], progress: {} }, migrated: true, onboardingDone: true,
    settings: { textScale: 115, quickInterval: 5, sound: true },
    retro: { systems: { snes: { dirs: [roms], recursive: false, emulator: null, alt: null } }, emulators: [], games: [], play: {} } }));
});
