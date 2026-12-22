// Depois de entrar no Retrô, o teste aciona somente o controle simulado.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.RETRO_STABLE_MS ??= '50';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

require('./electron-ui.cjs')(__filename, async ({ js, wait, key, pad }) => {
  const accept = 0, back = 1, details = 2, lb = 4, rb = 5, down = 13, right = 15;
  async function until(code, label) {
    for (let i = 0; i < 80; i++) {
      if (await js(code)) return;
      await wait(125);
    }
    assert.fail(label);
  }
  async function push(button, expected) {
    await pad(button);
    await wait(175);
    if (expected) assert.equal(await key(), expected);
  }
  await until('window.api.retroState().then(s => s.data.games.length === 1)', 'ROM no perfil de teste');
  await js("window.__debug.go('museum')");
  await until('window.Museum?.isActive() && !Museum.isFilling() && !Museum.isWide()', 'Estante disponível');
  const original = await js('Museum.current().game.id');
  await push(details, 'sheet-play');
  await push(right, 'sheet-details');
  await push(accept, 'rg-tab-1');
  await push(rb, 'rg-tab-2');
  await until("document.querySelector('.ra-panel')?.textContent.includes('Configure sua conta')", 'Desligado sem conta');
  await push(down, 'ra-game-edit');
  await push(accept, 'ra-user-input');
  await push(back, 'ra-game-edit');
  await push(rb, 'rg-tab-3');
  await until("!!document.querySelector('.retro-save-panel')", 'Aba Saves');
  await push(rb, 'rg-tab-4');
  await until("!!document.querySelector('[data-nav-key=rg-shader]')", 'Aba Opções');
  await push(rb, 'rg-tab-0');
  await push(down, 'rg-media-art');
  await push(down, 'art-view-front');
  await push(accept);
  await until("!!document.querySelector('[data-nav-key=art-view-front] img')", 'Capa escolhida pelo controle');

  await push(rb, 'rg-tab-1');
  // Desce para as ações, alcança os metadados e segue à coluna de busca.
  await push(down);
  for (let i = 0; i < 5 && await key() !== 'rg-screen'; i++) {
    await push(right);
    if (await key() !== 'rg-screen') await push(down);
  }
  assert.equal(await key(), 'rg-screen');
  await push(accept, 'ss-auto');
  await push(accept);
  await until("document.querySelector('dialog[open]')?.textContent.includes('Cadastre as credenciais')", 'Busca informou que falta a conta');
  await push(back, 'rg-screen');
  await push(back, 'shelf');
  assert.equal(await js('Museum.current().game.id'), original);
  // O ombro esquerdo também continua navegando quando reabre a página.
  await push(details, 'sheet-play');
  await push(right, 'sheet-details');
  await push(accept, 'rg-tab-1');
  await push(lb, 'rg-tab-0');
  console.log('Fluxo completo do Retrô no controle simulado OK');
}, dir => {
  const roms = path.join(dir, 'roms');
  fs.mkdirSync(roms);
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'ROM fictícia');
  process.env.RETRO_ART_TEST_FILE = path.join(dir, 'capa.png');
  fs.writeFileSync(process.env.RETRO_ART_TEST_FILE, png);
  const emulator = { id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: path.join(dir, 'retroarch.exe'),
    args: ['{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(emulator.exe, '');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { snes: {
      dirs: [roms], recursive: false, emulator: emulator.id, alt: null,
    } } },
  }));
});
