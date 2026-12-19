const electron = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exercise(win, test, file) {
  const js = code => win.webContents.executeJavaScript(code);
  // As janelas aparecem sob o cursor do PC. Não misturar movimento físico
  // com a sequência simulada nem deixar o mouse acordar a tela de descanso.
  await js(`for (const type of ['mousemove', 'mouseover', 'mouseenter', 'pointermove', 'pointerover'])
    window.addEventListener(type, event => { if (event.isTrusted) event.stopImmediatePropagation(); }, true)`);
  // Como nas capturas, isola o controle simulado de outras janelas do Windows.
  // Pause e Detalhes verificam a transferência real de foco entre janelas.
  if (!['pause-ui.cjs', 'details-ui.cjs'].includes(path.basename(file))) {
    const debug = win.webContents.debugger;
    debug.attach('1.3');
    await debug.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  }
  const key = () => js('document.activeElement.dataset.navKey');
  const catalog = () => js('window.api.getCatalog()');
  const click = async id => {
    const selector = JSON.stringify('[data-nav-key="' + id + '"]');
    await js(`{ const el = document.querySelector(${selector}); el.focus(); el.click(); }`);
    await wait(250);
  };
  const press = async code => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code });
    await wait(160);
  };
  // Alimenta a mesma leitura de quadros da Gamepad API usada pelo controle físico.
  const pad = button => js(`(async () => {
    const controller = { index: 0, id: 'Xbox', connected: true, axes: [], buttons: [] };
    navigator.getGamepads = () => [controller];
    const connected = new Event('gamepadconnected');
    connected.gamepad = controller;
    window.dispatchEvent(connected);
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    await frame();
    controller.buttons[${button}] = { pressed: true };
    await frame();
    controller.buttons[${button}].pressed = false;
    await frame();
  })()`);
  const capture = async name => {
    const dir = path.join(__dirname, '../.captures');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  for (let i = 0; i < 80 && !(await catalog()).library?.games.length; i++) await wait(150);
  const before = (await catalog()).library;
  assert.ok(before?.games.length, 'O teste requer um jogo instalado.');
  // Eventos keyDown/keyUp sintéticos não inserem texto no Chromium.
  const insertText = text => win.webContents.insertText(text);
  return test({ js, key, catalog, click, press, insertText, pad, capture, before, wait });
}

module.exports = function run(file, test, prepare) {
  if (process.type === 'browser') {
    const { app } = electron;
    const dir = process.env.UI_PROFILE;
    assert.ok(dir);
    app.setPath('userData', dir);
    app.setPath('sessionData', dir);
    prepare?.(dir);
    app.once('browser-window-created', (_, win) => {
      win.once('ready-to-show', () => setTimeout(() => {
        exercise(win, test, file).then(() => app.quit(), error => { console.error(error); app.exit(1); });
      }, 500));
    });
    require('../dist/main/index.cjs');
  } else {
    const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-folders-ui-'));
    const child = require('node:child_process').spawn(electron, [file, '--windowed', '--user-data-dir=' + dir], {
      stdio: 'inherit', env: { ...process.env, UI_PROFILE: dir, VITE_DEV_URL: '' },
    });
    child.on('exit', code => { process.exitCode = code ?? 1; });
  }
};
