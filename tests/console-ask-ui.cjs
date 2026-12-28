// O ícone "Modo Console": a pergunta com o launcher fechado, aberto e já dentro do modo. Perfil temporário, Windows de mentira.
// Depois de npm run build, executar com node tests/console-ask-ui.cjs.
const { spawn } = require('node:child_process'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const electron = require('electron'), wait = ms => new Promise(r => setTimeout(r, ms));
const ARG = '--modo-console';

if (process.type === 'browser') {
  const { app, BrowserWindow } = electron, dir = process.env.TEST_PROFILE, step = process.env.TEST_STEP;
  app.setPath('userData', dir); app.setPath('sessionData', dir);
  require('./secondary-monitor.cjs')(electron);
  // Com o PC em uso, outra janela pode cobrir a do teste ou ficar com o foco. O Chromium então para de desenhar, e a tela ignora
  // teclas e controle, como deve. Só aqui, a página continua desenhando e se vê com o foco.
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  const focused = async w => { const d = w.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); await d.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }); assert.ok(await w.webContents.executeJavaScript('document.hasFocus()')); };
  const mark = text => fs.appendFileSync(path.join(dir, 'eventos'), text + '\n');
  setTimeout(() => { mark('demorou'); app.exit(1); }, 90_000).unref();
  const koffi = require('koffi'), load = koffi.load;
  koffi.load = (file, ...rest) => { if (/xinput/i.test(file)) throw new Error('XInput físico isolado no teste.'); return load(file, ...rest); };
  const isAsk = w => w.webContents.getURL().endsWith('#console'), asks = () => BrowserWindow.getAllWindows().filter(isAsk), mains = () => BrowserWindow.getAllWindows().filter(w => /index\.html$/.test(w.webContents.getURL()));
  const until = async (test, what) => { for (let i = 0; i < 400; i++) { if (await test()) return; await wait(100); } throw new Error('Não aconteceu: ' + what); };
  const js = (w, code) => w.webContents.executeJavaScript(code), key = w => js(w, 'document.activeElement.dataset.navKey ?? ""'), text = w => js(w, 'document.body.innerText');
  const press = async (w, code) => { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: code }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: code }); await wait(200); };
  // Fechar a janela no meio não pode deixar o teste esperando a página.
  const pad = async (w, button) => { await Promise.race([new Promise(r => w.once('closed', r)), js(w, `(async () => { const c = { index: 0, id: 'Xbox', connected: true, axes: [], buttons: [] }; navigator.getGamepads = () => [c];
    const e = new Event('gamepadconnected'); e.gamepad = c; window.dispatchEvent(e); const f = () => new Promise(r => requestAnimationFrame(r)); await f(); c.buttons[${button}] = { pressed: true }; await f(); await f(); })()`).catch(() => {})]); await wait(200); };
  const capture = async (w, name) => { const out = path.join(__dirname, '../.captures'); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(path.join(out, name + '.png'), (await w.webContents.capturePage()).toPNG()); };
  const shown = async () => { await until(() => asks().length === 1 && asks()[0].isVisible(), 'a pergunta'); const w = asks()[0]; await focused(w); await wait(400); return w; };
  const click = () => app.emit('second-instance', {}, [ARG], dir, null);
  /** Nada passa da borda, e os botões ficam à vista. */
  const fits = w => js(w, `(() => { const t = document.querySelector('.ask-text'), f = document.querySelector('footer').getBoundingClientRect(); return t.scrollHeight <= t.clientHeight + 1 && f.bottom <= innerHeight && document.documentElement.scrollWidth <= innerWidth; })()`);
  // Um jogo aberto de mentira, só na resposta que chega à pergunta.
  const asked = [], { ipcMain } = electron, handle = ipcMain.handle.bind(ipcMain);
  ipcMain.handle = (channel, run) => handle(channel, channel !== 'console:ask' || step !== 'jogo' ? run : async (event, command) => { asked.push(command); const r = await run(event, command.kind === 'restart' ? { kind: 'state' } : command); return { ...r, game: 'As Crônicas do Reino Esquecido: Edição Definitiva' }; });
  const steps = {
    async jogo() {
      const w = await shown(); assert.match(await text(w), /“As Crônicas[\s\S]*está aberto e será fechado\.[\s\S]*Salve no jogo/); assert.ok(await fits(w)); await capture(w, 'modo-console-pergunta-jogo-' + process.env.TEST_SCALE);
      await wait(400); await press(w, 'Enter'); await wait(300); assert.deepEqual(asked.at(-1), { kind: 'restart', game: 'As Crônicas do Reino Esquecido: Edição Definitiva' }); app.quit();
    },
    async fechado() {
      const w = await shown(), scale = process.env.TEST_SCALE; mark('mostrou em ' + Math.round(performance.now()) + ' ms');
      assert.equal(BrowserWindow.getAllWindows().length, 1, 'a biblioteca não carrega'); assert.equal(await key(w), 'ask-yes');
      assert.match(await text(w), /Reiniciar no Modo Console\?[\s\S]*Salve tudo antes[\s\S]*Ctrl \+ Shift \+ Esc[\s\S]*Cancelar[\s\S]*Reiniciar agora/); assert.ok(await fits(w), 'cabe em ' + scale);
      await capture(w, 'modo-console-pergunta-' + scale);
      // Outros canais não atendem esta janela.
      await assert.rejects(js(w, "window.api.consoleMode({ kind: 'restart' })"));
      if (scale === '130') { mark('ok'); await pad(w, 1); return; }
      await press(w, 'Left'); assert.equal(await key(w), 'ask-no'); await press(w, 'Right'); assert.equal(await key(w), 'ask-yes');
      await pad(w, 14); assert.equal(await key(w), 'ask-no'); await wait(300); mark('ok');
      await press(w, 'Enter'); await wait(5000); mark('não fechou'); app.exit(1);
    },
    async promovido() {
      const w = await shown(); mark('pronto');
      await until(() => mains().length === 1 && mains()[0].isVisible(), 'o launcher no lugar da pergunta'); assert.ok(w.isDestroyed());
      await until(() => js(mains()[0], "!!document.querySelector('.app')"), 'a biblioteca'); app.quit();
    },
    async aberto() {
      await until(() => mains().length === 1 && mains()[0].isVisible(), 'o launcher'); const main = mains()[0];
      await until(() => js(main, "!!document.querySelector('.app')"), 'a biblioteca'); main.minimize(); mark('pronto');
      const w = await shown(); assert.ok(!main.isMinimized(), 'o launcher vem para a frente'); assert.equal(w.getParentWindow(), main);
      // Um clique que sobra nos primeiros instantes não confirma.
      assert.equal(await key(w), 'ask-yes'); mark('de novo'); await until(() => fs.existsSync(path.join(dir, 'segunda')), 'a segunda vez'); await wait(1500);
      assert.equal(asks().length, 1); assert.match(await text(w), /Reiniciar agora/, 'chamar de novo não reinicia'); assert.equal((await js(main, 'window.api.consoleMode()')).armed, false);
      await js(w, "document.querySelector('[data-nav-key=ask-yes]').click()"); await until(async () => /está reiniciando/.test(await text(w)), 'reiniciando'); assert.equal(await key(w), 'ask-cancel');
      assert.equal((await js(main, 'window.api.consoleMode()')).armed, true, 'o mesmo caminho da página'); await capture(w, 'modo-console-pergunta-reiniciando');
      await pad(w, 1); await wait(500); assert.equal(asks().length, 1, 'Voltar não fecha enquanto reinicia'); assert.equal(await key(w), 'ask-cancel');
      await pad(w, 0); await until(() => !asks().length, 'fechar'); assert.equal((await js(main, 'window.api.consoleMode()')).armed, false); assert.ok(!main.isDestroyed());
      app.quit();
    },
    async abrindo() {
      // Antes de a janela existir e com ela ainda sem aparecer.
      await until(() => mains().length === 1 && mains()[0].isVisible(), 'o launcher'); const w = await shown(); assert.equal(w.getParentWindow(), mains()[0]); assert.equal(asks().length, 1); app.quit();
    },
    async escondido() {
      await until(() => mains().length === 1 && mains()[0].isVisible(), 'o launcher'); const main = mains()[0];
      await until(() => js(main, "!!document.querySelector('.app')"), 'a biblioteca'); main.hide(); assert.deepEqual([main.isVisible(), main.isMinimized()], [false, false]); mark('pronto');
      let w = await shown(); assert.ok(main.isVisible(), 'o launcher volta'); assert.equal(await key(w), 'ask-yes'); assert.equal((await js(main, 'window.api.consoleMode()')).armed, false);
      // A própria pergunta escondida: o ícone traz a mesma de volta. Fechada, o launcher volta a aceitar uso.
      w.hide(); assert.ok(!w.isVisible()); click(); assert.equal(await shown(), w);
      assert.equal(main.isEnabled(), false);
      await pad(w, 1); await until(() => !asks().length, 'fechar'); await wait(500); assert.equal(asks().length, 0, 'nenhum pedido guardado'); assert.ok(main.isEnabled()); app.quit();
    },
    async dentro() {
      await until(() => mains().length === 1 && mains()[0].isVisible(), 'o launcher'); const main = mains()[0];
      await until(() => js(main, "!!document.querySelector('.app')"), 'a biblioteca'); main.minimize(); mark('pronto');
      await until(() => !main.isMinimized(), 'vir para a frente'); await wait(1000); assert.equal(asks().length, 0); app.quit();
    },
  };
  app.whenReady().then(() => steps[step]?.()).then(() => mark('ok'), error => { console.error(error); mark('erro'); app.exit(1); });
  if (step === 'abrindo') app.once('browser-window-created', () => setImmediate(() => { assert.ok(!mains()[0]?.isVisible()); click(); }));
  require('../dist/main/index.cjs');
  if (step === 'abrindo') click();
} else {
  const run = (dir, step, args, extra = {}) => new Promise(done => spawn(electron, [__filename, '--windowed', '--user-data-dir=' + dir, ...args], { stdio: 'inherit',
    env: { ...process.env, TEST_PROFILE: dir, TEST_STEP: step, VITE_DEV_URL: '', SAVE_HOME_SANDBOX: '1', ...extra } }).on('exit', done));
  const profile = () => fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-pergunta-'));
  const events = dir => { try { return fs.readFileSync(path.join(dir, 'eventos'), 'utf8').trim().split('\n'); } catch { return []; } };
  const until = async (dir, what) => { for (let i = 0; i < 900 && !events(dir).includes(what); i++) await wait(100); assert.ok(events(dir).includes(what), what + ': ' + events(dir)); };
  (async () => {
    // O argumento repetido e com lixo junto continua só perguntando.
    for (const scale of [100, 130]) {
      const dir = profile(); if (scale !== 100) fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ settings: { textScale: scale, pcTheme: 'dark' } }));
      const code = await run(dir, 'fechado', [ARG, ARG, '--restart', 'C:\\x.exe'], { TEST_SCALE: String(scale) }); console.log(scale + '%', code, events(dir));
      assert.equal(code, 0); assert.ok(events(dir).includes('ok')); assert.ok(!fs.existsSync(path.join(dir, 'preparo')), 'cancelar não deixa nada');
    }
    for (const scale of [100, 130]) { const at = profile(); fs.writeFileSync(path.join(at, 'catalog.json'), JSON.stringify({ settings: { textScale: scale, pcTheme: 'light' } })); assert.equal(await run(at, 'jogo', [ARG], { TEST_SCALE: String(scale) }), 0); console.log('jogo', events(at)); }
    let dir = profile(), first = run(dir, 'promovido', [ARG]); await until(dir, 'pronto'); await run(dir, '', []); assert.equal(await first, 0); console.log('promovido', events(dir));
    dir = profile(); first = run(dir, 'aberto', []); await until(dir, 'pronto'); await run(dir, '', [ARG]); await until(dir, 'de novo'); await run(dir, '', [ARG, ARG]); fs.writeFileSync(path.join(dir, 'segunda'), ''); assert.equal(await first, 0); console.log('aberto', events(dir));
    dir = profile(); assert.equal(await run(dir, 'abrindo', []), 0); console.log('abrindo', events(dir));
    dir = profile(); first = run(dir, 'escondido', []); await until(dir, 'pronto'); await run(dir, '', [ARG]); assert.equal(await first, 0); console.log('escondido', events(dir));
    dir = profile(); first = run(dir, 'dentro', [], { CONSOLE_FIXTURE: '1' }); await until(dir, 'pronto'); await run(dir, '', [ARG]); assert.equal(await first, 0); console.log('dentro', events(dir));
    console.log('Pergunta do ícone: ok');
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
