// Depois de npm run build, executar com node tests/instance.cjs.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const electron = require('electron');
// Em uma sessão ocupada, o Electron pode levar mais tempo para mostrar a primeira janela.
const readyTimeout = 75_000;

if (process.type === 'browser') {
  const { app } = electron;
  require('./secondary-monitor.cjs')(electron);
  const profile = process.env.TEST_PROFILE;
  assert.ok(profile);
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  const mark = name => fs.appendFileSync(path.join(profile, 'events'), name + '\n');
  setTimeout(() => app.exit(1), readyTimeout+15_000).unref();
  app.once('browser-window-created', (_, win) => {
    mark('window');
    win.once('ready-to-show', () => setTimeout(async () => {
      assert.equal(win.isFullScreen(), true);
      await win.webContents.executeJavaScript('window.api.toggleFullscreen()');
      assert.equal(win.isFullScreen(), false);
      const [w, h] = win.getSize();
      const [cw, ch] = win.getContentSize();
      assert.ok(w >= cw && h > ch, 'Esperava moldura nativa após sair de tela cheia');
      win.minimize();
      win.once('restore', () => mark('restore'));
      mark('ready');
    }, 400));
  });
  app.once('second-instance', () => {
    mark('second');
    setTimeout(() => app.quit(), 700);
  });
  require('../dist/main/index.cjs');
} else {
  const profile = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-lock-'));
  const file = path.join(profile, 'events');
  const events = () => fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];
  const run = () => new Promise(resolve => {
    const child = spawn(electron, [__filename, '--user-data-dir=' + profile], {
      stdio: 'inherit', env: { ...process.env, TEST_PROFILE: profile, VITE_DEV_URL: '' },
    });
    child.on('exit', resolve);
  });
  (async () => {
    const first = run();
    const deadline=Date.now()+readyTimeout;
    while (Date.now()<deadline && !events().includes('ready'))
      await new Promise(resolve => setTimeout(resolve, 100));
    assert.ok(events().includes('ready'),'Janela inicial não ficou pronta. Eventos: '+events().join(', '));
    const codes = await Promise.all([first, run()]);
    console.log(events(), codes);
    assert.deepEqual(codes, [0, 0]);
    assert.deepEqual(events(), ['window', 'ready', 'second', 'restore']);
  })();
}
