// Telas do Wii U e do 3DS (v1.8): escolha antes do jogo, Menu HOME, fechar e botões extras durante a partida. Nada real é aberto.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
process.env.RETRO_STABLE_MS ??= '50';
let child, toggle;
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, press, wait, capture }) => {
  const { BrowserWindow } = require('electron');
  const dir = process.env.UI_PROFILE, padFile = path.join(dir, 'controle-de-teste.bin');
  const until = async (code, label) => { for (let i = 0; i < 80; i++) { if (typeof code === 'function' ? await code() : await js(code)) return; await wait(100); } assert.fail(label); };
  await until("window.api.retroState().then(s => s.data.games.length === 2)", 'ROMs');
  const games = await js("window.api.retroState().then(s => s.data.games.map(g => [g.system, g.id]))");
  await js("window.api.screenList().then(l => window.api.chooseSecond(l.find(s => !s.primary).id)).then(() => 0)");
  const end = async () => { child.real.kill(); child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); child = undefined; await wait(500); };
  const fits = s => js(`[...document.querySelectorAll('${s}')].every(e => { const r = e.getBoundingClientRect(); return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; })`);
  for (const [system, id] of games) {
    const name = system === 'wiiu' ? 'wiiu' : '3ds', names = system === 'wiiu' ? /Pro Controller[\s\S]*GamePad/ : /Só na TV[\s\S]*Segunda tela/;
    await js(`window.launched = ''; window.api.retroLaunch(${JSON.stringify(id)}).then(() => { window.launched = 'aberto'; }, e => { window.launched = e.message; }); 0`);
    await until("!!document.querySelector('.cs-dialog')", 'Escolha');
    assert.match(await js("document.querySelector('.cs-dialog').innerText"), names); assert.equal(await key(), 'screens-two');
    await pad(14); assert.equal(await key(), 'screens-one'); await pad(12); assert.equal(await key(), 'screens-one', 'só os cartões recebem o foco'); await pad(15);
    await pad(3); assert.equal(await js("document.querySelector('.cs-pill').getAttribute('aria-checked')"), 'true'); await pad(3);
    assert.ok(await fits('.cs-card, .cs-pill, .cs-bottom button, .cs-top')); await wait(400); await capture('escolha-' + name);
    await pad(0); await until("window.launched !== ''", 'Resposta'); assert.equal(await js('window.launched'), 'aberto');
    // Menu HOME por cima do jogo.
    await until(() => !!toggle, 'Atalho'); await wait(300);
    const open = async () => {
      toggle(); let win; await until(() => (win = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('#overlay'))) && win.isVisible() && !win.webContents.isLoading(), 'Janela do menu');
      const run = code => win.webContents.executeJavaScript(code), at = () => run('document.activeElement?.dataset.navKey');
      await run("window.pads = []; navigator.getGamepads = () => window.pads; 0"); await until(async () => await at() === 'pause-resume', 'Menu HOME'); await wait(300);
      const act = async a => { win.webContents.send('pause:action', a, 'xbox', true); await wait(150); };
      const text = () => run('document.body.innerText'), shot = async file => fs.writeFileSync(path.join(__dirname, '../.captures', file + '.png'), (await win.webContents.capturePage()).toPNG());
      const ok = async (code, label) => { for (let i = 0; i < 60; i++) { if (await run(code)) return; await wait(100); } assert.fail(label + ': ' + await text()); };
      return { win, run, at, act, text, shot, ok };
    };
    let m = await open();
    assert.match(await m.text(), /Menu HOME[\s\S]*Continuar[\s\S]*Fechar o jogo[\s\S]*Botões extras/); await m.ok("/72%/.test(document.body.innerText)", 'Bateria'); await m.shot('home-' + name);
    await m.act('right'); assert.equal(await m.at(), 'pause-close'); await m.act('accept'); await m.ok("document.activeElement?.dataset.navKey === 'pause-cancel'", 'Confirmação'); await m.shot('home-fechar-' + name);
    await m.act('back'); await wait(300); assert.equal(await m.at(), 'pause-close');
    await m.act('right'); await m.act('accept'); await m.ok("document.querySelectorAll('.cs-slot').length === 4", 'Botões extras'); await wait(300); await m.shot('extras-' + name);
    // De trás, esquerda: vira o RB, na hora, com o jogo aberto.
    await m.act('down'); await m.act('accept'); await m.ok("!!document.querySelector('.cs-bar')", 'Esperando'); await wait(200); await m.shot('extras-espera-' + name);
    await m.run("window.pads = [{ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 5, value: i === 5 ? 1 : 0 })) }]; 0"); await m.act('back'); await wait(200); await m.run('window.pads = []; 0');
    await m.ok("/L4[\\s\\S]*Botão RB/.test(document.body.innerText)", 'Guardado'); await m.ok("!document.querySelector('.cs-veil')", 'Livre'); assert.equal(fs.readFileSync(padFile)[179], 6, 'gravado durante o jogo');
    await m.act('x'); await m.ok("/L4[^L]*Sem função/.test(document.body.innerText.replace(/\\n/g, ' ')) && !document.querySelector('.cs-veil')", 'Voltou'); assert.equal(fs.readFileSync(padFile)[179], 17);
    // O que se muda em um console vale no outro.
    if (system === games[0][0]) { await m.run("window.api.setExtraButton('g7pro', 'R4', 'LT').then(() => 0)"); assert.equal(fs.readFileSync(padFile)[178 + 169 + 1], 19); }
    else { assert.match((await m.text()).replace(/\n/g, ' '), /R4[^L]*LT/, 'veio do outro console'); assert.equal(fs.readFileSync(padFile)[178 + 169 + 1], 19, 'gravado ao abrir o jogo do outro console'); }
    assert.match(await m.text(), /Vale igual em todos os consoles/); await m.shot('extras-iguais-' + name);
    await m.act('back'); await wait(200); assert.equal(await m.at(), 'pause-extras'); assert.ok(!m.win.isDestroyed(), 'B volta ao menu, não ao jogo');
    await m.act('back'); await wait(300); assert.ok(m.win.isDestroyed());
    // Fechar: uma pergunta só, com o aviso; depois mostra que está fechando e força sozinho o programa de teste, que não atende ao pedido normal.
    const { real } = child; m = await open(); await m.act('right'); await m.act('accept'); await m.ok("/não salvou[\\s\\S]*será perdido/.test(document.body.innerText)", 'Aviso');
    await m.act('right'); await m.act('accept'); await m.ok("/Fechando o jogo/.test(document.body.innerText) && !document.querySelector('.cs-veil button')", 'Fechando'); await m.shot('home-fechando-' + name);
    assert.equal(real.exitCode ?? real.signalCode, null, 'o pedido normal vem primeiro');
    await until(() => (real.exitCode ?? real.signalCode) !== null, 'Forçado'); await until(() => m.win.isDestroyed(), 'Menu fechado');
    await end();
  }
}, dir => {
  const { globalShortcut } = require('electron');
  globalShortcut.register = (k, cb) => { if (k === 'Control+Shift+Home') toggle = cb; return true; };
  globalShortcut.unregister = k => { if (k === 'Control+Shift+Home') toggle = undefined; };
  const put = (f, t) => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  put('wiiu/Boreal.wua', 'Teste'); put('n3ds/Aurora.3ds', 'Teste');
  const cemu = put('cemu/Cemu.exe', ''), azahar = put('azahar/azahar.exe', '');
  put('cemu/portable/settings.xml', '<?xml version="1.0"?>\n<content>\n    <open_pad>false</open_pad>\n</content>\n');
  put('azahar/user/config/qt-config.ini', '[Controls]\nprofile=0\n\n[Layout]\nlayout_option\\default=true\nlayout_option=0\n\n[UI]\nfullscreen\\default=true\nfullscreen=false\n');
  const bytes = Buffer.alloc(1070); [17, 18, 31, 32].forEach((c, i) => Buffer.from([1, c, 0, 0, 0, 0]).copy(bytes, 178 + 169 * i)); put('controle-de-teste.bin', bytes);
  const emulators = [{ id: 'emu-cemu0001', preset: 'cemu', name: 'Cemu', exe: cemu, args: ['-f', '-g', '{rom}'], workdir: null, systems: ['wiiu'] }, { id: 'emu-azahar01', preset: 'azahar', name: 'Azahar', exe: azahar, args: ['-f', '{rom}'], workdir: null, systems: ['n3ds'] }];
  const system = (s, e) => ({ dirs: [path.join(dir, s)], recursive: false, emulator: e, alt: null });
  put('catalog.json', JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} }, retro: { emulators, games: [], play: {}, systems: { wiiu: system('wiiu', 'emu-cemu0001'), n3ds: system('n3ds', 'emu-azahar01') } } }));
  const cp = require('node:child_process'), spawn = cp.spawn;
  cp.spawn = (file, ...args) => {
    if (/taskkill\.exe$/i.test(file)) assert.deepEqual(args[0].slice(0, 2), ['/PID', String(child.pid)]);
    if (file !== cemu && file !== azahar) return spawn(file, ...args);
    // Uma cópia do ping do Windows, sem janela, no lugar do emulador. Fecha sozinha se o teste for interrompido.
    const real = spawn(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), ['-n', '120', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
    child = Object.assign(new EventEmitter(), { pid: real.pid, exitCode: null, real }); const c = child; setImmediate(() => c.emit('spawn')); return child;
  };
});
