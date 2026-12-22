// Após o build. Usa o mesmo perfil temporário dos outros testes de interface.
const assert = require('node:assert/strict');
require('./electron-ui.cjs')(__filename, async ({ js, key, click, press, pad, wait, before }) => {
  const debug = require('electron').BrowserWindow.getAllWindows()[0].webContents.debugger;
  // O suporte compartilhado já usa o depurador para isolar o foco.
  if (!debug.isAttached()) debug.attach('1.3');
  const motion = value => debug.sendCommand('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value }],
  });
  const idle = () => js("!!document.querySelector('.home-idle')");
  const go = step => js('window.__debug.go(' + JSON.stringify(step) + ')');
  await motion('no-preference');
  await go('home');
  await wait(350);
  await js("document.querySelector('[data-nav-key=home-play]').focus()");
  await wait(1200);
  assert.equal(await idle(), false);
  await pad(15);
  assert.equal(await key(), 'home-wheel');
  await wait(1050);
  assert.equal(await idle(), false, 'mudar de foco reinicia os dois segundos');
  await wait(1150);
  assert.equal(await idle(), true);
  const zoom = () => js("document.querySelector('.home .backdrop-img.in:not(.fallback)')?.getAnimations().some(a => a.transitionProperty === 'transform')");
  if (await js("!!document.querySelector('.home .backdrop-img.in:not(.fallback)')")) assert.ok(await zoom());
  await motion('reduce');
  await wait(200);
  assert.equal(await idle(), false);
  await pad(0);
  assert.equal(await key(), 'wheel-draw');
  await pad(12);
  assert.equal(await key(), 'wheel-installed');
  await pad(0);
  await pad(15);
  await pad(0);
  assert.equal(await js("document.querySelectorAll('.wheel [aria-pressed=true]').length"), 2);
  await pad(0);
  await pad(13);
  await pad(0);
  assert.ok(await js("document.querySelector('.wheel-answer strong')?.textContent"));
  assert.equal(await js("document.querySelector('.wheel-strip').getAnimations().length"), 0);
  await pad(1);
  assert.equal(await key(), 'home-wheel');
  await motion('no-preference');
  await press('Return');
  await click('wheel-draw');
  if (before.games.length > 1) {
    assert.equal(await js("getComputedStyle(document.querySelector('.wheel-strip')).animationName"), 'spin-covers');
    const first = await js("document.querySelector('.wheel-cover:nth-child(11) img').src");
    await press('Return');
    const second = await js("document.querySelector('.wheel-cover:nth-child(11) img').src");
    assert.notEqual(first, second);
  }
  if (before.games.length > 1) {
    await press('Right');
    assert.equal(await key(), 'wheel-open');
  }
  await press('Return');
  await wait(300);
  assert.equal(await key(), 'game-play');
  await press('Escape');
  await wait(250);
  assert.equal(await key(), 'home-wheel');
  await go('settings-inicio');
  await wait(250);
  await click('home-motion');
  await go('home');
  await wait(2200);
  assert.equal(await idle(), false);
  await go('settings-inicio');
  await wait(250);
  assert.equal(await js("document.querySelector('[data-nav-key=home-motion]').ariaChecked"), 'false');
  debug.detach();
  console.log('Roleta e movimento do Início no Electron OK');
});
