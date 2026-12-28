// Jogos de fora da Steam e jogos da Epic não instalados, com o controle. Nenhum programa real é aberto.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let at;
const opened = [];
require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, wait, capture, insertText }) => {
  const until = async (code, what) => { for (let i = 0; i < 80; i++) { if (await js(code)) return; await wait(100); } assert.fail('não apareceu: ' + what); };
  const has = k => `!!document.querySelector('[data-nav-key="${k}"]')`;
  await js("window.__debug.go('library')");
  await until(has('add-game'), 'botão Adicionar jogo');
  await click('add-game');
  await until(has('add-item-0'), 'programas do PC');
  assert.equal(await key(), 'add-browse');
  assert.deepEqual(await js("[...document.querySelectorAll('.add-list button')].map(b => b.textContent)"), ['Castelo Azul', 'Trem Noturno']);
  await capture('adicionar-lista');
  await js("document.querySelector('[data-nav-key=add-item-0]').focus()");
  await pad(0);
  await until(has('add-ok'), 'nome');
  assert.equal(await key(), 'add-ok');
  await capture('adicionar-nome');
  await pad(0);
  await until("!!document.querySelector('.game-page') && document.body.innerText.includes('Castelo Azul')", 'página do jogo');
  await until(has('game-local'), 'Editar jogo');
  assert.equal(await js(has('game-steam')), false);
  // Capa própria e argumentos.
  await click('game-local');
  await until(has('local-cover'), 'edição');
  await wait(300); await click('local-cover');
  await until(has('local-cover-clear'), 'capa salva');
  await js("document.querySelector('[data-nav-key=local-args]').focus()"); await insertText('-tela cheia');
  await wait(200); await capture('jogo-editar');
  await click('local-save');
  await until("!document.querySelector('.folder-dialog')", 'salvo');
  await until("(() => { const i = document.querySelector('.gp-cover img'); return i && i.src.startsWith('gameimg://store/') && i.naturalWidth > 0; })()", 'capa na página');
  await wait(500); await capture('jogo-adicionado');
  assert.equal(JSON.parse(fs.readFileSync(at('local-games.json'), 'utf8')).games[0].args.join('|'), '-tela|cheia');
  await assert.rejects(js("window.api.localAdd('C:/Windows/notepad.exe', 'x')"), /expirou/);
  // Arquivo escolhido à mão.
  await pad(1); await until(has('add-game'), 'biblioteca');
  await click('add-game'); await until(has('add-item-0'), 'programas');
  assert.equal(await js("document.querySelectorAll('.add-list button').length"), 1);
  await click('add-browse'); await until(has('add-ok'), 'nome do arquivo');
  await click('add-ok'); await until("document.body.innerText.includes('Solto')", 'jogo solto');
  // Tirar do launcher.
  await until(has('game-local'), 'edição'); await click('game-local'); await until(has('local-remove'), 'tirar');
  await wait(200); await click('local-remove'); await until(has('local-remove-ok'), 'confirmação');
  assert.equal(await key(), 'cancel');
  await click('local-remove-ok');
  await until(`${has('add-game')} && !document.body.innerText.includes('Solto')`, 'removido');
  assert.ok(fs.existsSync(at('Downloads/Solto.exe')));
  // Epic: não instalados (formato antigo e novo) aparecem só com a opção ligada.
  await js("window.__debug.go('settings-contas')"); await wait(200);
  await click('set-epicLibrary'); await wait(400);
  await js("window.__debug.go('library')"); await until(has('filter-owned'), 'filtro');
  await click('filter-owned');
  // A lista só desenha as linhas à vista, e a conta de verdade pode ter muitos jogos antes destes.
  await until(has('filter-store'), 'filtro de loja');
  for (let i = 0; i < 4 && !/Epic/.test(await js("document.querySelector('[data-nav-key=filter-store]').textContent")); i++) { await click('filter-store'); await wait(150); }
  await until(has('lib-epic:Orbit'), 'jogo da Epic');
  await until(has('lib-epic:Mar'), 'jogo da Epic nova');
  await wait(300); await capture('epic-nao-instalados');
  await js("document.querySelector('[data-nav-key=\"lib-epic:Orbit\"]').focus()");
  await pad(0); await until("!!document.querySelector('.game-page')", 'página da Epic');
  assert.equal(await js("document.querySelector('[data-nav-key=game-play]').textContent.trim()"), 'INSTALAR');
  await click('game-play');
  await until("document.body.innerText.includes('Continue a instalação')", 'aviso');
  assert.deepEqual(opened, ['com.epicgames.launcher://apps/ns%3Acat%3AOrbit?action=install']);
  await assert.rejects(js("window.api.installStoreGame('epic:Nada')"), /inválido/);
  console.log('Added games OK');
}, dir => {
  const { shell, dialog, nativeImage } = require('electron');
  at = p => path.join(dir, ...p.split('/'));
  const put = (file, body = '') => { fs.mkdirSync(path.dirname(at(file)), { recursive: true }); fs.writeFileSync(at(file), body); return at(file); };
  for (const [name, exe] of [['Castelo Azul', 'Jogos/Castelo/castelo.exe'], ['Trem Noturno', 'Jogos/Trem/trem.exe'], ['Desinstalar Trem', 'Jogos/Trem/unins000.exe']]) {
    fs.mkdirSync(at('Menu'), { recursive: true });
    assert.ok(shell.writeShortcutLink(at('Menu/' + name + '.lnk'), { target: put(exe) }));
  }
  const loose = put('Downloads/Solto.exe');
  const cover = put('capa.png', nativeImage.createFromBitmap(Buffer.from(Array.from({ length: 200 * 300 }, (_, i) => [180, 90 + i / 500, 40, 255]).flat()), { width: 200, height: 300 }).toPNG());
  dialog.showOpenDialog = async (_w, o) => ({ canceled: false, filePaths: [o.title === 'Escolha a capa' ? cover : loose] });
  shell.openExternal = async uri => { opened.push(uri); };
  put('EpicNova/cache/prod/catalog-cache.json', JSON.stringify({ items: { m: { item: { id: 'm', namespace: 'ns', title: 'Mar de Vidro', categories: [{ path: 'games' }],
    releaseInfo: [{ appId: 'Mar', platform: ['Windows'] }] } } } }));
  put('EpicNova/cache/prod/account/a/library-cache.json', JSON.stringify({ items: [{ owned: true, title: 'Mar de Vidro', appId: { itemId: 'm', appName: 'Mar' } }] }));
  put('ProgramData/Epic/EpicGamesLauncher/Data/Catalog/catcache.bin', Buffer.from(JSON.stringify([{ id: 'cat', namespace: 'ns', title: 'Órbita Perdida',
    categories: [{ path: 'games' }], releaseInfo: [{ appId: 'Orbit', platform: ['Windows'] }] }])).toString('base64'));
});
