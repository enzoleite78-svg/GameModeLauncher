// Revistas e guias e a montagem da caixa: busca, download, leitura, estantes do Museu e manual do jogo.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.env.RETRO_STABLE_MS ??= '50';
process.env.BOXART_NAMES = 'Jogo 1 (USA)|Jogo 1 (Japan)';
require('./electron-ui.cjs')(__filename, async ({ js, wait, click, key, capture, pad }) => {
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } assert.fail('esperando: ' + what); };
  await until("window.api.retroState().then(s => s.data.games.length === 12)", 'ROMs');
  await js("window.__debug.go('retro')");
  await until("!!document.querySelector('.rp-item[aria-current]')", 'seletor');
  await wait(300);
  // Revistas: sugestão → resultados → download → coleção → leitor.
  await click('rp-reading');
  await until("!!document.querySelector('[data-nav-key=read-idea-0]')", 'sala de leitura');
  await capture('reading-empty');
  await click('read-idea-0');
  await until("document.querySelector('[data-nav-key=found-0] img')?.naturalWidth > 0", 'resultado com capa');
  await capture('reading-search');
  await click('found-0');
  await until("window.api.readingList().then(l => l.length === 1 && l[0].pages === 4)", 'revista baixada');
  await pad(1); await wait(200);
  await until("!!document.querySelector('.read-own img')", 'coleção');
  const id = await js("window.api.readingList().then(l => l[0].id)");
  await capture('reading-mine');
  await click('read-' + id);
  await until("document.querySelector('.retro-reader h2')?.textContent === 'Página 1 de 4'", 'leitor');
  await pad(5); await pad(5); await wait(200);
  await pad(1); await wait(300);
  assert.equal(await key(), 'read-' + id, 'fechar o leitor volta à revista');
  assert.equal(await js("window.api.readingList().then(l => l[0].page)"), 2, 'a leitura continua de onde parou');
  await pad(1); await wait(300);
  assert.equal(await key(), 'rp-reading');

  // Montar a caixa: capa trocada sem sair, manual baixado e livrinho aberto.
  await js("document.querySelector('.rp-item[aria-current]').focus()");
  await pad(0);
  await until("!!document.querySelector('[data-nav-key=sheet-art]')", 'ficha');
  await click('sheet-art');
  await until("document.querySelectorAll('.box-studio .found-grid button').length === 2", 'opções de capa');
  await click('found-0');
  await until("!!document.querySelector('.face-front img')", 'capa na caixa');
  await wait(700); await capture('studio-front');
  await pad(2); await wait(700);
  assert.ok(await js("!!document.querySelector('.studio-box.view-spine')"), 'X vira a caixa');
  await click('found-kind-manual');
  await until("!!document.querySelector('[data-nav-key=manual-0]')", 'manuais');
  await click('manual-0');
  await until("!!document.querySelector('[data-nav-key=studio-read]')", 'livrinho pronto');
  await wait(700); await capture('studio-manual');
  await click('studio-read');
  await until("!!document.querySelector('.retro-reader')", 'livrinho aberto');
  await pad(1); await wait(300);
  assert.equal(await key(), 'studio-read');
  await pad(1); await wait(300);
  assert.match(await key(), /^rp-/);

  // Museu: as estantes ao lado mostram a revista e o convite para procurar guias.
  await click('rp-museum');
  await until("window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()", 'Museu');
  await js("window.Museum.back()"); await wait(1200);
  for (let i = 0; i < 6 && !(await js("/Guias|Revistas/.test(document.querySelector('.shelf-bar')?.textContent ?? '')")); i++) { await pad(15); await wait(250); }
  await wait(900); await capture('museum-racks');
  for (let i = 0; i < 3; i++) { await pad(15); await wait(250); }
  await wait(900); await capture('museum-guides');
  await pad(0);
  await until("document.querySelector('.reading-room [aria-current]')?.dataset.navKey === 'read-tab-guide'", 'estante vazia abre a busca de guias');
  await pad(1); await wait(300);
  assert.equal(await key(), 'shelf');
  // Pedir o Museu com ele aberto não prende a tela em 'Abrindo'.
  await js("window.dispatchEvent(new Event('open-museum'))"); await wait(300);
  assert.ok(await js("!!document.querySelector('.retro-shelf.museum')"));
}, dir => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jMhkAAAAASUVORK5CYII=';
  process.env.BOXART_FIXTURE = path.join(dir, 'capa.png');
  fs.writeFileSync(process.env.BOXART_FIXTURE, Buffer.from(png, 'base64'));
  process.env.READING_FIXTURE = path.join(dir, 'reading.json');
  const files = [{ name: 'a_jp2.zip', filecount: 4 }];
  fs.writeFileSync(process.env.READING_FIXTURE, JSON.stringify({ page: png, metadata: { SNESManuals: { files: [{ name: 'Jogo 1 (USA)_jp2.zip', filecount: 3 }] }, np1: { files } },
    search: { response: { numFound: 1, docs: [{ identifier: 'np1', title: 'Revista de teste #1', year: 1990 }] } } }));
  const root = path.join(dir, 'snes'); fs.mkdirSync(root);
  for (let i = 1; i < 13; i++) fs.writeFileSync(path.join(root, `Jogo ${i}.sfc`), 'rom ' + i);
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, migrated: true, onboardingDone: true,
    userData: { favorites: [], progress: {} }, retro: { emulators: [], games: [], play: {}, systems: { snes: { dirs: [root], recursive: true, emulator: null, alt: null } } } }));
});
