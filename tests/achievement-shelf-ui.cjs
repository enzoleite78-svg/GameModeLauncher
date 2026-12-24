const assert = require('node:assert/strict');
let calls = [], refreshed = 0;
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait }) => {
  await js("window.__debug.go('home')");
  await wait(400);
  await click('profile');
  await click('profile-shelf');
  assert.equal(await key(), 'award-all');
  // As conquistas da conta chegam em partes, sem tirar o foco nem esvaziar a lista.
  await wait(300); assert.match(await js("document.body.innerText"), /Buscando as conquistas/); assert.ok(await js("document.querySelectorAll('.award-card').length"));
  await wait(1500); assert.equal(refreshed, 2); assert.equal(await js("document.body.innerText.includes('Buscando as conquistas')"), false); assert.equal(await key(), 'award-all');
  const count = () => js("document.querySelectorAll('.award-card').length");
  const title = () => js("document.querySelector('.award-card strong').textContent");
  assert.ok(await count() < 50);
  assert.equal(await title(), 'Jogo 999');
  await click('award-steam');
  assert.match(await js("document.querySelector('.award-notice').textContent"), /Configurações/);
  await click('award-ra');
  await click('award-sort');
  assert.equal(await title(), 'Jogo 998');
  await click('award-sort');
  assert.equal(await title(), 'Jogo 000');
  await click('award-complete');
  assert.equal(await count(), 1);
  await click('award-all');
  assert.equal(await count(), 2);
  await click('award-complete');
  await js("document.querySelector('.award-card').focus()");
  for (let i=0; i<15; i++) await pad(13);
  const selected = await key();
  assert.ok(Number(selected.slice(11)) >= 15);
  assert.equal(await js("!!document.querySelector('[data-nav-key=award-game-0]')"), false);
  assert.deepEqual(calls, []);
  await pad(0);
  await wait(300);
  assert.equal(await key(), 'award-return');
  assert.deepEqual(calls, [['ra', selected.slice(11)]]);
  await pad(13);
  assert.equal(await key(), 'award-entry-0');
  assert.match(await js("document.querySelector('.award-entry').textContent"), /2025/);
  await pad(1);
  assert.equal(await key(), selected);
  await pad(1);
  await wait(300);
  assert.equal(await key(), 'profile-shelf');
  await pad(1);
  await js("window.__debug.go('quick-panel')");
  await wait(450);
  await click('quick-shelf');
  assert.equal(await key(), 'award-all');
  await pad(1);
  await wait(400);
  assert.equal(await key(), 'quick-tab-inicio');
}, () => {
  // Substitui exclusivamente os dois canais da estante no perfil isolado do Electron.
  const { ipcMain } = require('electron');
  const handle = ipcMain.handle.bind(ipcMain);
  const games = Array.from({length:1000}, (_,i) => ({
    source: i === 999 ? 'rpcs3' : 'ra', key:String(i), title:'Jogo '+String(i).padStart(3,'0'),
    cover:null, total:2, unlocked:i === 998 ? 2 : 1, complete:i>=998, lastUnlock:i, recent:[],
  }));
  ipcMain.handle = (channel, fn) => {
    if (channel === 'achievements:shelf') return handle(channel, () => ({
      games, totals:{unlocked:1001, achievements:2000, complete:2, platinums:1, raPoints:10},
      sources:{steam:'no-key', ra:'ok', rpcs3:'ok'},
    }));
    if (channel === 'achievements:shelfGame') return handle(channel, (_, source, key) => {
      calls.push([source,key]);
      return [{name:'Início', description:'Primeira partida', unlocked:true, date:Date.UTC(2025,4,4), icon:null}];
    });
    if (channel === 'achievements:refresh') return handle(channel, async () => { refreshed++; await new Promise(r => setTimeout(r, 600)); return { status: 'ok', changed: true, more: refreshed < 2 }; });
    return handle(channel, fn);
  };
});
