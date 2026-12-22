const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
let toggle;
let game;
const registered = new Set();

require('./electron-ui.cjs')(__filename, async ({ js, wait }) => {
  const { BrowserWindow } = require('electron');
  async function open() {
    assert.equal(typeof toggle, 'function');
    toggle();
    // A segunda janela pode inicializar devagar sob carga; a mesma condição continua obrigatória.
    const deadline=Date.now()+60_000;
    while(Date.now()<deadline) {
      const win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#overlay'));
      if (win && win.isVisible() && !win.webContents.isLoading()) {
        const run = code => win.webContents.executeJavaScript(code);
        await run('navigator.getGamepads=()=>[];void 0');
        // Aguarda o primeiro foco do Windows após showInactive.
        await wait(200);
        const key = () => run('document.activeElement.dataset.navKey');
        const action = async a => { win.webContents.send('pause:action', a); await wait(120); };
        const click = async id => {
          // A troca de tela destrói o frame. Envia A sem aguardar JavaScript
          // nesse frame depois que o processo principal já fechou a janela.
          await run('document.querySelector("[data-nav-key=pause-' + id + ']").focus()');
          await action('accept');
        };
        for (let n = 0; n < 30 && !await key(); n++) await wait(100);
        assert.equal(await key(), 'pause-resume');
        await assert.rejects(run('window.api.getCatalog()'));
        return { win, run, key, action, click };
      }
      await wait(100);
    }
    assert.fail('O overlay não abriu');
  }
  // v1.1: fora de uma partida, Ctrl+Shift+Home não fica registrado no Windows.
  assert.ok(!registered.has('Control+Shift+Home'));
  assert.ok(!registered.has('Control+Shift+End'));
  // O scanner lê uma ROM fictícia. O spawn abaixo é interceptado antes de iniciar o aplicativo.
  let id;
  for (let i = 0; i < 50 && !id; i++) {
    id = await js('window.api.retroState().then(s => s.data.games[0]?.id)');
    if (!id) await wait(100);
  }
  assert.ok(id);
  await js('window.api.retroLaunch(' + JSON.stringify(id) + ')');
  for (let i = 0; i < 50 && !registered.has('Control+Shift+Home'); i++) await wait(100);
  assert.ok(registered.has('Control+Shift+Home') && registered.has('Control+Shift+End'));
  const inside = await open();
  assert.match(await inside.run('document.querySelector("h1").textContent'), /Aurora/);
  await inside.action('right');
  assert.equal(await inside.key(), 'pause-capture');
  // O clique mantém a janela aberta enquanto aguarda a confirmação.
  await inside.run('document.querySelector("[data-nav-key=pause-close]").click()');
  await wait(200);
  assert.equal(await inside.key(), 'pause-cancel');
  await inside.action('right');
  assert.equal(await inside.key(), 'pause-confirm');
  await inside.action('back');
  assert.equal(await inside.key(), 'pause-close');
  // O teclado só volta a valer depois da trava que evita o mesmo aperto chegar por duas fontes.
  await wait(750);
  inside.win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
  await wait(300);
  assert.ok(inside.win.isDestroyed());
  const route = await open();
  await route.click('settings');
  for (let i = 0; i < 30 && !await js('!!document.querySelector(".settings-screen")'); i++) await wait(100);
  assert.ok(route.win.isDestroyed());
  assert.ok(await js('!!document.querySelector(".settings-screen")'));
  const home = await open();
  await home.click('home');
  for (let i = 0; i < 30 && await js('!!document.querySelector(".settings-screen")'); i++) await wait(100);
  assert.ok(home.win.isDestroyed());
  assert.ok(await js('!document.querySelector(".settings-screen")'));
  // Ao fechar o emulador, os atalhos são devolvidos ao Windows.
  game.exitCode = 0;
  game.emit('exit', 0);
  for (let i = 0; i < 50 && registered.has('Control+Shift+Home'); i++) await wait(100);
  assert.ok(!registered.has('Control+Shift+Home') && !registered.has('Control+Shift+End'));
  // O mesmo callback é o que o Guide usa fora da partida.
  // O documento do launcher não tem acesso ao canal privilegiado do pause.
  await assert.rejects(js("window.api.pause('state')"));
  const outside = await open();
  assert.ok(await outside.run('document.querySelector("[data-nav-key=pause-close]").disabled'));
  for (const id of ['suspend', 'shutdown']) {
    // Clica no botão específico, sem depender do foco do Windows entre dois IPCs.
    await outside.run('{const button=document.querySelector("[data-nav-key=pause-' + id + ']");button.focus();button.click();}');
    for(let i=0;i<30&&await outside.key()!=='pause-cancel';i++)await wait(100);
    assert.equal(await outside.key(),'pause-cancel');
    await outside.action('back');
    for(let i=0;i<30&&await outside.key()!=='pause-'+id;i++)await wait(100);
    assert.equal(await outside.key(),'pause-'+id);
  }
  await outside.action('back');
  assert.ok(outside.win.isDestroyed());

  console.log('Pause dentro e fora da partida, canais, rotas, foco e Voltar OK');
}, dir => {
  const { globalShortcut } = require('electron');
  globalShortcut.register = (key, cb) => {
    if (key === 'Control+Shift+Home') toggle = cb;
    registered.add(key);
    return true;
  };
  globalShortcut.unregister = key => { registered.delete(key); };
  const roms = path.join(dir, 'roms');
  fs.mkdirSync(roms);
  fs.writeFileSync(path.join(roms, 'Aurora.sfc'), 'Teste');
  const emulator = { id: 'emu-retroarc', preset: 'retroarch', name: 'RetroArch', exe: path.join(dir, 'retroarch.exe'),
    args: ['{rom}'], workdir: null, systems: ['snes'] };
  fs.writeFileSync(emulator.exe, '');
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({
    version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { snes: {
      dirs: [roms], recursive: false, emulator: emulator.id, alt: null,
    } } },
  }));
  const cp = require('node:child_process');
  const spawn = cp.spawn;
  cp.spawn = (exe, ...args) => {
    assert.doesNotMatch(exe, /(?:taskkill|shutdown)\.exe$/i);
    if (exe !== emulator.exe) return spawn(exe, ...args);
    const child = game = Object.assign(new EventEmitter(), { pid: 99999999, exitCode: null });
    setImmediate(() => child.emit('spawn'));
    return child;
  };
});
