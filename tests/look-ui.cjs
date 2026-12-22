// Layout Vitrine e modo claro nos dois modos: escolha nas Configurações, navegação pela barra lateral e filtros.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, capture, pad, catalog }) => {
  const until = async (code, what) => { for (let i = 0; i < 60; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  const shot = async name => { await wait(700); await capture('look-' + name); };
  await js("window.__debug.go('home')"); await wait(500);
  await js("window.__debug.go('settings-aparencia')"); await wait(500);
  await shot('settings-dark');
  await click('look-pc-vitrine-light'); await click('look-retro-vitrine-light');
  assert.equal((await catalog()).settings.pcLayout, 'vitrine');
  assert.equal(await js("document.documentElement.dataset.theme + document.documentElement.dataset.layout"), 'lightvitrine');
  await shot('settings-light');
  await js("window.__debug.go('home')");
  await until("!!document.querySelector('.home-showcase .rp-item[aria-current]')", 'Vitrine do PC');
  await wait(600);
  assert.match(await key(), /^rp-(steam|epic|gog):/);
  assert.equal(await js("getComputedStyle(document.querySelector('.rp-item[aria-current] .rp-case')).transform"), 'none', 'capas planas por padrão');
  await shot('pc-light');
  await js("window.__debug.settings({ pcBox3d: true })"); await wait(400);
  assert.match(await js("getComputedStyle(document.querySelector('.rp-item[aria-current] .rp-case')).transform"), /^matrix3d/);
  await js("window.__debug.settings({ pcBox3d: false })"); await wait(300);
  // Fechar as Configurações não põe os atalhos gerais na frente dos filtros.
  await pad(5); await wait(300);
  assert.ok(await js("!!document.querySelector('.home-showcase')"), 'RB troca o filtro sem sair do Início');
  await pad(4); await wait(300);
  // Direita anda na fileira; esquerda na primeira caixa entra na barra; cima e baixo percorrem a barra.
  const first = await key();
  await pad(15); assert.notEqual(await key(), first);
  await pad(14); await pad(14);
  assert.equal(await key(), 'mode-pc');
  await pad(13); await pad(13);
  assert.equal(await key(), 'tab-home');
  await pad(13); await pad(0);
  await until("!!document.querySelector('.library')", 'Biblioteca pela barra');
  await shot('library-light');
  await js("document.querySelector('[data-nav-key=tab-menu]').focus()"); await pad(12);
  assert.equal(await key(), 'tab-settings');
  await js("window.__debug.go('game')"); await shot('game-light');
  await js("window.__debug.go('profile')"); await shot('profile-light');
  await pad(1); await wait(300);
  await js("window.__debug.go('quick-panel')"); await shot('quick-light');
  await pad(1); await wait(400);
  await js("window.__debug.go('home')"); await wait(500);
  await pad(5);
  await until("document.querySelectorAll('.rp-filters [aria-current]').length === 1", 'filtro');
  await click('rp-view'); await shot('pc-light-grid'); await click('rp-view');
  await js("window.__debug.settings({ pcTheme: 'dark' })"); await shot('pc-dark');
  await js("window.__debug.settings({ pcTheme: 'light', pcLayout: 'classic' })"); await js("window.__debug.go('home')"); await shot('pc-classic-light');

  await until("window.api.retroState().then(s => s.data.games.length === 12)", 'ROMs');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('.kind-retro.is-vitrine .rp-item[aria-current]')", 'Vitrine do Retrô');
  await shot('retro-light');
  await pad(3); await wait(300);
  await click('tab-setup');
  await until("!!document.querySelector('.retro-setup')", 'Consoles pela barra');
  await shot('retro-setup-light');
  await click('tab-picker');
  await until("!!document.querySelector('.kind-retro')", 'volta aos jogos');
  await pad(0); await wait(400); await shot('retro-sheet-light');
  await click('sheet-details'); await wait(400); await shot('retro-game-light');
  await pad(1); await wait(300);
  await js("window.__debug.settings({ retroTheme: 'dark' })"); await shot('retro-dark');
  await js("window.__debug.go('retro-setup')"); await shot('retro-setup-dark');
  await js("window.__debug.settings({ retroLayout: 'classic', retroTheme: 'light' })"); await js("window.__debug.go('retro')"); await shot('retro-classic-light');
}, dir => {
  const root = path.join(dir, 'snes'); fs.mkdirSync(root);
  for (let i = 1; i < 13; i++) fs.writeFileSync(path.join(root, `Jogo ${i}.sfc`), 'rom ' + i);
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro: { emulators: [], games: [], play: {}, systems: { snes: { dirs: [root], recursive: true, emulator: null, alt: null } } } }));
});
