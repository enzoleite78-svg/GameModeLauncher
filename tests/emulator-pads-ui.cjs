// Depois de npm run build: controle nos emuladores (v1.9). Situação, botões por tipo de controle, aba da tela Controles e a pergunta antes do jogo.
// O processo principal usa DemoPads: nenhum emulador é lido nem gravado, e o "emulador" que abre é uma cópia do ping do Windows.
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), { EventEmitter } = require('node:events');
process.env.RETRO_STABLE_MS ??= '50';
let child, opened = 0;
const A = 0, B = 1, LB = 4, RB = 5, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
require('./electron-ui.cjs')(__filename, async ({ js, key, pad, press, click, wait }) => {
  const { ipcMain, BrowserWindow } = require('electron'), win = BrowserWindow.getAllWindows()[0], cdp = win.webContents.debugger;
  const until = async (code, label) => { for (let i = 0; i < 60; i++) { if (typeof code === 'function' ? await code() : await js(code)) return; await wait(100); } assert.fail(label + ' · foco: ' + await key() + ' · ' + await js("(document.querySelector('dialog:last-of-type') ?? document.body).innerText.slice(0, 400)")); };
  const text = s => js(`document.querySelector(${JSON.stringify(s)})?.innerText ?? ''`), at = (k, label) => until(`document.activeElement?.dataset.navKey === ${JSON.stringify(k)}`, label ?? 'foco em ' + k);
  const push = async (b, k) => { await pad(b); await wait(130); if (k) await at(k); };
  const focus = k => js(`document.querySelector('[data-nav-key="${k}"]').focus()`);
  const view = async id => (await js('window.api.retroPads()')).emulators.find(e => e.id === id);
  const profiles = async () => (await js('window.api.retroPads()')).config.profiles;
  const shown = id => js(`document.querySelector('[data-nav-key="pads-map-${id}"]').getAttribute('aria-label')`);
  const shot = async name => { const { data } = await cdp.sendCommand('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.join(__dirname, '../.captures'), { recursive: true }); fs.writeFileSync(path.join(__dirname, '../.captures', name + '.png'), Buffer.from(data, 'base64')); };
  const size = async (width, height) => { if (width) await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); else await cdp.sendCommand('Emulation.clearDeviceMetricsOverride'); await wait(250); };
  /** Tudo dentro da janela, nenhum texto cortado e nenhum botão por cima de outro. */
  const tidy = async (root, label) => assert.deepEqual(await js(`(() => {
    const root = document.querySelector(${JSON.stringify(root)}), bad = [], r = root.getBoundingClientRect();
    if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push('fora da janela');
    if (root.scrollWidth > root.clientWidth + 2) bad.push('sobra para o lado');
    const list = [...root.querySelectorAll('button:not(.cs-card), .glyph, h2, h3, p, li')].filter(e => e.getClientRects().length);
    for (const e of list) if (e.scrollWidth > e.clientWidth + 3 && getComputedStyle(e).display !== 'inline') bad.push('cortado: ' + e.innerText.slice(0, 40));
    const buttons = list.filter(e => e.tagName === 'BUTTON').map(e => [e, e.getBoundingClientRect()]);
    buttons.forEach(([a, x], i) => buttons.slice(i + 1).forEach(([b, y]) => { if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2) bad.push(a.innerText + ' sobre ' + b.innerText); }));
    return bad; })()`), [], label);
  await until('window.api.retroState().then(s => s.data.games.length === 3)', 'ROMs');

  assert.deepEqual((await js("window.api.retroPads('emu-dolphin3')")).emulators.map(e => e.id), ['emu-dolphin3'], 'um só'); assert.equal((await js("window.api.retroPads('nada')")).emulators.length, 0);

  // ---------- Lista de emuladores ----------
  await js("window.__debug.go('retro-emus')"); await until("!!document.querySelector('[data-nav-key=rs-pads-emu-dolphin1]')", 'Lista de emuladores');
  await until("/Você configurou à mão/.test(document.body.innerText)", 'Situação no cartão');
  await focus('pads-on'); await push(A); await until("window.api.retroPads().then(v => v.config.on === false)", 'Chave geral desligada');
  await until("document.activeElement.getAttribute('aria-checked') === 'false'", 'Chave na tela'); await push(A); await until("window.api.retroPads().then(v => v.config.on === true)", 'Chave geral ligada');

  // ---------- Situação e ações ----------
  await focus('rs-pads-emu-dolphin1'); await push(A, 'pads-use');
  assert.match(await text('.ep-now'), /Controle Xbox[\s\S]*DualSense[\s\S]*Você configurou à mão/); await shot('pads-pergunta-painel');
  await push(A); await until("/Configurado pelo launcher/.test(document.querySelector('.ep-now').innerText)", 'Usar o do launcher'); await at('pads-keep');
  assert.equal((await view('emu-dolphin1')).state, 'ours');
  await push(DOWN, 'pads-undo'); await push(A); await until("/Fica como está/.test(document.querySelector('.ep-now').innerText)", 'Desfeito'); await at('pads-use');
  await push(A); await until("/Configurado pelo launcher/.test(document.querySelector('.ep-now').innerText)", 'De volta'); await at('pads-keep');

  // ---------- Botões ----------
  assert.equal(await js("document.querySelector('[data-nav-key=pads-family-xbox]').getAttribute('aria-pressed')"), 'true', 'começa no controle ligado');
  await focus('pads-map-a'); assert.equal(await shown('a'), 'A: A');
  await push(A); await until("!!document.querySelector('.ep-bar')", 'Esperando o botão'); await shot('pads-apertar');
  await pad(B); await until("!document.querySelector('.ep-pick')", 'B também pode ser escolhido'); await at('pads-map-a');
  await until("document.querySelector('[data-nav-key=pads-map-a]').getAttribute('aria-label') === 'A: B'", 'Trocado'); assert.equal(await shown('x'), 'X: A', 'quem usava o botão ficou com o antigo');
  assert.deepEqual((await profiles()).gc, { xbox: { map: { a: 'east', x: 'south' } } }); assert.match(await text('.ep-foot'), /trocou de lugar com X/);
  // Outro tipo de controle tem os seus. LB e RB trocam de tipo sem tirar o foco da lista.
  await push(RB, 'pads-map-a'); assert.equal(await shown('a'), 'A: ✕'); assert.equal(await js("!!document.querySelector('[data-nav-key=pads-letters]')"), false, 'PlayStation não tem letras');
  await push(RB, 'pads-map-a'); assert.equal(await shown('a'), 'A: B', 'pelo lugar'); await focus('pads-letters'); await push(A);
  await until("document.querySelector('[data-nav-key=pads-map-a]').getAttribute('aria-label') === 'A: A'", 'Seguir a letra'); assert.equal(await shown('b'), 'B: B'); assert.deepEqual((await profiles()).gc.nintendo, { letters: true });
  await push(LB); await at('pads-family-playstation', 'o botão das letras sumiu e o foco não'); await push(LB); assert.equal(await shown('a'), 'A: B');
  // Sem função, e o analógico só troca com o outro.
  await focus('pads-map-z'); await push(A); await until("!!document.querySelector('.ep-bar')", 'Esperando');
  // O aviso da Steam surge durante a espera: o tempo para, e o B ou o Esc que o fecha não vira a função do botão nem sai da espera.
  const notice = "!!document.querySelector('.steam-attention')", warn = async () => { win.webContents.send('steam:attention', 'Teste'); await until(notice, 'Aviso'); await wait(200); };
  const waiting = async () => { await wait(300); assert.equal(await js(notice), false, 'aviso fechado'); assert.ok(await js("!!document.querySelector('.ep-bar')"), 'continua esperando'); assert.equal(await shown('z'), 'Z: RB'); };
  await warn(); await wait(8500); await pad(B); await waiting(); await warn(); await press('Escape'); await waiting();
  await js("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'x' }))");
  await until("!document.querySelector('.ep-bar')", 'Uma tecla passa para a lista'); await at('pads-pick-r1'); await wait(100); await focus('pads-pick-none'); await push(A, 'pads-map-z'); await until("document.querySelector('[data-nav-key=pads-map-z]').getAttribute('aria-label') === 'Z: Sem função'", 'Sem função');
  await focus('pads-map-lstick'); await push(A, 'pads-pick-lstick'); assert.equal(await js("document.querySelectorAll('.ep-choices button').length"), 2); await push(RIGHT, 'pads-pick-rstick'); await push(A, 'pads-map-lstick');
  await until("document.querySelector('[data-nav-key=pads-map-rstick]').getAttribute('aria-label') === 'Analógico C: Analógico esquerdo'", 'Analógicos trocados');
  // B no seletor fecha só o seletor.
  await push(A, 'pads-pick-rstick'); await push(B, 'pads-map-lstick'); assert.ok(await js("!!document.querySelector('.ep-dialog')"));
  // O outro console do Dolphin tem os seus botões.
  await focus('pads-target-gc'); await push(RIGHT, 'pads-target-wii'); await push(A); assert.equal(await shown('b'), 'B (gatilho): RT'); assert.equal(await js("document.querySelectorAll('.ep-map button').length"), 16); await focus('pads-target-gc'); await push(A);
  await focus('pads-reset'); await push(A); await at('pads-family-xbox'); await until("document.querySelector('[data-nav-key=pads-map-a]').getAttribute('aria-label') === 'A: A'", 'Padrão');
  assert.deepEqual(await profiles(), { gc: { nintendo: { letters: true } } }, 'o padrão vale só para o tipo escolhido');
  // Tudo alcançável pelo direcional, do painel da esquerda ao fim.
  const seen = new Set(), queue = ['pads-family-xbox'];
  while (queue.length) { const k = queue.shift(); if (seen.has(k)) continue; seen.add(k); for (const d of [UP, DOWN, LEFT, RIGHT]) { await focus(k); await pad(d); const n = await key(); if (n && !seen.has(n)) queue.push(n); } }
  assert.deepEqual((await js("[...document.querySelectorAll('.ep-dialog [data-nav]:not(:disabled)')].map(e => e.dataset.navKey)")).filter(k => !seen.has(k)), [], 'sem caminho pelo controle');
  await push(B, 'rs-pads-emu-dolphin1');

  // Só teclado, sem controle ligado: a lista abre direto.
  await js('navigator.getGamepads = () => []; void 0'); await click('rs-pads-emu-pcsx2aaa'); await click('pads-map-cross'); await at('pads-pick-south'); assert.equal(await js("!!document.querySelector('.ep-bar')"), false);
  await press('Right'); await at('pads-pick-east'); await press('Enter'); await at('pads-map-cross'); await until("document.querySelector('[data-nav-key=pads-map-cross]').getAttribute('aria-label') === 'X: B'", 'Pelo teclado');
  await press('Escape'); await at('rs-pads-emu-pcsx2aaa');
  // Os outros casos: motivo na tela e nada para apertar que não funcione.
  await click('rs-pads-emu-rpcs3aaa'); assert.match(await text('.ep-now'), /Não dá para configurar agora[\s\S]*Atualize o RPCS3/); await press('Escape');
  await click('rs-pads-emu-snes9xaa'); assert.match(await text('.ep-dialog'), /Este o launcher não configura[\s\S]*número que muda/); assert.equal(await js("!!document.querySelector('.ep-map, [data-nav-key=pads-use]')"), false); await shot('pads-manual'); await press('Escape');
  await click('rs-pads-emu-retroarc'); assert.match(await text('.ep-dialog'), /Já reconhece sozinho/); await press('Escape'); await at('rs-pads-emu-retroarc');

  // ---------- Tamanhos e temas ----------
  for (const [theme, scale, w, h] of [['dark', 100, 1920, 1080], ['light', 100, 1920, 1080], ['dark', 130, 1280, 720], ['light', 130, 1920, 1080], ['dark', 100, 1280, 720], ['light', 100, 3840, 2160], ['dark', 130, 3840, 2160], ['dark', 100, 1080, 1920]]) {
    const label = `${theme}-${scale}-${w}x${h}`;
    await js(`window.__debug.settings({ pcTheme: '${theme}', retroTheme: '${theme}', textScale: ${scale} })`); await size(w, h);
    await click('rs-pads-emu-dolphin1'); await focus('pads-map-b'); await wait(200); await tidy('.ep-dialog', label); await shot('pads-' + label);
    await click('pads-map-b'); await tidy('.ep-pick', 'seletor ' + label); if (scale === 130) await shot('pads-lista-' + label); await press('Escape');
    // Os nomes mais compridos: Wii e Wii U.
    await click('pads-target-wii'); await wait(150); await tidy('.ep-dialog', 'Wii ' + label); await press('Escape'); await at('rs-pads-emu-dolphin1');
    await click('rs-pads-emu-cemuaaaa'); await tidy('.ep-dialog', 'Wii U ' + label); if (scale === 130) await shot('pads-wiiu-' + label); await press('Escape');
  }
  await js("window.__debug.settings({ pcTheme: 'dark', retroTheme: 'dark', textScale: 100 })"); await size();

  // ---------- Atalho na tela Controles ----------
  await js("window.__debug.go('settings-controles')"); await wait(300); await focus('set-controllers'); await push(A, 'control-tab-profiles');
  await focus('control-tab-extras'); await push(RIGHT, 'control-tab-emulators'); await push(A); await until("document.querySelectorAll('.ep-list button').length === 9", 'Emuladores nos Controles'); await tidy('.ep-tab', 'aba'); await shot('pads-controles');
  await focus('pads-emu-emu-pcsx2aaa'); await push(A, 'pads-family-xbox'); await push(B, 'pads-emu-emu-pcsx2aaa'); await push(B, 'set-controllers');

  // ---------- A pergunta antes do jogo ----------
  await js("window.__debug.go('retro-emus')"); await wait(400);
  const games = Object.fromEntries((await js('window.api.retroState()')).data.games.map(g => [g.system, g.id]));
  await js("window.__debug.go('retro')"); await until("(document.activeElement?.dataset.navKey ?? '').startsWith('rp-')", 'Retrô');
  // O launcher só dá o jogo por fechado depois de olhar os processos: com o PC ocupado, demora.
  await js("window.api.onRetroRun(r => { window.__run = r.phase; }); void 0");
  const end = async () => { child.real.kill(); child.exitCode = 0; child.emit('exit', 0); child.emit('close', 0); child = undefined; await until('window.__run === "stopped"', 'Jogo fechado'); await wait(700); };
  // Pela estante e pela ficha do jogo, como a pessoa faz.
  const play = async system => {
    await until("!document.querySelector('dialog[open], .launch-overlay')", 'Estante livre'); await click('rp-filter-' + system); await click('rp-' + games[system]); await at('sheet-play'); await pad(A); await wait(100);
  };
  const asked = "!!document.querySelector('.cs-pads')";
  // B: abre como está e não insiste nesta vez.
  await play('gc'); await until(asked, 'Pergunta'); await at('pads-ask-use'); await wait(400); await shot('pads-pergunta'); await tidy('.cs-dialog', 'pergunta');
  assert.match(await text('.cs-dialog'), /O Dolphin já tem um controle configurado/); assert.equal(opened, 0, 'o jogo espera a resposta');
  for (const [w, h] of [[1280, 720], [3840, 2160]]) { await size(w, h); await tidy('.cs-dialog', 'pergunta ' + w); } await size();
  await push(B); await until(() => opened === 1, 'Abriu com B'); assert.equal((await view('emu-dolphin3')).ask, true, 'continua por responder'); await end();
  await play('gc'); await until(() => opened === 2, 'Sem repetir na mesma vez'); assert.equal(await js(asked), false); await end();
  // Deixar como está.
  await play('wii'); await until(asked, 'Pergunta do Wii'); await push(RIGHT, 'pads-ask-keep'); await push(A); await until(() => opened === 3, 'Abriu'); assert.equal((await view('emu-dolphin2')).kept, true); await end();
  await play('wii'); await until(() => opened === 4, 'Uma vez só'); assert.equal(await js(asked), false); await end();
  // Usar o do launcher falhou: avisa e o jogo abre mesmo assim.
  const real = ipcMain._invokeHandlers.get('retro:padsDo');
  ipcMain.removeHandler('retro:padsDo'); ipcMain.handle('retro:padsDo', () => { throw new Error('Feche o emulador antes.'); });
  await play('gba'); await until(asked, 'Pergunta do terceiro'); await push(A); await until(() => opened === 5, 'Abriu apesar do erro'); await until("/Feche o emulador antes/.test(document.querySelector('.toasts').innerText)", 'Aviso'); await end();
  ipcMain.removeHandler('retro:padsDo'); ipcMain._invokeHandlers.set('retro:padsDo', real);
  await play('gba'); await until(asked, 'O erro não conta como resposta'); await push(A); await until(() => opened === 6, 'Abriu'); assert.equal((await view('emu-dolphin4')).state, 'ours'); await end();
  // A leitura travou: o jogo abre sem perguntar.
  ipcMain.removeHandler('retro:pads'); ipcMain.handle('retro:pads', () => new Promise(() => {}));
  await play('gba'); await until(() => opened === 7, 'Abriu sem a leitura'); assert.equal(await js(asked), false); await end();
  console.log('Controle nos emuladores OK');
}, dir => {
  const put = (f, t = '') => { const p = path.join(dir, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  put('gc/Aurora.iso', 'Teste'); put('wii/Boreal.wbfs', 'Teste'); put('gba/Cometa.gba', 'Teste');
  const emu = (id, preset, name, systems) => ({ id, preset, name, exe: put(`emu/${id}.exe`), args: ['{rom}'], workdir: null, systems });
  const emulators = [emu('emu-dolphin1', 'dolphin', 'Dolphin', ['gc', 'wii']), emu('emu-pcsx2aaa', 'pcsx2', 'PCSX2', ['ps2']), emu('emu-rpcs3aaa', 'rpcs3', 'RPCS3', ['ps3']), emu('emu-snes9xaa', 'snes9x', 'Snes9x', ['snes']), emu('emu-retroarc', 'retroarch', 'RetroArch', ['nes']),
    emu('emu-cemuaaaa', 'cemu', 'Cemu', ['wiiu']), emu('emu-dolphin2', 'dolphin', 'Dolphin 2', ['wii']), emu('emu-dolphin3', 'dolphin', 'Dolphin', ['gc']), emu('emu-dolphin4', 'dolphin', 'Dolphin 4', ['gba'])];
  const system = (s, e) => ({ dirs: [path.join(dir, s)], recursive: false, emulator: e, alt: null });
  put('catalog.json', JSON.stringify({ version: 1, library: null, onboardingDone: true, migrated: true, userData: { favorites: [], progress: {} }, retro: { emulators, games: [], play: {},
    systems: { gc: system('gc', 'emu-dolphin3'), wii: system('wii', 'emu-dolphin2'), gba: system('gba', 'emu-dolphin4') } } }));
  const cp = require('node:child_process'), spawn = cp.spawn, mine = new Set(emulators.map(e => e.exe));
  cp.spawn = (file, ...args) => {
    if (!mine.has(file)) return spawn(file, ...args);
    opened++;
    const real = spawn(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), ['-n', '120', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' });
    child = Object.assign(new EventEmitter(), { pid: real.pid, exitCode: null, real }); const c = child; setImmediate(() => c.emit('spawn')); return child;
  };
});
