// Após npm run build, rodar node tests/collections-ui.cjs em um PC com jogos da Steam.
const electron = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function exercise(win) {
  const js = code => win.webContents.executeJavaScript(code);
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
  await js("window.__debug.go('game')");
  await wait(800);
  await click('game-folders');
  await click('member-new');
  assert.equal(await key(), 'folder-name');
  await pad(0);
  assert.equal(await key(), 'key-0');
  await pad(0);
  await pad(15);
  await pad(0);
  await click('done');
  await click('color-2');
  await click('less');
  await click('save');
  const created = (await catalog()).collections.folders[0];
  assert.equal(created.name, 'AB');
  assert.equal(created.opacity, 55);
  assert.equal(created.gameIds.length, 1);
  await capture('folder-member');
  await click('member-0');
  assert.equal((await catalog()).collections.folders[0].gameIds.length, 0);
  await click('member-0');
  await press('Escape');
  assert.equal(await key(), 'game-folders');
  await js("window.__debug.go('folders')");
  await wait(400);
  await click('folder-' + created.id);
  await click('folder-pin');
  assert.deepEqual((await catalog()).collections.pinned, [created.id]);
  await click('tab-home');
  await wait(400);
  for (let i = 0; i < 5 && await key() !== 'folder-' + created.id; i++) await pad(13);
  assert.equal(await key(), 'folder-' + created.id);
  await wait(500);
  await capture('folder-pinned');
  await pad(0);
  await wait(300);
  assert.equal(await key(), 'folder-pin'); // A pasta recupera seu último foco.
  assert.equal(await js("document.querySelector('.grid .card').dataset.navKey"), 'lib-' + created.gameIds[0]);
  await press('Right');
  assert.equal(await key(), 'folder-edit');
  await press('Enter');
  await click('name-pad');
  await click('key-2');
  await click('done');
  await click('glass');
  await capture('folder-edit');
  await click('save');
  const renamed = (await catalog()).collections.folders[0];
  assert.equal(renamed.id, created.id);
  assert.equal(renamed.name, 'ABC');
  assert.equal(renamed.opacity, 100);
  await click('folder-edit');
  await click('delete');
  assert.equal(await key(), 'cancel-delete');
  await capture('folder-delete');
  await pad(1);
  assert.equal(await key(), 'folder-name');
  await click('delete');
  await click('confirm-delete');
  const after = await catalog();
  assert.deepEqual(after.library, before);
  assert.deepEqual(after.collections, { folders: [], pinned: [] });
  console.log('Coleções no Electron OK');
}

if (process.type === 'browser') {
  const { app } = electron;
  const dir = process.env.FOLDER_PROFILE;
  assert.ok(dir);
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
  app.once('browser-window-created', (_, win) => {
    win.once('ready-to-show', () => setTimeout(() => {
      exercise(win).then(() => app.quit(), error => { console.error(error); app.exit(1); });
    }, 500));
  });
  require('../dist/main/index.cjs');
} else {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'launcher-folders-ui-'));
  const child = require('node:child_process').spawn(electron, [__filename, '--windowed', '--user-data-dir=' + dir], {
    stdio: 'inherit', env: { ...process.env, FOLDER_PROFILE: dir, VITE_DEV_URL: '' },
  });
  child.on('exit', code => { process.exitCode = code ?? 1; });
}
