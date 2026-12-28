// Menu HOME de cada console do Retrô (v1.8): o visual certo em cada um, tudo dentro da tela e letras legíveis. Nada real é aberto.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
process.env.RETRO_STABLE_MS ??= '50';
const exts = { nes: 'nes', snes: 'sfc', n64: 'z64', gc: 'rvz', gba: 'gba', ps1: 'chd', ps2: 'iso', psp: 'cso', vita: 'vpk', xbox: 'iso', x360: 'iso', ps3: 'iso', md: 'md' };
let child, toggle;
require('./electron-ui.cjs')(__filename, async ({ js, wait }) => {
  const { BrowserWindow } = require('electron'), missing = [];
  const until = async (code, label) => { for (let i = 0; i < 80; i++) { if (typeof code === 'function' ? await code() : await js(code)) return; await wait(60); } assert.fail(label); };
  await until("window.api.retroState().then(s => s.data.games.length > 9)", 'ROMs'); await wait(500);
  const games = await js("window.api.retroState().then(s => s.data.games.map(g => [g.system, g.id]))");
  for (const system of Object.keys(exts)) {
    const id = games.find(g => g[0] === system)?.[1];
    if (!id) { missing.push(system); continue; }
    toggle = undefined; // O fim do jogo anterior depende da lista de processos do Windows, que pode demorar.
    await until(() => js(`window.api.retroLaunch(${JSON.stringify(id)}).then(() => true, e => { if (/Já existe/.test(e.message)) return false; throw e; })`), 'Abrir ' + system);
    await until(() => !!toggle, 'Atalho ' + system); toggle();
    let win; await until(() => (win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#overlay'))) && win.isVisible() && !win.webContents.isLoading(), 'Menu ' + system);
    const run = code => win.webContents.executeJavaScript(code);
    await until(() => run("document.activeElement?.dataset.navKey === 'pause-resume' && !!document.querySelector('.cs-battery span')"), 'Pronto ' + system); await wait(350);
    const shot = async name => fs.writeFileSync(path.join(__dirname, '../.captures', name + '.png'), (await win.webContents.capturePage()).toPNG());
    const act = async a => { win.webContents.send('pause:action', a, 'xbox', true); await wait(120); };
    const kind = system === 'md' ? 'universal' : system;
    assert.equal(await run("document.querySelector('.cs-stage').dataset.kind"), kind);
    const see = await run(`(() => {
      const lum = c => { const [r, g, b] = c.match(/[\\d.]+/g).map(Number).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
      const out = [...document.querySelectorAll('.cs-card, .cs-bottom button, .cs-top h2, .cs-logo svg, .cs-battery')].filter(e => { const r = e.getBoundingClientRect(); return !r.width || r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1; }).map(e => e.className.baseVal ?? e.className);
      const sub = document.querySelector('.cs-top p').getBoundingClientRect(), mid = document.querySelector('[data-nav-key=pause-close]').getBoundingClientRect();
      const s = getComputedStyle(document.querySelector('.cs-card strong')), light = lum(s.color) > .5, dark = document.querySelector('.cs-stage').hasAttribute('data-dark');
      return { out, clear: sub.bottom <= mid.top, art: document.querySelectorAll('.cs-card .cs-art svg').length, light, dark, logo: !!document.querySelector('.cs-logo') };
    })()`);
    assert.deepEqual([see.out, see.clear, see.art, see.logo], [[], true, 3, true], system + ' ' + JSON.stringify(see));
    await shot('pausa-' + system);
    if (['x360', 'psp', 'nes', 'snes', 'md', 'xbox'].includes(system)) {
      await act('right'); await act('accept'); await until(() => run("document.activeElement?.dataset.navKey === 'pause-cancel'"), 'Confirmar'); await wait(150); await shot('pausa-fechar-' + system);
      await act('back'); await act('right'); await act('accept'); await until(() => run("document.querySelectorAll('.cs-slot').length === 4"), 'Extras'); await wait(150); await shot('pausa-extras-' + system); await act('back');
    }
    await act('back'); await until(() => win.isDestroyed(), 'Fechou');
    child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); await wait(250);
  }
  assert.deepEqual(missing, []);
}, dir => {
  const { globalShortcut } = require('electron');
  globalShortcut.register = (k, cb) => { if (k === 'Control+Shift+Home') toggle = cb; return true; }; globalShortcut.unregister = () => {};
  const put = (f, t) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  const exe = put('emu/emulador.exe', ''), systems = {};
  for (const [s, e] of Object.entries(exts)) { put(`roms-${s}/Boreal.${e}`, 'Teste ' + s); systems[s] = { dirs: [path.join(dir, 'roms-' + s)], recursive: false, emulator: 'emu-teste001', alt: null }; }
  const bytes = Buffer.alloc(1070); [17, 18, 31, 32].forEach((c, i) => Buffer.from([1, c, 0, 0, 0, 0]).copy(bytes, 178 + 169 * i)); put('controle-de-teste.bin', bytes);
  put('catalog.json', JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} }, retro: { emulators: [{ id: 'emu-teste001', preset: null, name: 'Teste', exe, args: ['{rom}'], workdir: null, systems: Object.keys(exts) }], games: [], play: {}, systems } }));
  const cp = require('node:child_process'), spawn = cp.spawn;
  // Uma cópia do ping do Windows, sem janela, no lugar do emulador: o menu confere se o programa existe antes de perguntar. Nada o fecha.
  const real = spawn(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), ['-n', '300', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' }); process.on('exit', () => real.kill());
  cp.spawn = (file, ...args) => { assert.doesNotMatch(file, /taskkill\.exe$/i); if (file !== exe) return spawn(file, ...args); const c = child = Object.assign(new EventEmitter(), { pid: real.pid, exitCode: null }); setImmediate(() => c.emit('spawn')); return c; };
});
