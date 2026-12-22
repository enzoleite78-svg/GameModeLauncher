// Depois de npm run build: Ports e Recomps (v0.5 etapa 7).
// Os .exe achados ficam "a revisar"; nada vai para a estante sem confirmar. Confirma um (com console de origem),
// ignora outro e confere que o port aparece na estante. Nenhum .exe é executado (são arquivos vazios).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';

process.env.BOXART_NAMES = 'Corrida PS2 (USA)|Corrida PS2 (Europe)';
require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, pad, capture }) => {
  const until = async (code, what, tries = 50) => {
    for (let i = 0; i < tries; i++) { if (await js(code)) return; await wait(200); }
    assert.fail('esperando: ' + what);
  };
  await js("window.__debug.go('retro-setup-ports')");
  await until("document.querySelectorAll('[data-nav-key^=\"rs-port-review-\"]').length === 2", 'dois candidatos a revisar');
  assert.equal(await js("window.api.retroState().then(s => s.data.games.length)"), 0, 'nada na estante antes da revisão');
  assert.equal(await js("document.body.textContent.includes('unins000')"), false, 'desinstalador filtrado');

  await click('rs-port-review-0');
  await until("!!document.querySelector('[data-nav-key=\"rs-review-ok\"]')", 'formulário');
  assert.equal(await key(), 'rs-review-title');
  assert.equal(await js("document.querySelector('[data-nav-key=\"rs-review-ok\"]').disabled"), true, 'sem console de origem não confirma');
  await click('rs-review-origin');
  await until("!!document.querySelector('[data-nav-key=\"rs-origin-n64\"]')", 'lista de consoles');
  await click('rs-origin-n64');
  await until("!!document.querySelector('[data-nav-key=\"rs-review-ok\"]') && !document.querySelector('[data-nav-key=\"rs-review-ok\"]').disabled", 'origem escolhida');
  await click('rs-review-ok');
  await until("window.api.retroState().then(s => s.data.games.length === 1)", 'port confirmado');
  const g = await js("window.api.retroState().then(s => s.data.games[0])");
  assert.equal(g.system, 'ports');
  assert.equal(g.origin, 'n64');
  assert.equal(g.kind, 'recomp', 'nome com "Recomp" sugere recomp');
  assert.equal(path.basename(g.path), 'AventuraRecompiled.exe');

  await until("document.querySelectorAll('[data-nav-key^=\"rs-port-review-\"]').length === 1", 'sobrou um');
  await click('rs-port-review-0');
  await until("!!document.querySelector('[data-nav-key=\"rs-review-ignore\"]')", 'formulário 2');
  await click('rs-review-ignore');
  await until("!document.querySelector('[data-nav-key^=\"rs-port-review-\"]') && !!document.querySelector('[data-nav-key=\"rs-port-unignore\"]')", 'ignorado');

  // Port dentro do PlayStation 2: busca a pedido, entra na estante do console e recebe capa.
  await js("window.__debug.go('retro-setup-ps2')");
  await until("document.querySelector('.rs-detail h2')?.textContent === 'PlayStation 2'", 'tela do PS2');
  assert.equal(await js("!!document.querySelector('[data-nav-key^=\"rs-port-review-\"]')"), false, 'nas pastas de ROMs a busca espera o pedido');
  await click('rs-port-find');
  await until("!!document.querySelector('[data-nav-key=\"rs-port-review-0\"]')", 'exe na pasta do PS2');
  await click('rs-port-review-0');
  await until("!!document.querySelector('[data-nav-key=\"rs-review-place\"]')?.textContent.includes('PlayStation 2')", 'console já escolhido');
  await capture('port-review');
  await click('rs-review-ok');
  await until("window.api.retroState().then(s => s.data.games.some(g => g.atOrigin && g.origin === 'ps2'))", 'port no PS2');
  await capture('port-setup');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('[data-nav-key=rp-filter-ps2]')", 'filtro do PS2');
  await click('rp-filter-ps2');
  await until("document.querySelector('.rp-item[aria-current]')?.getAttribute('aria-label') === 'Corrida PS2' && document.querySelectorAll('.rp-item').length === 1", 'port entre os jogos de PS2');
  await js("document.querySelector('.rp-item[aria-current]').focus()"); await pad(0);
  await until("!!document.querySelector('[data-nav-key=sheet-art]')", 'ficha do port');
  assert.equal(await js("document.querySelector('[data-nav-key=sheet-play]').disabled"), false, 'port joga sem emulador');
  await click('sheet-art');
  await until("document.querySelectorAll('.box-studio .found-grid button').length === 2", 'capas do console de origem');
  await click('found-0');
  await until("!!document.querySelector('.face-front img')", 'capa na caixa do port');
  for (const part of ['back', 'spine', 'media', 'manual']) { await click('found-kind-' + part); assert.ok(await js("!!document.querySelector('[data-nav-key=studio-own]')"), 'imagem própria em ' + part); }
  await pad(1); await wait(300);
  // Voltar para a prateleira de Ports pela página do jogo.
  await js("document.querySelector('.rp-item[aria-current]').focus()"); await pad(2); await wait(400);
  await until("!!document.querySelector('.retro-game-page')", 'página do port');
  for (let i = 0; i < 6 && !(await js("!!document.querySelector('[data-nav-key=rg-port-place]')")); i++) { await pad(5); await wait(200); }
  await click('rg-port-place');
  await until("window.api.retroState().then(s => !s.data.games.some(g => g.atOrigin))", 'de volta a Ports e Recomps');
  console.log('Retro ports OK');
}, dir => {
  const root = path.join(dir, 'Ports');
  process.env.BOXART_FIXTURE = path.join(dir, 'capa.png');
  fs.writeFileSync(process.env.BOXART_FIXTURE, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=', 'base64'));
  for (const f of ['Aventura Recompilada/AventuraRecompiled.exe', 'Aventura Recompilada/unins000.exe', 'Corrida Nativa/corrida.exe', '../PS2/Corrida PS2/corrida2.exe']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} },
    retro: { emulators: [], games: [], play: {}, systems: { ports: { dirs: [root], recursive: true, emulator: null, alt: null }, ps2: { dirs: [path.join(dir, 'PS2')], recursive: true, emulator: null, alt: null } } } }));
});
