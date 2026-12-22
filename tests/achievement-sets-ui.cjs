// Filtro de conquistas por DLC na página do jogo, com o canal substituído no perfil isolado.
const assert = require('node:assert/strict');
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait, capture }) => {
  await js("window.__debug.go('game')");
  for (let i = 0; i < 40 && !await js("!!document.querySelector('.achievement-sets')"); i++) await wait(100);
  const names = () => js("[...document.querySelectorAll('.achievements li strong')].map(e => e.textContent)");
  const head = () => js("document.querySelector('.achievements h2 span').textContent");
  assert.match(await head(), /^2 de 5/);
  await js("document.querySelector('[data-nav-key=achievement-0]').focus()");
  await pad(12);
  assert.equal(await key(), 'achievement-set--1');
  await pad(15); await pad(15);
  assert.equal(await key(), 'achievement-set-1');
  await pad(0);
  assert.deepEqual(await names(), ['Expansão A', 'Expansão B']);
  assert.match(await head(), /^1 de 2 · 50%/);
  await click('achievement-missing');
  assert.deepEqual(await names(), ['Expansão B']);
  await capture('achievement-sets');
  await pad(13);
  assert.equal(await key(), 'achievement-0');
  await click('achievement-set--1');
  assert.equal((await names()).length, 3);
}, () => {
  const { ipcMain } = require('electron');
  const handle = ipcMain.handle.bind(ipcMain);
  const item = (name, unlocked, set) => ({ name, description: 'Descrição de ' + name, unlocked, set, icon: null });
  ipcMain.handle = (channel, fn) => handle(channel, channel !== 'game:achievements' ? fn : () => ({ status: 'ok',
    sets: [{ name: 'Jogo base', dlc: false }, { name: 'Coração de Pedra', dlc: true }],
    items: [item('Base A', true, 0), item('Expansão A', true, 1), item('Base B', false, 0), item('Base C', false, 0), item('Expansão B', false, 1)] }));
});
