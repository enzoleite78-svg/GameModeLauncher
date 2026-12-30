const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
let music, opened = [];
require('./electron-ui.cjs')(__filename, async ({ js, key, pad, click, wait, capture, catalog }) => {
  const until = async code => { for (let i = 0; i < 40 && !await js(code); i++) await wait(100); assert.ok(await js(code), code); };
  await js("window.__debug.go('settings-perfil')"); await wait(300);
  assert.equal(await key(), 'cat-perfil');
  // Atalho com destino vence o foco lembrado: na categoria, numa opção dela e com as Configurações já abertas.
  const lands = async (id, title) => { await wait(300); assert.equal(await key(), 'cat-' + id); assert.equal(await js("document.querySelector('.settings-pane h2').textContent"), title); assert.equal(await js("document.querySelector('.settings-rail [aria-current=page]').dataset.navKey"), 'cat-' + id); };
  const focus = k => js(`document.querySelector('[data-nav-key="${k}"]').focus()`), leave = async () => { await js("window.__debug.go('home')"); await wait(200); };
  await focus('cat-backup'); await lands('backup', 'Backup e aplicativos'); await leave(); await js("window.__debug.go('settings-contas')"); await lands('contas', 'Contas e chaves');
  await focus('rescan'); await leave(); await js("window.__debug.go('settings-nuvem')"); await lands('nuvem', 'Nuvem e Google Drive');
  await js("window.__debug.go('settings-social')"); await lands('social', 'Conquistas e Discord');
  // Botão de outra tela: em Detalhes, vai direto para onde fica o endereço.
  await js("window.__debug.go('details')"); await until("!!document.querySelector('[data-nav-key=details-settings]')"); await click('details-settings'); await lands('backup', 'Backup e aplicativos'); await js("window.__debug.go('settings-social')"); await wait(300);
  // Sem destino, volta para onde a pessoa estava.
  await leave(); await click('tab-settings'); await lands('social', 'Conquistas e Discord');
  await js("window.__debug.go('settings-perfil')"); await wait(300);
  // Direcional troca a categoria, A entra e B volta um nível por vez.
  await pad(13); await wait(150);
  assert.equal(await key(), 'cat-contas');
  assert.equal(await js("document.querySelector('.settings-pane h2').textContent"), 'Contas e chaves');
  await pad(0); await wait(100);
  assert.equal(await key(), 'rescan');
  await pad(1); await wait(100);
  assert.equal(await key(), 'cat-contas');
  await pad(5); await wait(100);
  assert.equal(await key(), 'cat-nuvem');
  await pad(4); await wait(100);
  assert.equal(await key(), 'cat-contas');
  // Link da chave e colagem.
  await click('steam-link');
  await click('grid-link');
  assert.deepEqual(opened, ['https://steamcommunity.com/dev/apikey', 'https://www.steamgriddb.com/profile/preferences/api']);
  await click('steam-paste');
  assert.equal(await js("document.querySelector('[data-nav-key=steam-input]').value.length"), 32);
  assert.equal(await key(), 'steam-save');
  // Nenhuma linha pode passar da coluna, em nenhuma categoria.
  for (const id of ['perfil','contas','nuvem','aparencia','inicio','som','controles','social','rapido','rede','retro','sistema','backup']) {
    await click('cat-' + id);
    assert.deepEqual(await js("[...document.querySelectorAll('.settings-pane [data-nav]')].filter(e => { const p = document.querySelector('.settings-pane').getBoundingClientRect(), r = e.getBoundingClientRect(); return r.right > p.right || r.left < p.left || e.scrollWidth > e.clientWidth + 2; }).map(e => e.dataset.navKey)"), [], id);
  }
  // Música escolhida toca no modo PC e para no Retrô.
  await js(`window.__plays = []; const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__audio = this; window.__plays.push(this.src); return play.call(this); }; void 0`);
  await click('cat-som');
  await click('music-choose');
  await until('!!window.__audio && !window.__audio.paused && window.__audio.volume > 0');
  assert.equal((await catalog()).settings.music, true);
  assert.match(await js('window.__audio.src'), /^gameimg:\/\/sound\/music\/[0-9a-f]{8}$/);
  await capture('settings-music');
  await js("window.__debug.go('retro')");
  await until('window.__audio.paused');
  await js("window.__debug.go('home')"); await wait(100);
  await js("window.__debug.go('settings-som')"); await wait(300);
  await click('music-remove');
  assert.equal(await js("!!document.querySelector('[data-nav-key=music-remove]')"), false);
  // Novo perfil pela interface.
  await click('cat-perfil');
  await click('person-new');
  assert.equal(await key(), 'person-name');
  await click('person-name');
  await click('key-0');
  await pad(1); await wait(150);
  await capture('settings-profile');
  await click('person-save'); await wait(200);
  assert.equal((await js('window.api.profiles()')).list.length, 2);
  await until("document.querySelectorAll('.person').length === 3");
}, dir => {
  const { shell, dialog, clipboard } = require('electron');
  shell.openExternal = async url => { opened.push(url); };
  Object.defineProperty(clipboard, 'readText', { value: async () => 'a'.repeat(32) });
  // WAV mudo de 2 s, gerado aqui.
  const size = 16000 * 2, wav = Buffer.alloc(44 + size, 0);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + size, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(size, 40);
  music = path.join(dir, 'tema.wav');
  fs.writeFileSync(music, wav);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [music] });
});
