// Biblioteca com os jogos da conta que não estão instalados.
const assert = require('node:assert/strict');
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait, capture }) => {
  await js("window.__debug.go('library')"); await wait(700);
  const before = await js("document.querySelectorAll('.card').length");
  assert.ok(before);
  await click('filter-owned'); await wait(300);
  assert.equal(await js("document.querySelectorAll('.card').length"), 3);
  assert.match(await js("document.querySelector('.card-badge').textContent"), /Não instalado/);
  await capture('library-owned');
  await pad(13);
  assert.equal(await key(), 'lib-steam:990001');
  await pad(0); await wait(500);
  assert.equal(await js("document.querySelector('[data-nav-key=game-play]').textContent.trim()"), 'INSTALAR');
  await pad(0); await wait(300);
  assert.equal(await js("document.body.innerText.includes('Confirme a instalação na janela da Steam')"), true);
  assert.equal(await js("!!document.querySelector('.launch-overlay')"), false);
  await pad(1); await wait(400);
  assert.equal(await key(), 'lib-steam:990001');
  // Família da Steam: mostrar, só os dela, esconder; vale nas duas listas e fica gravado.
  const names = () => js("[...document.querySelectorAll('.card')].map(c => c.innerText).join('|')"), label = () => js("document.querySelector('[data-nav-key=filter-family]').innerText");
  await click('filter-owned'); await wait(300); assert.match(await label(), /Mostrar/);
  assert.equal(await js("document.querySelectorAll('.card').length"), 3); assert.equal((await names()).split('Aventura B').length, 2, 'o que também é meu aparece uma vez');
  await click('filter-family'); await wait(400); assert.match(await label(), /Só os dela/); assert.equal(await js("document.querySelectorAll('.card').length"), 1); assert.match(await names(), /Jogo Emprestado/); await capture('library-familia');
  await click('filter-family'); await wait(400); assert.match(await label(), /Esconder/); assert.equal(await js("document.querySelectorAll('.card').length"), 2); assert.doesNotMatch(await names(), /Emprestado/);
  await click('filter-all'); await wait(300); assert.equal(await js("document.querySelectorAll('.card').length"), before - 1, 'o instalado da família também some');
  await click('filter-family'); await wait(400); assert.match(await label(), /Mostrar/); assert.equal(await key(), 'filter-family');
  await click('filter-all');
  assert.equal(await js("document.querySelectorAll('.card').length"), before);
}, () => {
  const { ipcMain } = require('electron');
  let library;
  const handle = ipcMain.handle.bind(ipcMain);
  const game = (appId, name) => ({ id: 'steam:' + appId, source: 'steam', store: 'steam', appId, name, installed: false, sizeBytes: 0, playtimeMin: 0, lastPlayed: 0 });
  ipcMain.handle = (channel, fn) => (channel === 'library:refresh' && (library = fn), handle)(channel, channel === 'steam:owned' ? () => ({ status: 'ok', games: [game(990001, 'Aventura A'), game(990002, 'Aventura B')] })
    : channel === 'steam:family' ? async e => ({ ids: [990003, (await library(e)).games.find(g => g.source === 'steam').appId], games: [{ ...game(990003, 'Jogo Emprestado'), family: true }, { ...game(990002, 'Aventura B'), family: true }] })
    : channel === 'steam:install' ? (_, id) => { assert.equal(id, 990001); } : fn);
});
