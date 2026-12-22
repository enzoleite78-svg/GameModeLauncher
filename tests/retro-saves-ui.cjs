const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

process.env.RETRO_STABLE_MS ??= '50';
require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, wait }) => {
  async function until(code, label) {
    for (let i = 0; i < 70; i++) {
      if (await js(code)) return;
      await wait(150);
    }
    assert.fail(label);
  }

  await until('window.api.retroState().then(s => s.data.games.length === 1)', 'ROM de teste disponível');
  await js("window.__debug.go('museum')");
  await until("window.Museum?.isActive() && !window.Museum.isWide() && !window.Museum.isFilling()", 'Estante aberta');
  await js("window.__debug.go('shelf-x')");
  await until("!!document.querySelector('.retro-sheet')", 'Ficha aberta');
  await click('sheet-details');
  assert.equal(await key(), 'rg-tab-1');
  await pad(5);
  await pad(5);
  assert.equal(await key(), 'rg-tab-3');
  await until("!document.querySelector('[data-nav-key=save-create]').disabled", 'Backup disponível');
  await click('save-create');
  const dir = process.env.UI_PROFILE;
  const file = path.join(dir, 'saves', 'Aurora.srm');
  fs.writeFileSync(file, 'estado mais recente');
  const restore = await js("document.querySelector('[data-nav-key^=save-restore-]').dataset.navKey");
  await click(restore);
  await until("document.querySelector('dialog[open]')?.textContent.includes('Substituir')", 'Prévia indica o arquivo a substituir');
  assert.equal(await key(), 'save-back');
  await pad(1);
  assert.equal(await key(), restore);
  assert.equal(fs.readFileSync(file, 'utf8'), 'estado mais recente');
  await click(restore);
  await until("!!document.querySelector('[data-nav-key=save-confirm]')", 'Prévia reaberta');
  await click('save-confirm');
  await until("document.querySelector('.retro-save-panel').textContent.includes('Antes da restauração')", 'Backup de segurança no histórico');
  assert.equal(fs.readFileSync(file, 'utf8'), 'save de teste');
  const remove = await js("document.querySelector('[data-nav-key^=save-delete-]').dataset.navKey");
  await click(remove);
  assert.equal(await key(), 'save-back');
  await click('save-confirm');
  await until("document.querySelector('.retro-save-panel').textContent.includes('Backup excluído')", 'Cópia excluída após confirmação');
  assert.equal(fs.readFileSync(file, 'utf8'), 'save de teste');
  console.log('Backups e restauração no Electron OK');
}, dir => {
  const roms = path.join(dir, 'roms'), saves = path.join(dir, 'saves');
  fs.mkdirSync(roms); fs.mkdirSync(saves);
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'ROM de teste');
  fs.writeFileSync(path.join(saves, 'Aurora.srm'), 'save de teste');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [], games: [], play: {}, systems: { snes: {
      dirs: [roms], recursive: false, emulator: null, alt: null, saves,
    } } },
  }));
});
