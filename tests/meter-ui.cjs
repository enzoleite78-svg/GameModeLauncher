// Medidor por cima do jogo: escolha pelo controle, janela no canto, menu de pausa e fim da partida.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
process.env.CONSOLE_FIXTURE = '1';
let quickShortcut, pauseShortcut, child;

require('./electron-ui.cjs')(__filename, async ({ js, key, click, pad, wait, catalog, capture }) => {
  const { BrowserWindow, screen } = require('electron');
  const main = BrowserWindow.getAllWindows()[0];
  const find = hash => BrowserWindow.getAllWindows().find(w => !w.isDestroyed() && w.webContents.getURL().endsWith(hash));
  async function until(check, label, timeout = 8000) {
    for (const end = Date.now() + timeout; Date.now() < end; await wait(100)) if (await check()) return;
    assert.fail(label);
  }
  const text = () => find('#hud')?.webContents.executeJavaScript("document.querySelector('.meter')?.innerText ?? ''") ?? '';
  const settings = async () => (await catalog()).settings;
  const at = async wanted => { for (let i = 0; i < 40 && await key() !== wanted; i++) await pad(13); assert.equal(await key(), wanted); };

  let id;
  for (let i = 0; i < 50 && !id; i++) { id = await js('window.api.retroState().then(s=>s.data.games[0]?.id)'); if (!id) await wait(100); }
  await js('window.api.retroLaunch(' + JSON.stringify(id) + ')');
  await until(() => typeof quickShortcut === 'function' && typeof pauseShortcut === 'function', 'Atalhos durante a partida');
  await wait(3500);
  assert.equal((await settings()).meterLevel, 'off');
  assert.equal(find('#hud'), undefined, 'Desligado de fábrica');

  // Escolha só com o controle, na aba Desempenho.
  await js("window.__debug.go('home')"); await wait(250);
  main.focus(); quickShortcut();
  await until(() => js("!!document.querySelector('.quick-drawer[open]')"), 'Painel');
  await js("window.__debug.go('quick-tab-desempenho')"); await until(() => js("!!document.querySelector('[data-nav-key=meter-level-basic]')"), 'Níveis');
  await js("document.querySelector('[data-nav-key=quick-tab-desempenho]').focus()");
  await pad(0); assert.equal(await key(), 'meter-level-off');
  await pad(13); assert.equal(await key(), 'meter-level-basic');
  await pad(0);
  await until(async () => (await settings()).meterLevel === 'basic', 'Nível guardado');
  // Com o launcher na frente ele espera escondido; com o jogo na frente, aparece.
  await until(() => find('#hud'), 'Janela criada'); await wait(1500);
  assert.equal(find('#hud').isVisible(), false);
  main.isFocused = () => false;
  await until(async () => /RAM/.test(await text()), 'Medidor na tela');
  await until(async () => /CPU/.test(await text()), 'CPU a partir da segunda leitura');
  assert.doesNotMatch(await text(), /FPS/, 'Sem a permissão, o FPS não aparece');
  const box = () => find('#hud').getBounds(), area = screen.getDisplayMatching(main.getBounds()).bounds;
  await until(() => box().x === area.x + 12 && box().y === area.y + 12, 'Canto de cima à esquerda');
  assert.equal(find('#hud').isFocusable(), false);
  // Nada do texto passa da caixa, no maior nível e na letra maior.
  await click('meter-level-all'); await click('meter-size'); await wait(1500);
  assert.equal((await settings()).meterSize, 'large');
  assert.deepEqual(await find('#hud').webContents.executeJavaScript("(()=>{const m=document.querySelector('.meter');return [m.scrollHeight<=m.clientHeight,[...m.querySelectorAll('div')].every(d=>d.scrollWidth<=d.clientWidth)]})()"), [true, true]);
  await capture('medidor-aba');
  fs.writeFileSync(path.join(__dirname, '../.captures/medidor-tudo.png'), (await find('#hud').webContents.capturePage()).toPNG());
  // Com a tela em escala, o Windows arredonda a janela para um pixel físico e o Electron devolve a borda uma unidade ao lado.
  const round = screen.getDisplayMatching(main.getBounds()).scaleFactor > 1 ? 1 : 0;
  await click('meter-corner'); await until(() => Math.abs(box().x + box().width - (area.x + area.width - 12)) <= round, 'Canto de cima à direita');
  // Personalizado, item por item.
  await click('meter-level-custom'); await click('meter-item-ram');
  assert.ok(!(await settings()).meterItems.includes('ram'));
  await until(async () => !/RAM/.test(await text()), 'Item desligado some');
  // A tela não recebe pasta nem processo do jogo.
  assert.deepEqual(Object.keys((await js("window.api.quick('read')")).metrics.game).sort(), ['start', 'title']);
  assert.match((await js("window.api.quick({meter:{shutdownOnMenuExit:true}})")).error, /inválido/);
  // Permissão de mentira: o botão apertado some e o foco continua na aba.
  await at('meter-fps-enable'); await pad(0);
  await until(() => js("/Permissão dada/.test(document.querySelector('.meter-controls').innerText)"), 'Permissão dada');
  await until(async () => await key() === 'meter-fps-disable', 'Foco depois de ativar');
  await pad(0);
  await until(() => js("!!document.querySelector('[data-nav-key=meter-fps-enable]')"), 'Permissão removida');
  await until(async () => /^meter-/.test(await key() ?? ''), 'Foco depois de remover');
  await click('meter-level-basic');
  await js("document.querySelector('[data-nav-key=quick-back]').click()"); await until(() => js("!document.querySelector('.quick-drawer')"), 'Painel fechado');

  // O menu de pausa esconde o medidor.
  await until(() => find('#hud').isVisible(), 'Medidor à vista');
  pauseShortcut();
  await until(() => find('#overlay') && !find('#overlay').webContents.isLoading(), 'Menu de pausa', 60000);
  await until(() => !find('#hud').isVisible(), 'Escondido no menu');
  const overlay = find('#overlay');
  await until(() => overlay.webContents.executeJavaScript("document.activeElement?.dataset.navKey==='pause-resume'"), 'Menu pronto');
  // A mesma aba funciona por cima do jogo.
  quickShortcut();
  await until(() => overlay.webContents.executeJavaScript("!!document.querySelector('.quick-drawer[open]')"), 'Painel no jogo');
  await overlay.webContents.executeJavaScript("document.querySelector('[data-nav-key=quick-tab-desempenho]').click()"); await wait(400);
  await overlay.webContents.executeJavaScript("document.querySelector('[data-nav-key=meter-level-fps]').click()");
  await until(async () => (await settings()).meterLevel === 'fps', 'Ajuste feito por cima do jogo');
  await until(() => overlay.webContents.executeJavaScript("!!document.querySelector('[data-nav-key=meter-fps-enable]')"), 'Permissão no jogo');
  await overlay.webContents.executeJavaScript("document.querySelector('[data-nav-key=meter-level-basic]').click()");
  await until(async () => (await settings()).meterLevel === 'basic', 'Básico de novo');
  overlay.webContents.send('pause:action', 'back');
  await until(() => overlay.webContents.executeJavaScript("!document.querySelector('.quick-drawer')"), 'Painel fecha no jogo');
  await overlay.webContents.executeJavaScript("document.querySelector('[data-nav-key=pause-resume]').click()");
  await until(() => !find('#overlay'), 'Menu fechado'); await until(() => find('#hud')?.isVisible(), 'Medidor de volta');

  // A partida acaba: a janela some sozinha.
  child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0);
  await until(() => !find('#hud'), 'Medidor fechado com o jogo');
}, dir => {
  const { globalShortcut } = require('electron');
  const roms = path.join(dir, 'roms');
  fs.mkdirSync(roms);
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'Teste');
  const emulator = { id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: path.join(dir, 'retroarch.exe'), args: ['{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(emulator.exe, '');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { snes: { dirs: [roms], recursive: false, emulator: emulator.id, alt: null } } },
  }));
  const cp = require('node:child_process'), spawn = cp.spawn;
  cp.spawn = (exe, ...args) => {
    if (exe !== emulator.exe) return spawn(exe, ...args);
    child = Object.assign(new EventEmitter(), { pid: 99999999, exitCode: null });
    setImmediate(() => child.emit('spawn'));
    return child;
  };
  globalShortcut.register = (name, fn) => {
    if (name === 'Control+Shift+End') quickShortcut = fn;
    if (name === 'Control+Shift+Home') pauseShortcut = fn;
    return true;
  };
});
