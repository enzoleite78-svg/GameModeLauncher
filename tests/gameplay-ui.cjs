// v1.8: escolha de telas antes do jogo, HDR por jogo e botões extras, com monitores e controle de mentira.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
process.env.RETRO_STABLE_MS ??= '50';
let child;
require('./electron-ui.cjs')(__filename, async ({ js, click, key, pad, wait, catalog, capture }) => {
  const dir = process.env.UI_PROFILE, ini = path.join(dir, 'user/config/qt-config.ini'), padFile = path.join(dir, 'controle-de-teste.bin');
  const until = async (code, label) => { for (let i = 0; i < 80; i++) { if (typeof code === 'function' ? await code() : await js(code)) return; await wait(100); } assert.fail(label); };
  const text = s => js(`document.querySelector(${JSON.stringify(s)})?.innerText ?? ''`), has = k => js(`!!document.querySelector('[data-nav-key="${k}"]')`);
  await until("window.api.retroState().then(s => s.data.games.length === 1)", 'ROM');
  const id = await js('window.api.retroState().then(s => s.data.games[0].id)'), original = fs.readFileSync(ini, 'utf8');
  const launch = () => js(`window.launched = 'indo'; window.api.retroLaunch(${JSON.stringify(id)}).then(() => { window.launched = 'aberto'; }, e => { window.launched = e.message; }); 0`);
  await js("window.api.screenList().then(l => window.api.chooseSecond(l.find(s => !s.primary).id)).then(() => 0)");
  // B: abre como o emulador está, sem mudar nada nem perguntar de novo.
  await launch(); await until(() => has('screens-two'), 'Escolha de telas');
  assert.match(await text('.cs-dialog'), /Como você quer jogar[\s\S]*Só na TV[\s\S]*Segunda tela[\s\S]*Monitor do PC/); assert.equal(await key(), 'screens-two');
  await wait(250); await capture('telas-3ds');
  await js("window.__debug.settings({ retroTheme: 'light', pcTheme: 'light' })"); await wait(400); await capture('telas-3ds-claro'); await js("window.__debug.settings({ retroTheme: 'dark', pcTheme: 'dark' })");
  await pad(1); await until("window.launched === 'aberto'", 'Abre como está'); assert.equal(child.ini, original); child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); await wait(400); child = undefined;
  // HDR geral ligado, duas telas, Y lembra.
  await js("window.api.saveSettings({ autoHdr: true })");
  await launch(); await until(() => has('screens-two'), 'Escolha de novo');
  await pad(3); await until("document.querySelector('[data-nav-key=screens-remember]').getAttribute('aria-checked') === 'true'", 'Y lembra');
  await click('screens-two'); await until("window.launched === 'aberto'", 'Jogo aberto');
  assert.ok(child, 'emulador aberto'); assert.match(fs.readFileSync(ini, 'utf8'), /layout_option=4/); assert.match(child.ini, /layout_option=4/, 'mudou antes de abrir'); assert.match(child.hdr, /tela-tv/, 'HDR ligado antes de abrir');
  assert.equal(await has('screens-two'), false);
  // O botão extra só entra no controle com o jogo aberto.
  await js("window.api.setExtraButton('g7pro', 'L4', 'RB')"); assert.equal(fs.readFileSync(padFile)[179], 6);
  child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0);
  await until(() => fs.readFileSync(ini, 'utf8') === original, 'Configuração devolvida'); await until(() => fs.readFileSync(padFile)[179] === 17, 'Botão devolvido');
  // Lembrado: abre direto.
  child = undefined; await launch(); await until("window.launched === 'aberto'", 'Abre sem perguntar'); assert.match(child.ini, /layout_option=4/);
  child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); await until(() => fs.readFileSync(ini, 'utf8') === original, 'Devolvida outra vez');

  // Página do jogo.
  await js(`window.api.retroState().then(() => window.__debug.go('museum'))`); await until("window.Museum?.isActive() && !window.Museum.isFilling() && !window.Museum.isWide()", 'Estante');
  await pad(0); await wait(900); await pad(0); await until("!!document.querySelector('.retro-sheet')", 'Ficha'); await click('sheet-details');
  await js("[...document.querySelectorAll('.retro-game-page [data-nav-key^=rg-tab]')].find(b => /Opções/.test(b.innerText)).click()"); await until(() => has('play-hdr'), 'Tela neste jogo');
  assert.match(await text('.play-options'), /Seguir a opção geral \(ligado\)[\s\S]*Duas telas/);
  await click('play-hdr'); assert.match(await text('.play-options'), /Sempre/); await click('play-hdr'); assert.match(await text('.play-options'), /Nunca/); await click('play-screens'); assert.match(await text('.play-options'), /Perguntar ao abrir/);
  // Os botões extras são iguais em todos os consoles: ficam nos Controles, não na página do jogo.
  assert.equal(await has('extra-g7pro-L5'), false); await capture('jogo-opcoes');

  // O Modo Jogo ficou no GameModeOn: não aparece mais aqui.
  assert.equal((await catalog()).settings.twoScreens, true);
  await js("window.__debug.go('settings')"); await wait(400); assert.equal(await has('cat-modojogo'), false);
  await click('cat-controles'); await until(() => has('set-autoHdr'), 'HDR'); await js("document.querySelector('[data-nav-key=set-autoHdr]').scrollIntoView({ block: 'center' })"); await wait(200); await capture('config-controles');
  await js('navigator.getGamepads = () => []; 0'); await click('set-controllers'); await until(() => has('control-tab-extras'), 'Controles'); await click('control-tab-extras'); await until(() => has('extra-g7pro-L4'), 'Botões extras gerais'); await wait(200); await capture('controles-extras');
  await until(() => has('extra-g7pro-L5'), 'Botões extras'); assert.match(await text('.extra-buttons'), /\(L4\)\s*RB/);
  // Aperta o B: ele é a resposta, e não "voltar".
  await click('extra-g7pro-L5'); await until(() => has('extra-press'), 'Janela do botão'); await click('extra-press'); await until("!!document.querySelector('.extra-listen')", 'Esperando'); await wait(200); await capture('botao-extra');
  const hold = b => js(`navigator.getGamepads = () => [{ index: 0, id: 'Xbox', connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === ${b}, touched: false, value: i === ${b} ? 1 : 0 })) }]; 0`);
  // O aviso da Steam surge durante a espera: o B que o fecha não vira a função do botão.
  require('electron').BrowserWindow.getAllWindows()[0].webContents.send('steam:attention', 'Teste'); await until("!!document.querySelector('.steam-attention')", 'Aviso da Steam'); await wait(200);
  await pad(1); await wait(300); assert.equal(await js("!!document.querySelector('.steam-attention')"), false); assert.ok(await js("!!document.querySelector('.extra-listen')"), 'continua esperando o botão');
  // Sem o foco, o controle está com o jogo: o aperto feito lá não vale, nem se o botão continuar apertado na volta, e o tempo não corre.
  const left = () => js("document.querySelector('.extra-listen b')?.textContent"), listening = () => js("!!document.querySelector('.extra-listen')");
  await js('document.hasFocus = () => false; 0'); await wait(100); const time = await left();
  await hold(0); await wait(200); await hold(-1); await wait(1200); assert.equal(await left(), time, 'o tempo para');
  await hold(0); await wait(100); await js('delete document.hasFocus; 0'); await wait(100); await hold(-1); await wait(100); assert.ok(await listening(), 'o aperto do jogo não vira a função do botão');
  // No modo mouse o controle move o cursor: o aperto também não vale, mas o tempo corre e a espera desiste sem mudar nada.
  const mouseMode = on => require('electron').BrowserWindow.getAllWindows()[0].webContents.send('pause:block', on);
  const own = () => text('[data-nav-key=extra-g7pro-L5]'), before = await own(); assert.match(before, /L5/); await mouseMode(true); await wait(100); await hold(0); await wait(200); await hold(-1); await wait(100); assert.ok(await listening(), 'o aperto do mouse não vale');
  await wait(8200); assert.equal(await listening(), false, 'desistiu'); assert.ok(await has('extra-press'), 'a janela do botão continua'); assert.equal(await own(), before, 'nada mudou');
  await mouseMode(false); await click('extra-press'); await until(listening, 'Esperando de novo'); await wait(200);
  await hold(1); await wait(200); await hold(-1); await until(async () => /Pequeno de cima, esquerda \(L5\)\s*B/.test(await text('.extra-buttons')), 'B escolhido'); assert.equal(await has('extra-press'), false);
  await until(async () => await key() === 'extra-g7pro-L5', 'Foco volta'); assert.equal(fs.readFileSync(padFile)[178 + 338 + 1], 31, 'sem jogo aberto não grava');
}, dir => {
  const roms = path.join(dir, 'roms'), exe = path.join(dir, 'azahar.exe'), ini = path.join(dir, 'user/config/qt-config.ini');
  fs.mkdirSync(roms); fs.writeFileSync(path.join(roms, 'Aurora.3ds'), 'Teste'); fs.writeFileSync(exe, ''); fs.mkdirSync(path.dirname(ini), { recursive: true });
  fs.writeFileSync(ini, '[Controls]\nprofile=0\nprofiles\\1\\button_a="code:65,engine:keyboard"\n\n[Layout]\nlayout_option\\default=true\nlayout_option=0\n\n[UI]\nfullscreen\\default=true\nfullscreen=false\n');
  const bytes = Buffer.alloc(1070); [17, 18, 31, 32].forEach((c, i) => Buffer.from([1, c, 0, 0, 0, 0]).copy(bytes, 178 + 169 * i)); fs.writeFileSync(path.join(dir, 'controle-de-teste.bin'), bytes);
  const emulator = { id: 'emu-azahar01', preset: 'azahar', name: 'Azahar', exe, args: ['-f', '{rom}'], workdir: null, systems: ['n3ds'] };
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} },
    retro: { emulators: [emulator], games: [], play: {}, systems: { n3ds: { dirs: [roms], recursive: false, emulator: emulator.id, alt: null } } } }));
  const cp = require('node:child_process'), spawn = cp.spawn, read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  cp.spawn = (file, ...args) => {
    if (file !== exe) return spawn(file, ...args);
    child = Object.assign(new EventEmitter(), { pid: 99999999, exitCode: null, ini: read(ini), hdr: read(path.join(dir, 'preparo/hdr.json')) });
    setImmediate(() => child.emit('spawn'));
    return child;
  };
});
