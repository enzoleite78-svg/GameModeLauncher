// Electron com fixture de diálogo, ROMs fictícias e imagens geradas no perfil temporário.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64');

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, pad, capture }) => {
  async function until(code, explanation) {
    for (let i = 0; i < 80; i++) {
      if (await js(code)) return;
      await wait(125);
    }
    assert.fail(explanation);
  }
  await until('window.api.retroState().then(s => s.data.games.length === 1)', 'Leitura inicial');
  await js("window.__debug.go('retro')");
  await until('window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()', 'Museu inicial');
  await js("window.opens = 0; window.changes = []; const open = Museum.open, refresh = Museum.refreshArt; Museum.open = (...args) => { window.opens++; return open(...args); }; Museum.refreshArt = (ids, fresh) => { window.changes.push(...ids); return refresh(ids, fresh); }; void 0;");
  await pad(0);
  await until("Museum.current()?.game?.manualPages?.length === 2", 'Manual carregado pela caixa do Museu');
  await pad(3);
  await until("!!Museum._peek()", 'Caixa aberta no Museu');
  await pad(0);
  await until("!!document.querySelector('.retro-sheet')", 'Ficha');
  const id = await js('Museum.current().game.id');
  await click('sheet-details');
  await click('rg-tab-0');
  await click('art-view-front');
  await until("Museum.current().game.front().includes('retroart')", 'Atualização da capa no Museu');
  assert.equal(await js('window.opens'), 0);
  assert.ok((await js('window.changes')).includes(id));
  await click('art-view-front');
  await until("!!document.querySelector('.retro-reader img')", 'Leitor de arte');
  await pad(2);
  await until("document.querySelector('.retro-reader h2')?.textContent === 'Verso'", 'Alternância pelo X');
  await pad(1);
  await click('rg-media-manual');
  await until("!!document.querySelector('[data-nav-key=retro-manual-open]')", 'Manual ES-DE');
  await click('retro-manual-open');
  await click('retro-reader-next');
  assert.match(await js("document.querySelector('.retro-reader h2').textContent"), /2 de 2/);
  await click('retro-reader-plus');
  await capture('retro-manual-ui');
  await pad(1);
  await click('rg-media-captures');
  await until("!!document.querySelector('[data-nav-key=capture-0]')", 'Galeria retrô');
  await click('capture-0');
  assert.match(await js("document.querySelector('.viewer img').src"), /gameimg:\/\/capture\/retro\//);
  await pad(1);
  await pad(1);
  const root = process.env.UI_PROFILE;
  fs.writeFileSync(path.join(root, 'roms', 'Nova.sfc'), 'rom de teste');
  await js("window.api.retroScan('snes')");
  await until("!!document.querySelector('[data-nav-key=retro-notice]')", 'Aviso da nova leitura');
  await pad(9);
  await until("document.activeElement?.dataset.navKey === 'retro-notice'", 'Acesso por Menu a partir da estante');
  await pad(0);
  await until("Museum.isActive() && !Museum.isFilling() && !Museum.isWide() && Museum.current()?.game?.title === 'Nova'", 'Estante filtrada');
  assert.equal(await js("Museum._rows().reduce((n, row) => n + row.games.length, 0)"), 1);
  // B com a caixa na mão devolve a caixa e continua no filtro; só na visão geral B sai do filtro.
  await pad(0);
  await until('Museum.isHolding()', 'Caixa na mão no filtro');
  await pad(1);
  await until('!Museum.isHolding()', 'B devolve a caixa');
  assert.ok(await js("!!document.querySelector('.retro-recent')"));
  for (let i = 0; i < 4 && await js("!!document.querySelector('.retro-recent')"); i++) {
    await pad(1);
    await new Promise(r => setTimeout(r, 500));
  }
  await until("!document.querySelector('.retro-recent') && Museum.isActive() && Museum._rows()[0]?.games.length === 2", 'Retorno ao catálogo');
  console.log('Mídias retrô OK');
}, dir => {
  const roms = path.join(dir, 'roms'), artDir = path.join(dir, 'ES');
  const manual = path.join(artDir, 'manuals', 'Aurora'), captures = path.join(dir, 'Imagens', 'Retrô', 'Aurora');
  for (const folder of [roms, manual, captures]) fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'rom de teste');
  for (const file of ['01.png', '02.png']) fs.writeFileSync(path.join(manual, file), png);
  fs.writeFileSync(path.join(captures, '2026-12-18_19-10-00.png'), png);
  process.env.RETRO_ART_TEST_FILE = path.join(dir, 'capa.png');
  fs.writeFileSync(process.env.RETRO_ART_TEST_FILE, png);
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    capturesDir: path.join(dir, 'Imagens'), retro: { emulators: [], games: [], play: {},
      systems: { snes: { dirs: [roms], artDir, recursive: true, emulator: null, alt: null } } },
  }));
});
