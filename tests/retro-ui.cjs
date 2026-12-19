// Depois de npm run build: estante do Museu no modo Retrô (v0.5 etapa 5).
// Abre a estante, pega uma caixa, abre a ficha (A de novo), favorita, tenta jogar (emulador ausente →
// mensagem clara, nada é executado), volta com B até o Header e confere que sair do Retrô fecha o Museu.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';

require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key }) => {
  const send = k => js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)} }))`);
  const until = async (code, what, tries = 60) => {
    for (let i = 0; i < tries; i++) { if (await js(code)) return; await wait(200); }
    assert.fail('esperando: ' + what);
  };
  await until("window.api.retroState().then(s => s.data.games.length === 2)", 'leitura das ROMs');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('.shelf-focus') && !!document.querySelector('#museum canvas')", 'estante aberta');
  assert.equal(await js("document.documentElement.dataset.shelf"), '');
  assert.equal(await js("document.getElementById('museum').hidden"), false);
  assert.equal(await key(), 'shelf');
  await until("!window.Museum.isFilling() && !window.Museum.isWide()", 'entrar na primeira prateleira');

  // A pega a caixa; A de novo (com ela na mão) abre a ficha do jogo selecionado
  await send('Enter');
  await wait(900);
  await send('Enter');
  await until("!!document.querySelector('.retro-sheet')", 'ficha aberta', 20);
  const title = await js("window.Museum.current().game.title");
  const id = await js("window.Museum.current().game.id");
  assert.equal(await js("document.querySelector('.retro-sheet h2').textContent"), title);
  assert.equal(await key(), 'sheet-play');

  await click('sheet-fav');
  const fav = await js(`window.api.retroState().then(s => s.data.play[${JSON.stringify(id)}]?.favorite)`);
  assert.equal(await js('window.Museum.current().game.id'), id, 'favoritar não reconstrói a estante');
  assert.equal(fav, true);

  // Jogar com o emulador ausente: erro claro, nada é executado
  await click('sheet-play');
  await until("[...document.querySelectorAll('.toast')].some(t => /Não encontrei o Snes9x/.test(t.textContent))", 'aviso do emulador ausente', 20);

  // B fecha a ficha → volta ao Museu; B até a visão geral → Header
  await send('Escape');
  await until("!document.querySelector('.retro-sheet')", 'ficha fechada', 10);
  await wait(200);
  assert.equal(await key(), 'shelf');
  for (let i = 0; i < 6 && (await key()) === 'shelf'; i++) { await send('Escape'); await wait(500); }
  assert.equal(await key(), 'mode-retro', 'B na visão geral sobe para o Header');

  // Sair do Retrô fecha o Museu e devolve o fundo normal
  await js("window.__debug.go('home')");
  await wait(600);
  assert.equal(await js("document.getElementById('museum').hidden"), true);
  assert.equal(await js("document.documentElement.dataset.shelf ?? null"), null);
  assert.equal(await js("window.Museum.isActive()"), false);
  console.log('Retro shelf OK');
}, dir => {
  const root = path.join(dir, 'roms');
  fs.mkdirSync(root, { recursive: true });
  for (const n of ['Cavaleiro de Bronze (USA).sfc', 'Planeta Azul.sfc']) fs.writeFileSync(path.join(root, n), 'rom');
  const snes9x = { id: 'emu-000snes9', preset: 'snes9x', name: 'Snes9x', exe: path.join(dir, 'nao-existe', 'snes9x-x64.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} },
    retro: { emulators: [snes9x], games: [], play: {}, systems: { snes: { dirs: [root], recursive: true, emulator: snes9x.id, alt: null } } } }));
});
