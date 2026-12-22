// Depois de npm run build: Ports e Recomps (v0.5 etapa 7).
// Os .exe achados ficam "a revisar"; nada vai para a estante sem confirmar. Confirma um (com console de origem),
// ignora outro e confere que o port aparece na estante. Nenhum .exe é executado (são arquivos vazios).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key }) => {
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

  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('.shelf-focus') || !!document.querySelector('.rp-row')", 'estante com o port');
  console.log('Retro ports OK');
}, dir => {
  const root = path.join(dir, 'Ports');
  for (const f of ['Aventura Recompilada/AventuraRecompiled.exe', 'Aventura Recompilada/unins000.exe', 'Corrida Nativa/corrida.exe']) {
    fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), '');
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} },
    retro: { emulators: [], games: [], play: {}, systems: { ports: { dirs: [root], recursive: true, emulator: null, alt: null } } } }));
});
